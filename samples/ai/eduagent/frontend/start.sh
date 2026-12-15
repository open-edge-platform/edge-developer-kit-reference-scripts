#!/usr/bin/env bash
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Frontend – Build and Start Script (production mode)
# =============================================================================
# Builds the frontend, then serves it on http://localhost:8080.
# Run ../setup_frontend.sh once before using this script.
#
# Usage:
#   chmod +x start.sh
#   ./start.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Node.js may have been installed through nvm by setup_frontend.sh
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck source=/dev/null
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"

if ! command -v npm &>/dev/null; then
    echo "[ERROR] npm not found. Run ../setup_frontend.sh first." >&2
    exit 1
fi

cd "$SCRIPT_DIR"

if [[ ! -d node_modules ]]; then
    echo "[ERROR] Dependencies are not installed. Run ../setup_frontend.sh first." >&2
    exit 1
fi

echo "[build] Building the frontend..."
npm run build

echo "[start] Starting the frontend on http://localhost:8080 (Ctrl+C to stop)"
exec npm run start
