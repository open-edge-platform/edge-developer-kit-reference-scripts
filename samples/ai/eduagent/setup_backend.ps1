# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Backend - One-time Setup Script (Windows)
# =============================================================================
# Creates virtual environments and installs all Python dependencies.
#
# Usage:
#   .\setup_backend.ps1
# =============================================================================

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $ScriptDir "backend"
$VenvDir = Join-Path $BackendDir "venvs"

Write-Host "================================================================="
Write-Host " EduAgent Backend Setup"
Write-Host "================================================================="

# ---------------------------------------------------------------------------
# Ensure uv is available (uv manages its own Python, avoiding the Windows
# Store execution-alias stub that Get-Command finds but can't actually run)
# ---------------------------------------------------------------------------
function Find-Uv {
    $uv = Get-Command uv -ErrorAction SilentlyContinue
    if ($uv) {
        return $uv.Source
    }

    $candidate = Join-Path $env:USERPROFILE ".local\bin\uv.exe"
    if (Test-Path $candidate) {
        return $candidate
    }

    return $null
}

$UvExe = Find-Uv
if (-not $UvExe) {
    Write-Host "[uv] uv not found - installing..."
    Invoke-Expression (Invoke-RestMethod -Uri "https://astral.sh/uv/install.ps1")
    $env:Path = "$(Join-Path $env:USERPROFILE '.local\bin');$env:Path"
    $UvExe = Find-Uv
}
if (-not $UvExe) {
    Write-Host "[ERROR] Failed to install uv." -ForegroundColor Red
    Write-Host "        Install it manually from https://docs.astral.sh/uv/getting-started/installation/"
    exit 1
}

Write-Host "[info] uv: $(& $UvExe --version)"
Write-Host "[info] Backend dir: $BackendDir"

New-Item -ItemType Directory -Force -Path $VenvDir | Out-Null

# ---------------------------------------------------------------------------
# Helper: create venv (via uv) and install requirements
# ---------------------------------------------------------------------------
function Install-Venv {
    param(
        [string]$Name,
        [string]$Req
    )

    $venvPath = Join-Path $VenvDir $Name
    $pyExe = Join-Path $venvPath "Scripts\python.exe"

    Write-Host ""
    Write-Host "[venv] Setting up '$Name'..."

    if ((Test-Path $venvPath) -and -not (Test-Path $pyExe)) {
        Write-Host "[venv] $venvPath exists but looks broken - recreating"
        Remove-Item -Recurse -Force $venvPath
    }

    if (-not (Test-Path $venvPath)) {
        & $UvExe venv $venvPath --python 3.12
        Write-Host "[venv] Created $venvPath"
    } else {
        Write-Host "[venv] $venvPath already exists - skipping creation"
    }

    if (-not (Test-Path $pyExe)) {
        Write-Host "[ERROR] venv creation failed - $pyExe was not created." -ForegroundColor Red
        exit 1
    }

    Write-Host "[venv] Installing dependencies from $Req..."
    & $UvExe pip install -r $Req --python $pyExe
    Write-Host "[venv] '$Name' ready."
}

Install-Venv -Name "mcp"     -Req (Join-Path $BackendDir "mcp_servers\requirements.txt")
Install-Venv -Name "gateway" -Req (Join-Path $BackendDir "requirements.txt")

Write-Host ""
Write-Host "================================================================="
Write-Host " Setup complete."
Write-Host " Run .\backend\start.ps1 to start the backend."
Write-Host "================================================================="
