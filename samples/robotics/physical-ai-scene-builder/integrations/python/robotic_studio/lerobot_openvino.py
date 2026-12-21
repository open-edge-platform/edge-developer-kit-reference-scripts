# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Export a LeRobot-native ACT checkpoint to OpenVINO IR and run it with LeRobot's own pipeline.

The approach follows the Robotics AI Suite ACT sample (``ov_convert.py``): load the checkpoint
with its original policy class, trace the inference graph with fixed example inputs, convert it
with ``openvino.convert_model``, and compare OpenVINO against PyTorch on the same inputs. Here the
policy is LeRobot's ``ACTPolicy`` (``lerobot-train`` writes ``pretrained_model/``), not the
original ALOHA code, and only the network is converted:

- Normalization stays in LeRobot's pre/post-processors, which are copied into the package
  unchanged, so the IR takes normalized inputs and returns normalized action chunks.
- Action chunking (``n_action_steps``, temporal ensembling) stays in ``ACTPolicy.select_action``;
  ``OpenVINOLeRobotRunner`` swaps only ``policy.model`` for the compiled IR. An OpenVINO run and
  a PyTorch run of the same checkpoint therefore differ only in the network execution.

Package layout (``--output``)::

    act.xml, act.bin          OpenVINO IR: inputs observation.state, observation.environment_state
                              (when trained with it), observation.images.<camera> (normalized,
                              N x 3 x H x W); output action (N x chunk_size x action_dim)
    openvino_act.json         format, source checkpoint hash, shapes, weights, parity result
    config.json, policy_*     copied from the checkpoint (everything except model.safetensors)

Requires the ``openvino`` extra (LeRobot, torch, and OpenVINO; NNCF for ``--int8``).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shlex
import shutil
import tempfile
import warnings
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from .lerobot_policy import DEFAULT_DEVICE, LeRobotRunner

PACKAGE_MANIFEST = 'openvino_act.json'
PACKAGE_FORMAT = 'lerobot-act-openvino'
PACKAGE_FORMAT_VERSION = 1
IR_NAME = 'act.xml'
ACTION_OUTPUT = 'action'
# FP32 OpenVINO on CPU matches PyTorch to about 1e-5 on ACT; 1e-3 (in normalized action units,
# i.e. dataset standard deviations) leaves room for kernel differences without hiding real bugs.
DEFAULT_TOLERANCE = 1e-3
# INT8 weights change the numbers by design, so the check reports the difference without failing.
INT8_TOLERANCE = None
PARITY_SAMPLES = 4
_SKIPPED_FILES = frozenset({'model.safetensors'})


class LeRobotOpenVINOError(RuntimeError):
    """The checkpoint cannot be exported, or the exported package does not match it."""


@dataclass(frozen=True)
class ParityResult:
    samples: int
    batch_sizes: tuple[int, ...]
    max_abs_diff: float
    mean_abs_diff: float
    tolerance: float | None
    device: str
    precision: str

    @property
    def passed(self) -> bool:
        return self.tolerance is None or self.max_abs_diff <= self.tolerance

    def to_json(self) -> dict[str, Any]:
        return {
            'samples': self.samples,
            'batchSizes': list(self.batch_sizes),
            'maxAbsDiff': self.max_abs_diff,
            'meanAbsDiff': self.mean_abs_diff,
            'tolerance': self.tolerance,
            'passed': self.passed,
            'device': self.device,
            'precision': self.precision,
            'units': 'normalized action (dataset standard deviations)',
        }


@dataclass(frozen=True)
class GraphInput:
    name: str
    shape: tuple[int, ...]  # without the batch dimension


def _require() -> tuple[Any, Any]:
    try:
        import openvino as ov
        import torch
        from lerobot.policies.act.modeling_act import ACTPolicy  # noqa: F401
    except ModuleNotFoundError as error:
        raise LeRobotOpenVINOError(
            "Exporting a LeRobot ACT checkpoint needs LeRobot, torch, and OpenVINO: run with "
            f"`uv run --extra openvino`. Missing dependency: {error.name}."
        ) from error
    return ov, torch


def graph_inputs(config: Any) -> list[GraphInput]:
    """The IR's inputs, in order: robot state, environment state, then each camera."""
    from lerobot.utils.constants import OBS_ENV_STATE, OBS_STATE

    inputs: list[GraphInput] = []
    if config.robot_state_feature is not None:
        inputs.append(GraphInput(OBS_STATE, tuple(config.robot_state_feature.shape)))
    if config.env_state_feature is not None:
        inputs.append(GraphInput(OBS_ENV_STATE, tuple(config.env_state_feature.shape)))
    for key, feature in config.image_features.items():
        inputs.append(GraphInput(key, tuple(feature.shape)))
    return inputs


