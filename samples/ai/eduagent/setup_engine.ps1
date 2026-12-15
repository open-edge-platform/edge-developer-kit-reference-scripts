# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Engine - One-time Setup Script (Windows)
# =============================================================================
# Downloads llama.cpp prebuilt binaries and GGUF model files.
#
# Usage:
#   .\setup_engine.ps1
#
# Environment variables (optional):
#   ENGINE_DIR     Path to engine directory              (default: .\engine)
#   LLAMA_BUILD    llama.cpp build tag to download       (default: b10235)
#   HF_TOKEN       HuggingFace token (for gated models)
#   SKIP_LLAMA     Set to "1" to skip llama.cpp download
#   SKIP_MODELS    Set to "1" to skip model downloads
#
# HuggingFace repo overrides (optional):
#   HF_REPO_GEMMA      default: unsloth/gemma-4-E4B-it-GGUF
#   HF_REPO_MINICPM    default: openbmb/MiniCPM-V-4_5-GGUF
# =============================================================================

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$EngineDir = if ($env:ENGINE_DIR) { $env:ENGINE_DIR } else { Join-Path $ScriptDir "engine" }
$LlamaBuild = if ($env:LLAMA_BUILD) { $env:LLAMA_BUILD } else { "b10235" }

$HfRepoGemma = if ($env:HF_REPO_GEMMA) { $env:HF_REPO_GEMMA } else { "unsloth/gemma-4-E4B-it-GGUF" }
$HfRepoMiniCpm = if ($env:HF_REPO_MINICPM) { $env:HF_REPO_MINICPM } else { "openbmb/MiniCPM-V-4_5-GGUF" }

Write-Host "================================================================="
Write-Host " EduAgent Engine Setup"
Write-Host "================================================================="
Write-Host "[info] Engine dir:   $EngineDir"
Write-Host "[info] llama build:  $LlamaBuild"

New-Item -ItemType Directory -Force -Path $EngineDir | Out-Null

# ---------------------------------------------------------------------------
# Helper: download a file, optionally with a HuggingFace bearer token
# ---------------------------------------------------------------------------
function Get-RemoteFile {
    param(
        [string]$OutFile,
        [string]$Url,
        [switch]$UseHfToken
    )

    $headers = @{}
    if ($UseHfToken -and $env:HF_TOKEN) {
        $headers["Authorization"] = "Bearer $($env:HF_TOKEN)"
    }

    Write-Host "       URL: $Url"
    Invoke-WebRequest -Uri $Url -OutFile $OutFile -Headers $headers
}

# ---------------------------------------------------------------------------
# llama.cpp prebuilt binaries
# ---------------------------------------------------------------------------
$LlamaDir = Join-Path $EngineDir "llama-$LlamaBuild"

if ($env:SKIP_LLAMA -eq "1") {
    Write-Host ""
    Write-Host "[llama] Skipping llama.cpp download (SKIP_LLAMA=1)"
} elseif ((Test-Path $LlamaDir) -and (Test-Path (Join-Path $LlamaDir "llama-server.exe"))) {
    Write-Host ""
    Write-Host "[llama] llama-$LlamaBuild already present - skipping"
} else {
    Write-Host ""
    Write-Host "[llama] Detecting platform..."

    if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
        Write-Host "[ERROR] Unsupported platform: Windows/$($env:PROCESSOR_ARCHITECTURE) (only Windows/AMD64 is supported)" -ForegroundColor Red
        Write-Host "        Download llama.cpp manually from:"
        Write-Host "        https://github.com/ggml-org/llama.cpp/releases/tag/$LlamaBuild"
        exit 1
    }

    $LlamaPkg = "llama-$LlamaBuild-bin-win-vulkan-x64.zip"
    $LlamaUrl = "https://github.com/ggml-org/llama.cpp/releases/download/$LlamaBuild/$LlamaPkg"
    $LlamaPkgPath = Join-Path $EngineDir $LlamaPkg

    if (Test-Path $LlamaPkgPath) {
        Write-Host "[llama] Archive $LlamaPkg already downloaded - skipping fetch"
    } else {
        Write-Host "[llama] Downloading $LlamaPkg..."
        Get-RemoteFile -OutFile $LlamaPkgPath -Url $LlamaUrl
    }

    Write-Host "[llama] Extracting to $LlamaDir..."
    New-Item -ItemType Directory -Force -Path $LlamaDir | Out-Null
    Expand-Archive -Path $LlamaPkgPath -DestinationPath $LlamaDir -Force

    # Some archives nest their contents in a single subfolder - flatten if so
    if (-not (Test-Path (Join-Path $LlamaDir "llama-server.exe"))) {
        $nested = Get-ChildItem -Path $LlamaDir -Directory
        if ($nested.Count -eq 1) {
            Get-ChildItem -Path $nested[0].FullName | Move-Item -Destination $LlamaDir -Force
            Remove-Item -Path $nested[0].FullName -Recurse -Force
        }
    }

    Write-Host "[llama] llama-$LlamaBuild ready."
}

