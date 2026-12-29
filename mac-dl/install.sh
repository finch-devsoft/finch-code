#!/usr/bin/env bash
set -euo pipefail

# Finch Code macOS installer
# Usage: curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/mac-dl/install.sh | bash
# Supports: macOS (Apple Silicon arm64 and Intel x64)

REPO="finch-devsoft/finch-code"
INSTALL_DIR="/Applications"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"

say() { printf "\033[1;38;5;208m[finch]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch]\033[0m %s\n" "$*" >&2; }
need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

need curl
need uname

OS="$(uname -s)"
ARCH="$(uname -m)"
if [ "$OS" != "Darwin" ]; then
  err "This installer is for macOS only (detected: $OS)."
  err "For Linux: curl -fsSL https://raw.githubusercontent.com/$REPO/main/linux-dl/install.sh | bash"
  err "For Windows: see https://github.com/$REPO/blob/main/windows-dl/install.ps1"
  exit 1
fi

MACOS_VER="$(sw_vers -productVersion 2>/dev/null || echo 0)"
MACOS_MAJOR="${MACOS_VER%%.*}"
if [ "${MACOS_MAJOR:-0}" -lt 12 ]; then
  err "Unsupported macOS version: ${MACOS_VER:-unknown}"
  err "Your macOS version must be macOS 12 Monterey or newer (macOS 12+)."
  err "Recommended: macOS 13 Ventura or newer."
  exit 1
fi

case "$ARCH" in
  x86_64) ARCH_LABEL="x64" ;;
  arm64) ARCH_LABEL="arm64" ;;
  *) err "Unsupported macOS architecture: $ARCH (supported: Apple Silicon arm64, Intel x64)"; exit 1 ;;
esac

say "Detecting latest Finch Code release for macOS ($ARCH_LABEL)..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"
[ -n "$RELEASE_JSON" ] || { err "Could not reach GitHub releases API. Download manually: https://github.com/$REPO/releases"; exit 1; }

# prefer dmg, then zip
ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep -i mac | grep -i "$ARCH_LABEL" | grep -i '\.dmg' | head -n1 || true)"
if [ -z "$ASSET_URL" ]; then
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep -i mac | grep -i "$ARCH_LABEL" | grep -i '\.zip' | head -n1 || true)"
fi
[ -n "$ASSET_URL" ] || { err "No macOS $ARCH_LABEL asset found. See: https://github.com/$REPO/releases"; exit 1; }

TMP="$(mktemp -d)"
cleanup() { hdiutil detach "$TMP/mnt" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

FILE="$TMP/finch-code-asset"
say "Downloading Finch Code for macOS ($ARCH_LABEL)..."
curl -fL --progress-bar "$ASSET_URL" -o "$FILE"

if echo "$ASSET_URL" | grep -qi '\.dmg'; then
  say "Mounting DMG..."
  mkdir -p "$TMP/mnt"
  hdiutil attach "$FILE" -nobrowse -quiet -mountpoint "$TMP/mnt"
  APP_SRC="$(find "$TMP/mnt" -maxdepth 2 -name '*.app' | head -n1)"
  [ -n "$APP_SRC" ] || { err "Could not find .app in DMG."; exit 1; }
  say "Installing to $INSTALL_DIR/Finch Code.app ..."
  rm -rf "$INSTALL_DIR/Finch Code.app"
  cp -R "$APP_SRC" "$INSTALL_DIR/Finch Code.app"
  hdiutil detach "$TMP/mnt" -quiet || true
else
  say "Extracting zip..."
  mkdir -p "$TMP/extracted"
  unzip -q "$FILE" -d "$TMP/extracted"
  APP_SRC="$(find "$TMP/extracted" -maxdepth 3 -name '*.app' | head -n1)"
  [ -n "$APP_SRC" ] || { err "Could not find .app in zip."; exit 1; }
  rm -rf "$INSTALL_DIR/Finch Code.app"
  cp -R "$APP_SRC" "$INSTALL_DIR/Finch Code.app"
fi

# install CLI
mkdir -p "$BIN_DIR"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true
ln -sf "$BIN_DIR/finch" "$BIN_DIR/finch-code" 2>/dev/null || true

say "Finch Code installed to /Applications/Finch Code.app"
say "CLI installed to $BIN_DIR/finch (if download succeeded)"
if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo "Add to PATH: export PATH=\"$BIN_DIR:\$PATH\""
fi
say "Done. Launch Finch Code from Applications or run: finch ."
