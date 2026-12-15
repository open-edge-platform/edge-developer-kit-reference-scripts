# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Frontend - One-time Setup Script (Windows)
# =============================================================================
# Installs npm dependencies. The database tables are created on first start.
#
# Usage:
#   .\setup_frontend.ps1
# =============================================================================

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$FrontendDir = Join-Path $ScriptDir "frontend"

Write-Host "================================================================="
Write-Host " EduAgent Frontend Setup"
Write-Host "================================================================="

# ---------------------------------------------------------------------------
# Ensure Node.js + npm are available
# ---------------------------------------------------------------------------
$node = Get-Command node -ErrorAction SilentlyContinue

if (-not $node) {
    Write-Host "[node] Node.js not found."

    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "[node] Installing Node.js LTS via winget..."
        winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements

        # Refresh PATH for the current session so node/npm are picked up
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
        $node = Get-Command node -ErrorAction SilentlyContinue
    }

    if (-not $node) {
        Write-Host "[ERROR] Node.js is still not available." -ForegroundColor Red
        Write-Host "        Install Node.js LTS manually from https://nodejs.org/ then re-run this script."
        exit 1
    }
}

$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) {
    Write-Host "[ERROR] npm not found even though Node.js is installed." -ForegroundColor Red
    exit 1
}

Write-Host "[info] Node: $(node --version)"
Write-Host "[info] npm:  $(npm --version)"
Write-Host "[info] Frontend dir: $FrontendDir"

Set-Location $FrontendDir

# ---------------------------------------------------------------------------
# Install npm dependencies
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "[npm] Installing dependencies..."
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "[npm] Dependencies installed."

Write-Host ""
Write-Host "================================================================="
Write-Host " Setup complete."
Write-Host " Run '.\frontend\start.ps1' to build and start the frontend."
Write-Host "================================================================="
