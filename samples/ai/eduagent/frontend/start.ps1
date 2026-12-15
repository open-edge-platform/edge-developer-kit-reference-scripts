# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Frontend - Build and Start Script (production mode, Windows)
# =============================================================================
# Builds the frontend, then serves it on http://localhost:8080.
# Run ..\setup_frontend.ps1 once before using this script.
#
# Usage:
#   .\start.ps1
# =============================================================================

$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] npm not found. Run ..\setup_frontend.ps1 first." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path "node_modules")) {
    Write-Host "[ERROR] Dependencies are not installed. Run ..\setup_frontend.ps1 first." -ForegroundColor Red
    exit 1
}

Write-Host "[build] Building the frontend..."
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[start] Starting the frontend on http://localhost:8080 (Ctrl+C to stop)"
npm run start
exit $LASTEXITCODE