# ---------------------------------------------------------------------------
# GGUF model files
# ---------------------------------------------------------------------------
if ($env:SKIP_MODELS -eq "1") {
    Write-Host ""
    Write-Host "[models] Skipping model downloads (SKIP_MODELS=1)"
} else {
    Write-Host ""
    Write-Host "[models] Checking model files..."

    $HfBase = "https://huggingface.co"

    # Format: local filename | HF repo | HF filename in repo
    $Models = @(
        @{ Name = "gemma-4-E4B-it-Q4_K_M.gguf"; Repo = $HfRepoGemma;   File = "gemma-4-E4B-it-Q4_K_M.gguf" },
        @{ Name = "MiniCPM-V-4_5-Q4_K_M.gguf";  Repo = $HfRepoMiniCpm; File = "MiniCPM-V-4_5-Q4_K_M.gguf" },
        @{ Name = "mmproj-model-f16.gguf";      Repo = $HfRepoMiniCpm; File = "mmproj-model-f16.gguf" }
    )

    foreach ($m in $Models) {
        $localPath = Join-Path $EngineDir $m.Name

        if (Test-Path $localPath) {
            $sizeMb = [math]::Round((Get-Item $localPath).Length / 1MB)
            Write-Host "[models] OK  $($m.Name) (${sizeMb} MB) - already present"
        } else {
            $url = "$HfBase/$($m.Repo)/resolve/main/$($m.File)"
            Write-Host "[models] Downloading $($m.Name) from $($m.Repo)..."
            Get-RemoteFile -OutFile $localPath -Url $url -UseHfToken
            $sizeMb = [math]::Round((Get-Item $localPath).Length / 1MB)
            Write-Host "[models] OK  $($m.Name) downloaded (${sizeMb} MB)"
        }
    }
}

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "================================================================="
Write-Host " Engine setup complete"
Write-Host "================================================================="
Write-Host ""
Write-Host "  Binaries  ->  $EngineDir\llama-$LlamaBuild\"
Write-Host ""
Write-Host "  Models:"
foreach ($f in @("gemma-4-E4B-it-Q4_K_M.gguf", "MiniCPM-V-4_5-Q4_K_M.gguf", "mmproj-model-f16.gguf")) {
    $p = Join-Path $EngineDir $f
    if (Test-Path $p) {
        $sizeMb = [math]::Round((Get-Item $p).Length / 1MB)
        Write-Host "    OK       $f  (${sizeMb} MB)"
    } else {
        Write-Host "    MISSING  $f"
    }
}

Write-Host ""
Write-Host "  To start the vision model (port 8082):"
Write-Host "    cd $EngineDir"
Write-Host "    .\llama-$LlamaBuild\llama-server.exe ``"
Write-Host "        -m MiniCPM-V-4_5-Q4_K_M.gguf ``"
Write-Host "        --mmproj mmproj-model-f16.gguf ``"
Write-Host "        --host 0.0.0.0 --port 8082 -c 32768 ``"
Write-Host "        --jinja --reasoning_format deepseek --reasoning off"
Write-Host ""
Write-Host "  To start the text model (port 8081):"
Write-Host "    cd $EngineDir"
Write-Host "    .\llama-$LlamaBuild\llama-server.exe ``"
Write-Host "        -m gemma-4-E4B-it-Q4_K_M.gguf ``"
Write-Host "        --host 0.0.0.0 --port 8081 -c 32768 ``"
Write-Host "        --jinja --reasoning_format deepseek"
Write-Host ""
Write-Host "================================================================="
