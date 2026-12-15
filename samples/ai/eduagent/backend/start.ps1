# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Backend - Start Script (Windows)
# =============================================================================
# Starts all MCP servers and the API gateway as background processes, then
# waits. Press Ctrl+C to cleanly shut everything down.
#
# Usage:
#   .\start.ps1
#
# Environment variables (optional - can also be placed in a .env file):
#   EDUAGENT_DB_PATH   Path to the SQLite database  (default: ..\frontend\db.sqlite)
#   LLM_BASE_URL       OpenAI-compatible API base   (default: http://localhost:8081/v1)
#   VISION_LLM_BASE_URL Vision model API base       (default: http://localhost:8082/v1)
#   LLM_MODEL          Model name                   (default: dummy)
#   OPENAI_API_KEY     API key for the LLM
#   GATEWAY_PORT       Gateway listen port          (default: 8000)
# =============================================================================

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogDir = Join-Path $ScriptDir "logs"
$VenvDir = Join-Path $ScriptDir "venvs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
New-Item -ItemType Directory -Force -Path $VenvDir | Out-Null

# ---------------------------------------------------------------------------
# Load .env if present
# ---------------------------------------------------------------------------
$envFile = Join-Path $ScriptDir ".env"
if (Test-Path $envFile) {
    Write-Host "[env] Loading $envFile"
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line -split "=", 2
            [System.Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
        }
    }
}

# ---------------------------------------------------------------------------
# Virtual environments (via uv, which manages its own Python and avoids the
# Windows Store execution-alias stub that Get-Command finds but can't run)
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

function Install-Venv {
    param([string]$Name, [string]$Req)
    $venvPath = Join-Path $VenvDir $Name
    $pyExe = Join-Path $venvPath "Scripts\python.exe"

    if ((Test-Path $venvPath) -and -not (Test-Path $pyExe)) {
        Write-Host "[venv] $venvPath exists but looks broken - recreating"
        Remove-Item -Recurse -Force $venvPath
    }

    if (-not (Test-Path $venvPath)) {
        Write-Host "[venv] Creating '$Name' virtual environment..."
        & $UvExe venv $venvPath --python 3.12
    }

    if (-not (Test-Path $pyExe)) {
        Write-Host "[ERROR] venv creation failed - $pyExe was not created." -ForegroundColor Red
        exit 1
    }

    Write-Host "[venv] Installing '$Name' dependencies from $Req..."
    & $UvExe pip install -q -r $Req --python $pyExe
    Write-Host "[venv] '$Name' ready."
}

Install-Venv -Name "mcp"     -Req (Join-Path $ScriptDir "mcp_servers\requirements.txt")
Install-Venv -Name "gateway" -Req (Join-Path $ScriptDir "requirements.txt")

$McpPy = Join-Path $VenvDir "mcp\Scripts\python.exe"
$GatewayPy = Join-Path $VenvDir "gateway\Scripts\python.exe"

# ---------------------------------------------------------------------------
# Cleanup - kill all child processes on exit
# ---------------------------------------------------------------------------
$Global:ChildProcs = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

function Stop-AllServices {
    Write-Host ""
    Write-Host "[stop] Shutting down all services..."
    foreach ($p in $Global:ChildProcs) {
        try {
            if (-not $p.HasExited) {
                Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            }
        } catch {}
    }
    Write-Host "[stop] Done."
}

# ---------------------------------------------------------------------------
# Helper: start a process, log stdout/stderr, record it for cleanup
# ---------------------------------------------------------------------------
function Start-Service {
    param(
        [string]$Label,
        [string]$Py,
        [string[]]$ProcArgs
    )

    $logFile = Join-Path $LogDir "$Label.log"
    $errFile = Join-Path $LogDir "$Label.err.log"
    Write-Host "[start] $Label  ->  $logFile"

    $proc = Start-Process -FilePath $Py -ArgumentList $ProcArgs -WorkingDirectory $ScriptDir `
        -RedirectStandardOutput $logFile -RedirectStandardError $errFile `
        -NoNewWindow -PassThru

    # Brief pause so each server can bind its port before the next one starts
    Start-Sleep -Milliseconds 400

    if ($proc.HasExited) {
        Write-Host "[ERROR] $Label failed to start. Check $logFile" -ForegroundColor Red
        Stop-AllServices
        exit 1
    }

    $Global:ChildProcs.Add($proc)
}

