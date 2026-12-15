#!/usr/bin/env bash
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

# =============================================================================
# EduAgent Engine – One-time Setup Script
# =============================================================================
# Downloads llama.cpp prebuilt binaries and GGUF model files.
#
# Usage:
#   chmod +x setup_engine.sh
#   ./setup_engine.sh
#
# Environment variables (optional):
#   ENGINE_DIR     Path to engine directory              (default: ./engine)
#   LLAMA_BUILD    llama.cpp build tag to download       (default: b10235)
#   HF_TOKEN       HuggingFace token (for gated models)
#   SKIP_LLAMA     Set to "1" to skip llama.cpp download
#   SKIP_MODELS    Set to "1" to skip model downloads
#
# HuggingFace repo overrides (optional):
#   HF_REPO_GEMMA      default: bartowski/google_gemma-4-it-GGUF
#   HF_REPO_MINICPM    default: openbmb/MiniCPM-V-4_5-GGUF
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="${ENGINE_DIR:-$SCRIPT_DIR/engine}"
LLAMA_BUILD="${LLAMA_BUILD:-b10235}"

# HuggingFace repos
HF_REPO_GEMMA="${HF_REPO_GEMMA:-unsloth/gemma-4-E4B-it-GGUF}"
HF_REPO_MINICPM="${HF_REPO_MINICPM:-openbmb/MiniCPM-V-4_5-GGUF}"

echo "================================================================="
echo " EduAgent Engine Setup"
echo "================================================================="
echo "[info] Engine dir:   $ENGINE_DIR"
echo "[info] llama build:  $LLAMA_BUILD"

mkdir -p "$ENGINE_DIR"

# ---------------------------------------------------------------------------
# Detect download tool (wget preferred, curl fallback)
# ---------------------------------------------------------------------------

if command -v wget &>/dev/null; then
    _dl() {
        local out="$1" url="$2"
        wget -q --show-progress -c -O "$out" "$url"
    }
    _dl_hf() {
        local out="$1" url="$2"
        if [[ -n "${HF_TOKEN:-}" ]]; then
            wget -q --show-progress -c --header "Authorization: Bearer $HF_TOKEN" -O "$out" "$url"
        else
            _dl "$out" "$url"
        fi
    }
elif command -v curl &>/dev/null; then
    _dl() {
        local out="$1" url="$2"
        curl -fL --progress-bar -C - -o "$out" "$url"
    }
    _dl_hf() {
        local out="$1" url="$2"
        if [[ -n "${HF_TOKEN:-}" ]]; then
            curl -fL --progress-bar -C - -H "Authorization: Bearer $HF_TOKEN" -o "$out" "$url"
        else
            _dl "$out" "$url"
        fi
    }
else
    echo "[ERROR] Neither wget nor curl found. Install one and retry."
    exit 1
fi

# ---------------------------------------------------------------------------
# llama.cpp prebuilt binaries
# ---------------------------------------------------------------------------

LLAMA_DIR="$ENGINE_DIR/llama-${LLAMA_BUILD}"

if [[ "${SKIP_LLAMA:-0}" == "1" ]]; then
    echo ""
    echo "[llama] Skipping llama.cpp download (SKIP_LLAMA=1)"
elif [[ -d "$LLAMA_DIR" && -x "$LLAMA_DIR/llama-server" ]]; then
    echo ""
    echo "[llama] llama-$LLAMA_BUILD already present – skipping"
else
    echo ""
    echo "[llama] Detecting platform..."

    OS="$(uname -s)"
    ARCH="$(uname -m)"

    if [[ "$OS/$ARCH" != "Linux/x86_64" ]]; then
        echo "[ERROR] Unsupported platform: $OS/$ARCH (only Linux/x86_64 is supported)"
        echo "        Download llama.cpp manually from:"
        echo "        https://github.com/ggml-org/llama.cpp/releases/tag/$LLAMA_BUILD"
        exit 1
    fi

    LLAMA_PKG="llama-${LLAMA_BUILD}-bin-ubuntu-vulkan-x64.tar.gz"

    LLAMA_URL="https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_BUILD}/${LLAMA_PKG}"
    LLAMA_PKG_PATH="$ENGINE_DIR/$LLAMA_PKG"

    if [[ -f "$LLAMA_PKG_PATH" ]]; then
        echo "[llama] Archive $LLAMA_PKG already downloaded – skipping fetch"
    else
        echo "[llama] Downloading $LLAMA_PKG..."
        _dl "$LLAMA_PKG_PATH" "$LLAMA_URL"
    fi

    echo "[llama] Extracting to $LLAMA_DIR..."
    mkdir -p "$LLAMA_DIR"

    if [[ "$LLAMA_PKG" == *.tar.gz ]]; then
        tar -xzf "$LLAMA_PKG_PATH" -C "$LLAMA_DIR" --strip-components=1
    else
        unzip -q -o "$LLAMA_PKG_PATH" -d "$LLAMA_DIR"
    fi

    # Make binaries executable (skip shared libs and text files)
    find "$LLAMA_DIR" -maxdepth 2 -type f \
        ! -name "*.so*" ! -name "*.dll" ! -name "*.dylib" \
        ! -name "*.txt" ! -name "LICENSE" ! -name "*.md" \
        -exec chmod +x {} \;

    echo "[llama] llama-$LLAMA_BUILD ready."
