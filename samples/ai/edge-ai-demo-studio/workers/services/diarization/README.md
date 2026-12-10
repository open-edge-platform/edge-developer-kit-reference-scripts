<!-- Copyright (C) 2026 Intel Corporation -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

## Models on disk

`list_models.py --models pyannote/speaker-diarization-community-1` reports
whether the pyannote diarization pipeline snapshot is already downloaded,
without starting the worker: `config.yaml` plus the weight files the
snapshot bundles next to it (`segmentation/pytorch_model.bin`,
`embedding/pytorch_model.bin`, `plda/plda.npz`, `plda/xvec_transform.npz`),
under `<repo>/models/diarization/pyannote/speaker-diarization-community-1/`
(`DIARIZATION_MODEL_ID` in `modules/models.py`).

## OpenVINO

The pipeline's two networks run on OpenVINO (`modules/ov_pyannote.py`, after the
OpenVINO notebook
[`pyannote-audio`](https://github.com/openvinotoolkit/openvino_notebooks/tree/latest/notebooks/pyannote-audio)).
Everything else runs as it does in pyannote: the fbank front end (its
`vmap`/Kaldi ops do not trace), clustering, PLDA, the progress hooks and
cancellation. The first start converts the segmentation model and the embedding
ResNet to IR in the snapshot's `openvino-<precision>/` folder, which takes a few
seconds. That folder also holds `export.json`: when `EXPORT_VERSION` changes, the
next start redoes the export. The PyTorch weights stay, because pyannote builds
the pipeline from them.

`--device` takes `CPU` (the default), `AUTO`, `GPU` or `GPU.N`. A `xpu`/`xpu:N`
left from the former PyTorch backend becomes `AUTO`, which prefers a discrete
GPU as XPU did. A CPU runs dynamic shapes. A GPU runs static ones: each batch is
padded to a power of two, and every such shape is compiled at startup.

`--precision` (the app's Precision setting) takes three values:

- `auto`, the default: `fp32` on a CPU and `fp16` elsewhere. With `--device
  AUTO`, it decides for the device OpenVINO selects, which a one-op probe
  finds out. FP16 is no faster on a CPU (below), so a CPU keeps PyTorch's 
  exact results at no cost, and a GPU gets FP16 speed.
- `fp16`: FP16 weights, and each device's default math, which is FP16 on a GPU.
- `fp32`: FP32 weights and FP32 math on every device
  (`INFERENCE_PRECISION_HINT=f32`). This also covers a CPU with native BF16.

Accuracy is measured against the PyTorch pipeline on the 30 s pyannote sample,
the 95 s and 50 s test clips, and all three joined into one clip:

- `fp32` is identical: DER 0.0 against PyTorch's turns, voice prints at
  cosine 1.000000.
- `fp16` keeps the speaker counts. DER against PyTorch's turns is 0.07% to
  0.28%, a few boundary frames. Voice prints are at cosine 0.9995 or higher, and
  their similarities to an enrolled voice print move by 0.002 at most (the
  match threshold is 0.5).

FP16 weights alone do not make anything faster: the gain comes from FP16 math
on a GPU. On a CPU without native FP16 or BF16 (such as this i9-13900K), `fp16`
also runs FP32 math, so it is as fast as `fp32`. Time for the 95 s clip on an
i9-13900K, an Arc Pro B60 and a UHD 770:

| Run on | `fp16` | `fp32` |
| --- | --- | --- |
| PyTorch CPU (former backend) | – | 30 s |
| PyTorch XPU, B60 (former backend) | – | 2.6 s |
| OpenVINO CPU | 11.6 s | 12.0 s |
| OpenVINO B60 | 1.0 s | 2.4 s |
| OpenVINO UHD 770 iGPU | 16.7 s | 21.9 s |

The iGPU is slower than the CPU here, so `CPU` stays the default device.

## Live diarization

`WS /v1/audio/stream` diarizes a live microphone on the speech-to-text
OVMS backend's protocol ([`common/audio-input-stream`](../../common/audio-input-stream)):
binary 16 kHz mono int16 PCM frames in, `{"event": "stop"}` to finish. Its
Silero VAD, with the same defaults, cuts the same utterances the speech-to-text
stream does, so a pass runs as each transcript is due. The medical scribe
streams one microphone capture to both workers. The browser holds the audio
until both sockets are open, then sends it from the first sample on, so both
get the same samples on one timeline and a burst of held audio may arrive
first. If this stream
is slower than 3 s to open, transcription starts without it and it joins at
the next frame, on the same timeline. The VAD loads at startup so a stream
need not wait for it.

- Before the audio, send `{"event": "config", ...}` with the `POST /v1/diarize`
  fields as JSON (`reference_embedding` and `speaker_profiles` as lists, not
  JSON strings). It goes in a frame, not the URL, so voice prints stay out of
  access logs.
- Each utterance is answered with `{"type": "speakers", "segments",
  "covered_until", "start", "end", "latency"}`. `segments` holds every speaker
  turn of the session so far, and `covered_until` is how far into the received
  audio the pass heard. Each pass re-runs pyannote over the latest
  `WINDOW_SECONDS` (120 s, `modules/live.py`) of audio, on the same pipeline
  thread as the jobs. Without voice prints, speakers keep their names from one
  pass to the next (matched by overlap). Utterances that queue up behind a slow
  pass are answered together.
- Closing the socket without a stop cancels the pass in progress at
  pyannote's next step, so a job submitted next does not wait for it.