def _inference_graph(model: Any, config: Any, inputs: Sequence[GraphInput]) -> Any:
    """``ACT.forward`` in eval mode (no VAE encoder, zero latent) with flat tensor inputs."""
    import torch
    from lerobot.utils.constants import OBS_IMAGES

    image_keys = set(config.image_features)

    class ActInferenceGraph(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.model = model

        def forward(self, *tensors: Any) -> Any:
            batch: dict[str, Any] = {}
            images = []
            for spec, tensor in zip(inputs, tensors):
                if spec.name in image_keys:
                    images.append(tensor)
                else:
                    batch[spec.name] = tensor
            if images:
                batch[OBS_IMAGES] = images
            return self.model(batch)[0]

    return ActInferenceGraph().eval()


def _example_inputs(torch: Any, inputs: Sequence[GraphInput], batch: int, seed: int) -> list[Any]:
    """Fixed inputs in normalized units: states ~ N(0, 1), images in [-2, 2] like ImageNet-normalized pixels."""
    generator = torch.Generator().manual_seed(seed)
    tensors = []
    for spec in inputs:
        if len(spec.shape) == 3:
            tensors.append(torch.rand((batch, *spec.shape), generator=generator) * 4.0 - 2.0)
        else:
            tensors.append(torch.randn((batch, *spec.shape), generator=generator))
    return tensors


def _compile(ov: Any, model: Any, device: str, precision: str) -> Any:
    properties = {} if precision == 'default' else {'INFERENCE_PRECISION_HINT': precision}
    return ov.Core().compile_model(model, device, properties)


def check_parity(
    graph: Any,
    compiled: Any,
    inputs: Sequence[GraphInput],
    *,
    tolerance: float | None,
    device: str,
    precision: str,
    samples: int = PARITY_SAMPLES,
) -> ParityResult:
    """Run PyTorch and OpenVINO on the same seeded inputs (batch 1 and 2) and compare actions."""
    import numpy as np
    import torch

    batch_sizes = (1, 2)
    max_diff = 0.0
    total = 0.0
    count = 0
    for sample in range(samples):
        batch = batch_sizes[sample % len(batch_sizes)]
        tensors = _example_inputs(torch, inputs, batch, seed=sample)
        with torch.inference_mode():
            expected = graph(*tensors).cpu().numpy()
        actual = compiled({spec.name: tensor.numpy() for spec, tensor in zip(inputs, tensors)})[ACTION_OUTPUT]
        if actual.shape != expected.shape:
            raise LeRobotOpenVINOError(
                f'OpenVINO returned actions shaped {actual.shape}; PyTorch returned {expected.shape}.'
            )
        diff = np.abs(np.asarray(actual, dtype=np.float64) - expected)
        max_diff = max(max_diff, float(diff.max()))
        total += float(diff.sum())
        count += diff.size
    return ParityResult(
        samples=samples,
        batch_sizes=batch_sizes,
        max_abs_diff=max_diff,
        mean_abs_diff=total / max(count, 1),
        tolerance=tolerance,
        device=device,
        precision=precision,
    )


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def _check_output(output: Path, *, overwrite: bool) -> None:
    if not output.exists():
        return
    if not output.is_dir():
        raise LeRobotOpenVINOError(f'Output {str(output)!r} exists and is not a directory.')
    if not any(output.iterdir()):
        return
    if not (output / PACKAGE_MANIFEST).is_file():
        # Never delete a directory that is not a package of ours, even with --overwrite.
        raise LeRobotOpenVINOError(
            f'Output {str(output)!r} is not empty and is not an OpenVINO ACT package; choose another --output.'
        )
    if not overwrite:
        raise LeRobotOpenVINOError(
            f'Output {str(output)!r} already contains a package; pass --overwrite to replace it.'
        )


def default_output(checkpoint: Path) -> Path:
    """``.../checkpoints/last/pretrained_model`` -> ``.../checkpoints/last/openvino``."""
    return checkpoint.parent / 'openvino'


def load_act_policy(checkpoint: Path) -> tuple[Any, Any]:
    from lerobot.configs.policies import PreTrainedConfig
    from lerobot.policies.act.modeling_act import ACTPolicy

    if not (checkpoint / 'config.json').is_file() or not (checkpoint / 'model.safetensors').is_file():
        raise LeRobotOpenVINOError(
            f'{str(checkpoint)!r} is not a LeRobot pretrained_model directory (config.json and model.safetensors).'
        )
    config = PreTrainedConfig.from_pretrained(str(checkpoint))
    if config.type != 'act':
        raise LeRobotOpenVINOError(
            f"Only LeRobot ACT checkpoints are supported; this one is '{config.type}'. "
            'Pi0.5 needs its own export (tokenizer and flow-matching steps).'
        )
    config.device = 'cpu'
    # The checkpoint holds the trained backbone; skip downloading the ImageNet initialization.
    config.pretrained_backbone_weights = None
    policy = ACTPolicy.from_pretrained(str(checkpoint), config=config)
    policy.eval()
    return policy, config


def export_lerobot_act(
    checkpoint: str | Path,
    output: str | Path | None = None,
    *,
    int8: bool = False,
    overwrite: bool = False,
    tolerance: float | None = DEFAULT_TOLERANCE,
    log: Callable[[str], None] = print,
) -> dict[str, Any]:
    """Write an OpenVINO ACT package for a LeRobot ``pretrained_model`` directory; return its manifest.

    The package is built in a staging directory and moved into place only after the parity check
    passes, so a failed export never leaves a package behind.
    """
    ov, torch = _require()
    checkpoint_path = Path(checkpoint).expanduser().resolve()
    output_path = Path(output).expanduser().resolve() if output is not None else default_output(checkpoint_path)
    _check_output(output_path, overwrite=overwrite)
    log(f'Loading LeRobot ACT checkpoint {checkpoint_path} ...')
    policy, config = load_act_policy(checkpoint_path)
    inputs = graph_inputs(config)
    graph = _inference_graph(policy.model, config, inputs)

    log('Converting to OpenVINO IR ...')
    example = tuple(_example_inputs(torch, inputs, batch=1, seed=0))
    # Shape-dependent Python branches in ACT trip TracerWarnings; the batch-2 parity run below
    # checks that the graph does not depend on the traced batch size.
    with torch.inference_mode(), warnings.catch_warnings():
        warnings.simplefilter('ignore', torch.jit.TracerWarning)
        ov_model = ov.convert_model(graph, example_input=example)
    for port, spec in zip(ov_model.inputs, inputs):
        port.get_tensor().set_names({spec.name})
    ov_model.outputs[0].get_tensor().set_names({ACTION_OUTPUT})
    ov_model.reshape({spec.name: ov.PartialShape([-1, *spec.shape]) for spec in inputs})
    if int8:
        try:
            import nncf
        except ModuleNotFoundError as error:
            raise LeRobotOpenVINOError('--int8 needs NNCF (in the openvino extra).') from error
        log('Compressing weights to INT8 ...')
        ov_model = nncf.compress_weights(ov_model)
        if tolerance == DEFAULT_TOLERANCE:
            tolerance = INT8_TOLERANCE

    log('Comparing OpenVINO (CPU, FP32) with PyTorch on fixed inputs ...')
    parity = check_parity(
        graph, _compile(ov, ov_model, 'CPU', 'f32'), inputs, tolerance=tolerance, device='CPU', precision='f32'
    )
    log(
        f'  max |diff| {parity.max_abs_diff:.2e}, mean |diff| {parity.mean_abs_diff:.2e} '
        f'(normalized action units; tolerance {parity.tolerance if parity.tolerance is not None else "none"})'
    )
    if not parity.passed:
        raise LeRobotOpenVINOError(
            f'OpenVINO differs from PyTorch by up to {parity.max_abs_diff:.2e} (tolerance {parity.tolerance:.0e}); '
            'no package was written. Report the checkpoint and OpenVINO version, or raise --tolerance knowingly.'
        )

    import lerobot

    action_shape = tuple(config.action_feature.shape)
    manifest = {
        'format': PACKAGE_FORMAT,
        'formatVersion': PACKAGE_FORMAT_VERSION,
        'policyType': 'act',
        'model': IR_NAME,
        'weights': 'int8' if int8 else 'fp32',
        'inputs': [{'name': spec.name, 'shape': [-1, *spec.shape]} for spec in inputs],
        'output': {'name': ACTION_OUTPUT, 'shape': [-1, config.chunk_size, *action_shape]},
        'normalized': True,
        'source': {
            'checkpoint': str(checkpoint_path),
            'modelSha256': _sha256(checkpoint_path / 'model.safetensors'),
        },
        'versions': {
            'lerobot': getattr(lerobot, '__version__', 'unknown'),
            'openvino': ov.get_version(),
            'torch': torch.__version__,
        },
        'parity': parity.to_json(),
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=f'.{output_path.name}.', dir=output_path.parent))
    try:
        ov.save_model(ov_model, staging / IR_NAME, compress_to_fp16=False)
        for item in checkpoint_path.iterdir():
            if item.is_file() and item.name not in _SKIPPED_FILES:
                shutil.copy2(item, staging / item.name)
        (staging / PACKAGE_MANIFEST).write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        staging.chmod(0o755)  # mkdtemp creates it owner-only; packages are shared like any output.
        if output_path.exists():
            shutil.rmtree(output_path)
        staging.rename(output_path)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    log(f'Wrote {output_path}')
    return manifest


