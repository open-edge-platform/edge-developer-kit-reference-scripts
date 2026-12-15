#!/usr/bin/env bash
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Backend – One-time Setup Script
# =============================================================================
# Creates virtual environments and installs all Python dependencies.
#
# Usage:
#   chmod +x setup_backend.sh
#   ./setup_backend.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"
VENV_DIR="$BACKEND_DIR/venvs"

echo "================================================================="
echo " EduAgent Backend Setup"
echo "================================================================="

# ---------------------------------------------------------------------------
# Ensure uv is available (uv manages its own Python)
# ---------------------------------------------------------------------------
find_uv() {
    if command -v uv &>/dev/null; then
        command -v uv
    elif [[ -x "$HOME/.local/bin/uv" ]]; then
        echo "$HOME/.local/bin/uv"
    else
        echo ""
    fi
}

UV_EXE="$(find_uv)"
if [[ -z "$UV_EXE" ]]; then
    echo "[uv] uv not found - installing..."
    if command -v curl &>/dev/null; then
        curl -LsSf https://astral.sh/uv/install.sh | sh
    elif command -v wget &>/dev/null; then
        wget -qO- https://astral.sh/uv/install.sh | sh
    else
        echo "[ERROR] Neither curl nor wget found; cannot install uv." >&2
        echo "        Install it manually from https://docs.astral.sh/uv/getting-started/installation/"
        exit 1
    fi

    export PATH="$HOME/.local/bin:$PATH"
    UV_EXE="$(find_uv)"
fi

if [[ -z "$UV_EXE" ]]; then
    echo "[ERROR] Failed to install uv." >&2
    echo "        Install it manually from https://docs.astral.sh/uv/getting-started/installation/"
    exit 1
fi

echo "[info] uv: $($UV_EXE --version)"
echo "[info] Backend dir: $BACKEND_DIR"

mkdir -p "$VENV_DIR"

# ---------------------------------------------------------------------------
# Helper: create venv and install requirements
# ---------------------------------------------------------------------------
setup_venv() {
    local name="$1"
    local req="$2"
    local venv_path="$VENV_DIR/$name"

    local py_exe="$venv_path/bin/python"

    echo ""
    echo "[venv] Setting up '$name'..."

    if [[ -d "$venv_path" && ! -x "$py_exe" ]]; then
        echo "[venv] $venv_path exists but looks broken - recreating"
        rm -rf "$venv_path"
    fi

    if [[ ! -d "$venv_path" ]]; then
        "$UV_EXE" venv "$venv_path" --python 3.12
        echo "[venv] Created $venv_path"
    else
        echo "[venv] $venv_path already exists – skipping creation"
    fi

    if [[ ! -x "$py_exe" ]]; then
        echo "[ERROR] venv creation failed - $py_exe was not created." >&2
        exit 1
    fi

    echo "[venv] Installing dependencies from $req..."
    "$UV_EXE" pip install -r "$req" --python "$py_exe"
    echo "[venv] '$name' ready."
}

setup_venv "mcp"     "$BACKEND_DIR/mcp_servers/requirements.txt"
setup_venv "gateway" "$BACKEND_DIR/requirements.txt"

echo ""
echo "================================================================="
echo " Setup complete."
echo " Run ./backend/start.sh to start the backend."
echo "================================================================="