Set-Location $ScriptDir

Write-Host "================================================================="
Write-Host " EduAgent Backend"
Write-Host "================================================================="

try {
    # -----------------------------------------------------------------------
    # MCP Servers
    # -----------------------------------------------------------------------
    Write-Host ""
    Write-Host "[mcp] Starting MCP servers..."

    Start-Service -Label "mcp-attendance" -Py $McpPy -ProcArgs @("mcp_servers/attendance.py")
    Start-Service -Label "mcp-behavioral" -Py $McpPy -ProcArgs @("mcp_servers/behavioral.py")
    Start-Service -Label "mcp-mastery"    -Py $McpPy -ProcArgs @("mcp_servers/mastery.py")
    Start-Service -Label "mcp-insights"   -Py $McpPy -ProcArgs @("mcp_servers/insights.py")
    Start-Service -Label "mcp-reports"    -Py $McpPy -ProcArgs @("mcp_servers/reports.py")
    Start-Service -Label "mcp-students"   -Py $McpPy -ProcArgs @("mcp_servers/students.py")
    Start-Service -Label "mcp-marking"    -Py $McpPy -ProcArgs @("mcp_servers/marking.py")

    Write-Host ""
    Write-Host "[mcp] Waiting for MCP servers to fully initialize..."
    Start-Sleep -Seconds 2

    # -----------------------------------------------------------------------
    # API Gateway
    # -----------------------------------------------------------------------
    Write-Host ""
    Write-Host "[gateway] Starting API gateway..."

    $GatewayPort = if ($env:GATEWAY_PORT) { $env:GATEWAY_PORT } else { "8000" }

    Start-Service -Label "gateway" -Py $GatewayPy -ProcArgs @(
        "-m", "uvicorn", "gateway:app",
        "--host", "0.0.0.0",
        "--port", $GatewayPort,
        "--log-level", "info"
    )

    # -----------------------------------------------------------------------
    # Summary
    # -----------------------------------------------------------------------
    $studentsPort   = if ($env:STUDENTS_PORT)   { $env:STUDENTS_PORT }   else { "5774" }
    $attendancePort = if ($env:ATTENDANCE_PORT) { $env:ATTENDANCE_PORT } else { "5775" }
    $behavioralPort = if ($env:BEHAVIORAL_PORT) { $env:BEHAVIORAL_PORT } else { "5776" }
    $masteryPort    = if ($env:MASTERY_PORT)    { $env:MASTERY_PORT }    else { "5777" }
    $insightsPort   = if ($env:INSIGHTS_PORT)   { $env:INSIGHTS_PORT }   else { "5778" }
    $reportsPort    = if ($env:REPORTS_PORT)    { $env:REPORTS_PORT }    else { "5779" }
    $markingPort    = if ($env:MARKING_PORT)    { $env:MARKING_PORT }    else { "5780" }

    Write-Host ""
    Write-Host "================================================================="
    Write-Host " All services running"
    Write-Host "================================================================="
    Write-Host ""
    Write-Host "  Gateway      ->  http://localhost:$GatewayPort"
    Write-Host "  Students     ->  http://localhost:$studentsPort/mcp"
    Write-Host "  Attendance   ->  http://localhost:$attendancePort/mcp"
    Write-Host "  Behavioral   ->  http://localhost:$behavioralPort/mcp"
    Write-Host "  Mastery      ->  http://localhost:$masteryPort/mcp"
    Write-Host "  Insights     ->  http://localhost:$insightsPort/mcp"
    Write-Host "  Reports      ->  http://localhost:$reportsPort/mcp"
    Write-Host "  Marking      ->  http://localhost:$markingPort/mcp"
    Write-Host ""
    Write-Host "  Logs         ->  $LogDir\"
    Write-Host ""
    Write-Host "  Press Ctrl+C to stop all services."
    Write-Host "================================================================="
    Write-Host ""

    # Block until interrupted or a child process dies
    while ($true) {
        Start-Sleep -Seconds 1
        $alive = $Global:ChildProcs | Where-Object { -not $_.HasExited }
        if ($alive.Count -eq 0) {
            Write-Host "[stop] All services exited."
            break
        }
    }
}
finally {
    Stop-AllServices
}