def is_openvino_package(path: str | Path) -> bool:
    return (Path(path) / PACKAGE_MANIFEST).is_file()


def read_package_manifest(package: str | Path) -> dict[str, Any]:
    path = Path(package) / PACKAGE_MANIFEST
    try:
        manifest = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError) as error:
        raise LeRobotOpenVINOError(f'Cannot read {str(path)!r}: {error}') from error
    if manifest.get('format') != PACKAGE_FORMAT or manifest.get('formatVersion') != PACKAGE_FORMAT_VERSION:
        raise LeRobotOpenVINOError(f'{str(path)!r} is not a version {PACKAGE_FORMAT_VERSION} {PACKAGE_FORMAT} package.')
    return manifest


def openvino_act_model(compiled: Any, inputs: Sequence[GraphInput], image_keys: Sequence[str]) -> Any:
    """A module that stands in for ``ACTPolicy.model``: same batch in, ``(actions, (None, None))`` out."""
    import torch
    from lerobot.utils.constants import OBS_IMAGES

    specs = tuple(inputs)
    keys = tuple(image_keys)

    class OpenVINOActModel(torch.nn.Module):
        def forward(self, batch: Mapping[str, Any]) -> tuple[Any, tuple[None, None]]:
            images = dict(zip(keys, batch.get(OBS_IMAGES, ())))
            feed = {}
            for spec in specs:
                tensor = images[spec.name] if spec.name in images else batch[spec.name]
                feed[spec.name] = tensor.detach().to('cpu', torch.float32).numpy()
            actions = compiled(feed)[ACTION_OUTPUT]
            return torch.from_numpy(actions.copy()), (None, None)

    return OpenVINOActModel()


