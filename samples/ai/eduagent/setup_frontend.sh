#!/usr/bin/env bash
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Frontend – One-time Setup Script
# =============================================================================
# Installs npm dependencies. The database tables are created on first start.
#
# Usage:
#   chmod +x setup_frontend.sh
#   ./setup_frontend.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$SCRIPT_DIR/frontend"

echo "================================================================="
echo " EduAgent Frontend Setup"
echo "================================================================="

# ---------------------------------------------------------------------------
# Install nvm if not already present, then ensure Node.js + npm are available
# ---------------------------------------------------------------------------
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

if [[ ! -d "$NVM_DIR" ]]; then
    echo "[nvm] Installing nvm..."
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
fi

# Load nvm into this shell session
# shellcheck source=/dev/null
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"

if ! command -v nvm &>/dev/null; then
    echo "[ERROR] nvm failed to load. Try reopening your terminal and re-running."
    exit 1
fi

# Install the LTS version of Node if node is not yet available
if ! command -v node &>/dev/null; then
    echo "[nvm] Installing Node.js LTS..."
    nvm install --lts
    nvm use --lts
    nvm alias default "lts/*"
fi

# npm ships with Node; verify it is present
if ! command -v npm &>/dev/null; then
    echo "[npm] npm not found – installing via nvm..."
    nvm install --lts
fi

echo "[info] Node:  $(node --version)"
echo "[info] npm:   $(npm --version)"
echo "[info] nvm:   $(nvm --version 2>/dev/null || echo 'not in shell')"
echo "[info] Frontend dir: $FRONTEND_DIR"

cd "$FRONTEND_DIR"

# ---------------------------------------------------------------------------
# Install npm dependencies
# ---------------------------------------------------------------------------
echo ""
echo "[npm] Installing dependencies..."
npm install
echo "[npm] Dependencies installed."

echo ""
echo "================================================================="
echo " Setup complete."
echo " Run './frontend/start.sh' to build and start the frontend."
echo "================================================================="
