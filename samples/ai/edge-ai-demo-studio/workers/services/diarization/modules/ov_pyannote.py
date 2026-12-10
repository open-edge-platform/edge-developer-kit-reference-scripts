# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""pyannote's two neural networks on OpenVINO, after the OpenVINO notebook ``pyannote-audio``.

The segmentation model and the embedding ResNet are traced once per precision into IRs in the
snapshot's ``openvino-<precision>`` folder (the PyTorch weights stay: pyannote builds the pipeline
from them), then compiled and swapped in for the PyTorch ``forward`` of each, so the rest of the
pipeline (fbank features, clustering, PLDA, hooks, cancellation) runs unchanged. The fbank front
end stays in PyTorch: its ``vmap``/Kaldi ops do not trace.

A CPU runs both IRs with dynamic shapes. A GPU is far faster on static ones, so there each batch is
padded to the next power of two (capped at the pipeline's batch size) and each such shape gets its
own compiled model, all compiled at startup for the 10 s chunks the pipeline always feeds.

``fp16`` stores FP16 weights and leaves each device its default math: FP16 on a GPU, 2.4x faster
than FP32 on an Arc Pro B60, with turns within 0.3% (DER) of PyTorch's and voice prints at cosine
>= 0.9995. ``fp32`` stores FP32 weights and forces FP32 math everywhere, matching PyTorch. ``auto``
(the default) picks ``fp32`` on a CPU, where FP16 is no faster (an i9-13900K has no native FP16 or
BF16 math), and ``fp16`` elsewhere; for ``AUTO``, on the device OpenVINO selects.
"""

import json
import logging
from pathlib import Path
from unittest.mock import MagicMock

import numpy as np
import openvino as ov
import torch
from worker_common import (
    AUTO_DEVICE,
    openvino_compile_config,
    openvino_core,
    openvino_execution_device,
    shared_model_lock,
    staged_model_file,
)
from worker_common.devices import openvino_device_type
from worker_common.startup import startup_stage

logger = logging.getLogger("uvicorn.error")

SEGMENTATION_IR = "segmentation.xml"
EMBEDDING_IR = "embedding.xml"
EXPORT_VERSION = 1
PRECISIONS = ("auto", "fp16", "fp32")
DEFAULT_PRECISION = "auto"
PRECISION_CONFIG = {"fp16": {}, "fp32": {"INFERENCE_PRECISION_HINT": "f32"}}


def _prepare_for_trace(model: torch.nn.Module) -> None:
    """A dummy trainer on every submodule, so pyannote's Lightning modules trace."""
    model.eval()
    for module in model.modules():
        module._trainer = MagicMock()


def _save(ov_model, xml_path: Path, precision: str) -> None:
    with staged_model_file(str(xml_path)) as staged:
        ov.save_model(ov_model, staged, compress_to_fp16=precision == "fp16")


def _export_segmentation(pipeline, xml_path: Path, precision: str) -> None:
    """The segmentation model, one 10 s chunk per row: (batch, 1, samples) in."""
    inference = pipeline._segmentation
    model = inference.model
    _prepare_for_trace(model)
    num_samples = int(inference.duration * model.audio.sample_rate)
    example = torch.randn(1, 1, num_samples)
    with torch.inference_mode():
        traced = torch.jit.trace(model, example, strict=False, check_trace=False)
    ov_model = ov.convert_model(
        traced, example_input=example, input=[ov.PartialShape([-1, 1, num_samples])]
    )
    _save(ov_model, xml_path, precision)


class _ResnetEmbedding(torch.nn.Module):
    """The embedding ResNet's speaker vector for fbank features and stats-pooling weights."""

    def __init__(self, resnet: torch.nn.Module):
        super().__init__()
        self.resnet = resnet

    def forward(self, fbank, weights):
        return self.resnet(fbank, weights=weights)[1]


def _export_embedding(pipeline, xml_path: Path, precision: str) -> None:
    """The embedding ResNet: (batch, frames, mels) fbank and (batch, frames') weights in."""
    model = pipeline._embedding.model_
    _prepare_for_trace(model)
    with torch.inference_mode():
        fbank = model.compute_fbank(torch.randn(2, 1, 32000))
    num_mels = fbank.shape[2]
    wrap = _ResnetEmbedding(model.resnet).eval()
    example = (torch.randn(2, fbank.shape[1], num_mels), torch.ones(2, 50))
    with torch.inference_mode():
        traced = torch.jit.trace(wrap, example, strict=False, check_trace=False)
    ov_model = ov.convert_model(
        traced,
        example_input=example,
        input=[ov.PartialShape([-1, -1, num_mels]), ov.PartialShape([-1, -1])],
    )
    _save(ov_model, xml_path, precision)


def ensure_export(checkpoint: Path, pipeline, precision: str) -> Path:
    """The IRs for ``precision``, exported once from the loaded PyTorch ``pipeline`` (a few seconds)."""
    out = checkpoint / f"openvino-{precision}"
    marker = out / "export.json"
    expected = {"version": EXPORT_VERSION, "precision": precision}
    with shared_model_lock(out):
        try:
            if json.loads(marker.read_text(encoding="utf-8")) == expected:
                return out
        except (OSError, ValueError):
            pass
        with startup_stage("preparing", f"OpenVINO export of the pyannote models ({precision})"):
            logger.info("Exporting the pyannote models to OpenVINO (%s) into %s", precision, out)
            out.mkdir(parents=True, exist_ok=True)
            _export_segmentation(pipeline, out / SEGMENTATION_IR, precision)
            _export_embedding(pipeline, out / EMBEDDING_IR, precision)
            with staged_model_file(str(marker)) as staged:
                Path(staged).write_text(json.dumps(expected), encoding="utf-8")
    return out


def _bucket_size(batch: int, max_batch: int) -> int:
    """The smallest power of two >= ``batch``, capped at ``max_batch`` but never below ``batch``."""
    size = 1
    while size < batch:
        size *= 2
    return max(min(size, max_batch), batch)


class _CompiledIR:
    """One IR on one device; ``static`` compiles a fixed shape per padded batch (see the module doc)."""

    def __init__(
        self, xml_path: Path, device: str, precision: str, static: bool, max_batch: int, pad_values
    ):
        self._core = openvino_core()
        self._xml = str(xml_path)
        self._device = device
        self._config = {**openvino_compile_config(device), **PRECISION_CONFIG[precision]}
        self._max_batch = max_batch
        # What padded rows of each input hold.
        self._pad_values = pad_values
        self._compiled: dict = {}
        self.static = static
        if not static:
            self._compiled[None] = self._compile(None)

    def _compile(self, shapes):
        model = self._core.read_model(self._xml)
        if shapes is not None:
            model.reshape({i: list(shape) for i, shape in enumerate(shapes)})
        compiled = self._core.compile_model(model, self._device, self._config)
        return compiled, compiled.output(0)

    def warm_up(self, row_shapes) -> None:
        """Compile every padded batch shape the pipeline will send for rows of ``row_shapes``."""
        if not self.static:
            return
        size = 1
        while True:
            size = min(size, self._max_batch)
            self._get(tuple((size, *row) for row in row_shapes))
            if size >= self._max_batch:
                break
            size *= 2

    def _get(self, shapes):
        if shapes not in self._compiled:
            logger.info("Compiling %s for %s on %s", Path(self._xml).name, shapes, self._device)
            self._compiled[shapes] = self._compile(shapes)
        return self._compiled[shapes]

    def __call__(self, *inputs: np.ndarray) -> np.ndarray:
        if not self.static:
            compiled, out_port = self._compiled[None]
            return compiled(inputs)[out_port]
        batch = inputs[0].shape[0]
        size = _bucket_size(batch, self._max_batch)
        if batch < size:
            inputs = tuple(
                np.concatenate([x, np.full((size - batch, *x.shape[1:]), pad, np.float32)])
                for x, pad in zip(inputs, self._pad_values)
            )
        compiled, out_port = self._get(tuple(tuple(x.shape) for x in inputs))
        return compiled(inputs)[out_port][:batch].copy()


def _as_numpy(tensor: torch.Tensor) -> np.ndarray:
    return tensor.detach().cpu().numpy().astype(np.float32, copy=False)


def resolve_device(device: str) -> str:
    """``device`` itself, or for ``AUTO`` the device OpenVINO's AUTO plugin selects on this machine.

    AUTO only picks at compile time, so this compiles a one-op model (as the lipsync worker does);
    the pick does not depend on the model, so the pyannote IRs later land on the same device.
    """
    if openvino_device_type(device) != AUTO_DEVICE:
        return device
    import openvino.opset13 as ops

    try:
        probe = ops.parameter([1], np.float32)
        model = ov.Model([ops.relu(probe)], [probe], "auto_probe")
        compiled = openvino_core().compile_model(model, device, openvino_compile_config(device))
    except Exception as exc:  # noqa: BLE001 - keep AUTO; OpenVINO still picks at compile time
        logger.warning("Could not ask OpenVINO what AUTO selects: %s", exc)
        return device
    chosen = openvino_execution_device(compiled, device).split(",")[0].strip().strip("()")
    logger.info("OpenVINO AUTO selects %s for diarization.", chosen)
    return chosen


def resolve_precision(precision: str, device: str) -> str:
    """``precision`` itself, or for ``auto`` ``fp32`` on a CPU (FP16 is no faster there) and
    ``fp16`` elsewhere. ``device`` is resolved (:func:`resolve_device`)."""
    if precision != "auto":
        return precision
    return "fp32" if openvino_device_type(device) == "CPU" else "fp16"


def accelerate_pipeline(
    pipeline, checkpoint: Path, device: str, precision: str = DEFAULT_PRECISION
) -> str:
    """Run ``pipeline``'s segmentation and embedding networks on OpenVINO ``device``.

    ``checkpoint`` is the snapshot ``pipeline`` was loaded from; the IRs go in its
    ``openvino-<precision>`` folder (``auto`` resolved).

    Returns the device the models run on (``AUTO`` resolved).
    """
    device = resolve_device(device)
    if precision == "auto":
        precision = resolve_precision(precision, device)
        logger.info("Precision auto: %s on %s.", precision, device)
    irs = ensure_export(checkpoint, pipeline, precision)
    seg_xml, emb_xml = irs / SEGMENTATION_IR, irs / EMBEDDING_IR
    static = openvino_device_type(device) == "GPU"

    with startup_stage(
        "loading-model", f"pyannote segmentation and embedding on {device} (OpenVINO, {precision})"
    ):
        segmentation = pipeline._segmentation
        seg_model = segmentation.model
        num_samples = int(segmentation.duration * seg_model.audio.sample_rate)
        seg_ir = _CompiledIR(seg_xml, device, precision, static, segmentation.batch_size, (0.0,))
        seg_ir.warm_up([(1, num_samples)])

        def segment(waveforms, *args, **kwargs):
            return torch.from_numpy(seg_ir(_as_numpy(waveforms)))

        emb_model = pipeline._embedding.model_
        resnet = emb_model.resnet
        # Padded rows weigh every frame: an all-zero row would divide stats pooling by zero.
        emb_ir = _CompiledIR(
            emb_xml, device, precision, static, pipeline.embedding_batch_size, (0.0, 1.0)
        )
        with torch.inference_mode():
            fbank = emb_model.compute_fbank(torch.zeros(1, 1, num_samples))
        num_frames = seg_ir(np.zeros((1, 1, num_samples), np.float32)).shape[1]
        emb_ir.warm_up([tuple(fbank.shape[1:]), (num_frames,)])

        def embed(waveforms, weights=None, *args, **kwargs):
            fbank = emb_model.compute_fbank(waveforms.detach().cpu())
            if weights is None or weights.ndim != 2:
                # Unweighted or per-speaker (3-D) weights: the IR takes neither.
                return resnet(fbank, weights=weights)[1]
            return torch.from_numpy(emb_ir(_as_numpy(fbank), _as_numpy(weights)))

        seg_model.forward = segment
        emb_model.forward = embed

    logger.info(
        "Diarization models run on OpenVINO %s (%s, %s shapes).",
        device, precision, "static" if static else "dynamic",
    )
    return device