class OpenVINOLeRobotRunner(LeRobotRunner):
    """``LeRobotRunner`` with ``ACTPolicy.model`` running as OpenVINO IR from an exported package.

    Pre/post-processing, action queues, and temporal ensembling are LeRobot's, from the package's
    copied processor files, so runs compare with a PyTorch run of the same checkpoint.
    """

    def __init__(
        self,
        checkpoint_path: str | Path,
        *,
        device: str = DEFAULT_DEVICE,
        action_steps: int | None = None,
        temporal_ensemble: float | None = None,
        openvino_device: str = 'CPU',
        openvino_precision: str = 'f32',
    ) -> None:
        self.openvino_device = openvino_device
        self.openvino_precision = openvino_precision
        self.manifest = read_package_manifest(checkpoint_path)
        super().__init__(
            checkpoint_path, device='cpu', action_steps=action_steps, temporal_ensemble=temporal_ensemble
        )

    def _load_policy(self, policy_cls: Any, config: Any) -> Any:
        ov, _ = _require()
        config.pretrained_backbone_weights = None
        policy = policy_cls(config)
        inputs = graph_inputs(config)
        model = ov.Core().read_model(Path(self.checkpoint_path) / self.manifest.get('model', IR_NAME))
        policy.model = openvino_act_model(
            _compile(ov, model, self.openvino_device, self.openvino_precision), inputs, list(config.image_features)
        )
        return policy

    def _instance_kwargs(self) -> dict[str, Any]:
        return {
            **super()._instance_kwargs(),
            'openvino_device': self.openvino_device,
            'openvino_precision': self.openvino_precision,
        }

    def describe_action_execution(self) -> dict[str, Any]:
        return {
            **super().describe_action_execution(),
            'openvinoDevice': self.openvino_device,
            'openvinoPrecision': self.openvino_precision,
            'weights': self.manifest.get('weights'),
        }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description='Export a LeRobot ACT checkpoint (pretrained_model/) to an OpenVINO IR package.'
    )
    parser.add_argument('--checkpoint', required=True, help='LeRobot pretrained_model directory.')
    parser.add_argument('--output', help='Package directory (default: next to the checkpoint, "openvino").')
    parser.add_argument('--int8', action='store_true', help='Compress weights to INT8 (parity is reported, not enforced).')
    parser.add_argument(
        '--tolerance',
        type=float,
        default=DEFAULT_TOLERANCE,
        help=f'Largest allowed |OpenVINO - PyTorch| in normalized action units (default {DEFAULT_TOLERANCE}).',
    )
    parser.add_argument('--overwrite', action='store_true', help='Replace an existing package at --output.')
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        manifest = export_lerobot_act(
            args.checkpoint, args.output, int8=args.int8, overwrite=args.overwrite, tolerance=args.tolerance
        )
    except LeRobotOpenVINOError as error:
        print(f'error: {error}')
        return 1
    package = Path(args.output).expanduser().resolve() if args.output else default_output(Path(manifest['source']['checkpoint']))
    print('Evaluate it the same way as the PyTorch checkpoint:')
    print(f'  uv run --extra openvino python lerobot_evaluate_act.py --checkpoint {shlex.quote(str(package))} --episodes 10')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
