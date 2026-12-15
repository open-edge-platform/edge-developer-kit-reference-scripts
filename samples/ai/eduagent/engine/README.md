<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# EduAgent Engine

The engine serves two GGUF models through llama.cpp OpenAI-compatible API endpoints:

| Model | Port | Purpose |
|---|---:|---|
| Gemma 4 E4B | `8081` | Text and orchestration requests |
| MiniCPM-V 4.5 | `8082` | Vision and exam-sheet requests |

Models and llama.cpp binaries are downloaded into this directory.

## Setup

Run the setup script from the repository root.

### Linux

```bash
chmod +x setup_engine.sh
./setup_engine.sh
```

### Windows

```powershell
.\setup_engine.ps1
```

The scripts download:

- `llama-b10235/llama-server` (`llama-server.exe` on Windows)
- `gemma-4-E4B-it-Q4_K_M.gguf`
- `MiniCPM-V-4_5-Q4_K_M.gguf`
- `mmproj-model-f16.gguf`

You can override setup locations and repositories with `ENGINE_DIR`, `LLAMA_BUILD`, `HF_REPO_GEMMA`, `HF_REPO_MINICPM`, and `HF_TOKEN`. Set `SKIP_LLAMA=1` or `SKIP_MODELS=1` to skip existing downloads.

## Start the Models

Run each command in a separate terminal. Both servers must stay running.

### Linux

Text model on port `8081`:

```bash
cd engine
./llama-b10235/llama-server \
  -m gemma-4-E4B-it-Q4_K_M.gguf \
  --host 0.0.0.0 --port 8081 -c 32768 \
  --jinja --reasoning_format deepseek
```

Vision model on port `8082`:

```bash
cd engine
./llama-b10235/llama-server \
  -m MiniCPM-V-4_5-Q4_K_M.gguf \
  --mmproj mmproj-model-f16.gguf \
  --host 0.0.0.0 --port 8082 -c 32768 \
  --jinja --reasoning_format deepseek --reasoning off
```

### Windows

Text model on port `8081`:

```powershell
cd engine
.\llama-b10235\llama-server.exe `
  -m gemma-4-E4B-it-Q4_K_M.gguf `
  --host 0.0.0.0 --port 8081 -c 32768 `
  --jinja --reasoning_format deepseek
```

Vision model on port `8082`:

```powershell
cd engine
.\llama-b10235\llama-server.exe `
  -m MiniCPM-V-4_5-Q4_K_M.gguf `
  --mmproj mmproj-model-f16.gguf `
  --host 0.0.0.0 --port 8082 -c 32768 `
  --jinja --reasoning_format deepseek --reasoning off
```

## Verify the APIs

Check model health and API availability:

```bash
curl http://localhost:8081/health
curl http://localhost:8081/v1/models
curl http://localhost:8082/health
curl http://localhost:8082/v1/models
```

PowerShell can use `Invoke-RestMethod` instead of `curl`:

```powershell
Invoke-RestMethod http://localhost:8081/v1/models
Invoke-RestMethod http://localhost:8082/v1/models
```

## Troubleshooting

- If a model file is missing, rerun the setup script from the repository root.
- If port `8081` or `8082` is already in use, stop the process using that port or configure a new port and update `LLM_BASE_URL`/`VISION_LLM_BASE_URL` in the backend.
- If startup fails with an out-of-memory error, close other applications or increase available RAM/VRAM. The text model uses 128k context in this configuration.
- If downloads are interrupted, rerun the setup script. Linux downloads resume with `wget -c` or `curl -C -`; Windows `Invoke-WebRequest` may need to be rerun manually.