fi

# ---------------------------------------------------------------------------
# GGUF model files
# ---------------------------------------------------------------------------

if [[ "${SKIP_MODELS:-0}" == "1" ]]; then
    echo ""
    echo "[models] Skipping model downloads (SKIP_MODELS=1)"
else
    echo ""
    echo "[models] Checking model files..."

    HF_BASE="https://huggingface.co"

    # Format: "local filename | HF repo | HF filename in repo"
    declare -a MODELS=(
        "gemma-4-E4B-it-Q4_K_M.gguf   | $HF_REPO_GEMMA   | gemma-4-E4B-it-Q4_K_M.gguf"
        "MiniCPM-V-4_5-Q4_K_M.gguf   | $HF_REPO_MINICPM | MiniCPM-V-4_5-Q4_K_M.gguf"
        "mmproj-model-f16.gguf         | $HF_REPO_MINICPM | mmproj-model-f16.gguf"
    )

    for entry in "${MODELS[@]}"; do
        IFS='|' read -r local_name hf_repo hf_file <<< "$entry"
        # Trim whitespace
        local_name="${local_name// /}"
        hf_repo="${hf_repo// /}"
        hf_file="${hf_file// /}"

        local_path="$ENGINE_DIR/$local_name"

        if [[ -f "$local_path" ]]; then
            size_mb=$(( $(stat -c%s "$local_path" 2>/dev/null || stat -f%z "$local_path") / 1048576 ))
            echo "[models] ✓ $local_name (${size_mb} MB) – already present"
        else
            url="${HF_BASE}/${hf_repo}/resolve/main/${hf_file}"
            echo "[models] Downloading $local_name from $hf_repo..."
            echo "[models]   URL: $url"
            _dl_hf "$local_path" "$url"
            size_mb=$(( $(stat -c%s "$local_path" 2>/dev/null || stat -f%z "$local_path") / 1048576 ))
            echo "[models] ✓ $local_name downloaded (${size_mb} MB)"
        fi
    done
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

echo ""
echo "================================================================="
echo " Engine setup complete"
echo "================================================================="
echo ""

echo "  Binaries  →  $ENGINE_DIR/llama-$LLAMA_BUILD/"
echo ""
echo "  Models:"
for f in "gemma-4-E4B-it-Q4_K_M.gguf" "MiniCPM-V-4_5-Q4_K_M.gguf" "mmproj-model-f16.gguf"; do
    if [[ -f "$ENGINE_DIR/$f" ]]; then
        size_mb=$(( $(stat -c%s "$ENGINE_DIR/$f" 2>/dev/null || stat -f%z "$ENGINE_DIR/$f") / 1048576 ))
        echo "    ✓ $f  (${size_mb} MB)"
    else
        echo "    ✗ $f  ← MISSING"
    fi
done

echo ""
echo "  To start the vision model (port 8082):"
echo "    cd $ENGINE_DIR && \\"
echo "    ./llama-${LLAMA_BUILD}/llama-server \\"
echo "        -m MiniCPM-V-4_5-Q4_K_M.gguf \\"
echo "        --mmproj mmproj-model-f16.gguf \\"
echo "        --host 0.0.0.0 --port 8082 -c 32768 \\"
echo "        --jinja --reasoning_format deepseek --reasoning off"
echo ""
echo "  To start the text model (port 8081):"
echo "    cd $ENGINE_DIR && \\"
echo "    ./llama-${LLAMA_BUILD}/llama-server \\"
echo "        -m gemma-4-E4B-it-Q4_K_M.gguf \\"
echo "        --host 0.0.0.0 --port 8081 -c 32768 \\"
echo "        --jinja --reasoning_format deepseek"
echo ""
echo "================================================================="
