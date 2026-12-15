#!/usr/bin/env bash
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Backend – Start Script
# =============================================================================
# Starts all MCP servers and the API gateway in the background, then waits.
# Press Ctrl+C (or send SIGTERM) to cleanly shut everything down.
#
# Usage:
#   chmod +x start.sh
#   ./start.sh
#
# Environment variables (optional – can also be placed in a .env file):
#   EDUAGENT_DB_PATH   Path to the SQLite database  (default: ../frontend/db.sqlite)
#   LLM_BASE_URL       OpenAI-compatible API base   (default: http://localhost:8081/v1)
#   VISION_LLM_BASE_URL Vision model API base       (default: http://localhost:8082/v1)
#   LLM_MODEL          Model name                   (default: dummy)
#   OPENAI_API_KEY     API key for the LLM
#   GATEWAY_PORT       Gateway listen port          (default: 8000)
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/logs"
VENV_DIR="$SCRIPT_DIR/venvs"
mkdir -p "$LOG_DIR" "$VENV_DIR"

# ---------------------------------------------------------------------------
# Load .env if present
# ---------------------------------------------------------------------------
if [[ -f "$SCRIPT_DIR/.env" ]]; then
    echo "[env] Loading $SCRIPT_DIR/.env"
    set -a
    # shellcheck source=/dev/null
    source "$SCRIPT_DIR/.env"
    set +a
fi

# ---------------------------------------------------------------------------
# Virtual environments (via uv; its venvs have no pip, so use `uv pip`)
# ---------------------------------------------------------------------------
UV_EXE="$(command -v uv || true)"
if [[ -z "$UV_EXE" && -x "$HOME/.local/bin/uv" ]]; then
    UV_EXE="$HOME/.local/bin/uv"
fi
if [[ -z "$UV_EXE" ]]; then
    echo "[ERROR] uv not found. Run ../setup_backend.sh first." >&2
    exit 1
fi

setup_venv() {
    local name="$1"
    local req="$2"
    local venv_path="$VENV_DIR/$name"

    if [[ -d "$venv_path" && ! -x "$venv_path/bin/python" ]]; then
        echo "[venv] $venv_path exists but looks broken - recreating"
        rm -rf "$venv_path"
    fi

    if [[ ! -d "$venv_path" ]]; then
        echo "[venv] Creating '$name' virtual environment..."
        "$UV_EXE" venv "$venv_path" --python 3.12
    fi

    echo "[venv] Installing '$name' dependencies from $req..."
    "$UV_EXE" pip install -q -r "$req" --python "$venv_path/bin/python"
    echo "[venv] '$name' ready."
}

setup_venv "mcp"     "$SCRIPT_DIR/mcp_servers/requirements.txt"
setup_venv "gateway" "$SCRIPT_DIR/requirements.txt"

MCP_PY="$VENV_DIR/mcp/bin/python"
GATEWAY_PY="$VENV_DIR/gateway/bin/python"

# ---------------------------------------------------------------------------
# Cleanup – kill all child processes on exit
# ---------------------------------------------------------------------------
PIDS=()

cleanup() {
    echo ""
    echo "[stop] Shutting down all services..."
    for pid in "${PIDS[@]:-}"; do
        if kill -0 "$pid" 2>/dev/null; then
            kill "$pid" 2>/dev/null || true
        fi
    done
    # Give processes a moment to exit cleanly
    sleep 1
    for pid in "${PIDS[@]:-}"; do
        kill -9 "$pid" 2>/dev/null || true
    done
    echo "[stop] Done."
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------------------
# Helper: start a process, log stdout/stderr, record its PID
# Usage: start_service <label> <python_bin> <args...>
# ---------------------------------------------------------------------------
start_service() {
    local label="$1"
    local py="$2"
    local log_file="$LOG_DIR/${label}.log"
    shift 2  # remaining args are the script + its arguments

    echo "[start] $label  →  $log_file"
    "$py" "$@" > "$log_file" 2>&1 &
    local pid=$!
    PIDS+=("$pid")

    # Brief pause so each server can bind its port before the next one starts
    sleep 0.4

    if ! kill -0 "$pid" 2>/dev/null; then
        echo "[ERROR] $label failed to start. Check $log_file"
        exit 1
    fi
}

# ---------------------------------------------------------------------------
# Change into backend directory so relative imports work
# ---------------------------------------------------------------------------
cd "$SCRIPT_DIR"

echo "================================================================="
echo " EduAgent Backend"
echo "================================================================="

# ---------------------------------------------------------------------------
# MCP Servers
# ---------------------------------------------------------------------------
echo ""
echo "[mcp] Starting MCP servers..."

start_service "mcp-attendance"   "$MCP_PY"  mcp_servers/attendance.py
start_service "mcp-behavioral"   "$MCP_PY"  mcp_servers/behavioral.py
start_service "mcp-mastery"      "$MCP_PY"  mcp_servers/mastery.py
start_service "mcp-insights"     "$MCP_PY"  mcp_servers/insights.py
start_service "mcp-reports"      "$MCP_PY"  mcp_servers/reports.py
start_service "mcp-students"     "$MCP_PY"  mcp_servers/students.py
start_service "mcp-marking"      "$MCP_PY"  mcp_servers/marking.py

echo ""
echo "[mcp] Waiting for MCP servers to fully initialize..."
sleep 2

# ---------------------------------------------------------------------------
# API Gateway
# ---------------------------------------------------------------------------
echo ""
echo "[gateway] Starting API gateway..."

GATEWAY_PORT="${GATEWAY_PORT:-8000}"

"$GATEWAY_PY" -m uvicorn gateway:app \
    --host 0.0.0.0 \
    --port "$GATEWAY_PORT" \
    --log-level info \
    > "$LOG_DIR/gateway.log" 2>&1 &
PIDS+=($!)
sleep 1

if ! kill -0 "${PIDS[-1]}" 2>/dev/null; then
    echo "[ERROR] Gateway failed to start. Check $LOG_DIR/gateway.log"
    exit 1
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
echo ""
echo "================================================================="
echo " All services running"
echo "================================================================="
echo ""
echo "  Gateway      →  http://localhost:${GATEWAY_PORT}"
echo "  Students     →  http://localhost:${STUDENTS_PORT:-5774}/mcp"
echo "  Attendance   →  http://localhost:${ATTENDANCE_PORT:-5775}/mcp"
echo "  Behavioral   →  http://localhost:${BEHAVIORAL_PORT:-5776}/mcp"
echo "  Mastery      →  http://localhost:${MASTERY_PORT:-5777}/mcp"
echo "  Insights     →  http://localhost:${INSIGHTS_PORT:-5778}/mcp"
echo "  Reports      →  http://localhost:${REPORTS_PORT:-5779}/mcp"
echo "  Marking      →  http://localhost:${MARKING_PORT:-5780}/mcp"
echo ""
echo "  Logs         →  $LOG_DIR/"
echo ""
echo "  Press Ctrl+C to stop all services."
echo "================================================================="
echo ""

# Block until the user interrupts or a child process dies
wait
