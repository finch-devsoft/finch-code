#!/usr/bin/env bash
set -euo pipefail

# Finch Code Raspberry Pi installer (LIGHTWEIGHT)
# Recommended for: Ubuntu (ARM64) on Raspberry Pi 5 / Raspberry Pi 4, and Raspberry Pi OS (64-bit).
# Usage: curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
#
# Notes:
# - Installs the Linux ARM64 build with Raspberry Pi-friendly defaults.
# - Disables GPU/sandbox features that can be heavy/problematic on some Pi setups.
# - Red Hat-based distros are NOT supported.

REPO="finch-devsoft/finch-code"
INSTALL_DIR="${FINCH_INSTALL_DIR:-$HOME/.local/share/finch-code}"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"

say() { printf "\033[1;38;5;208m[finch-rpi]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch-rpi]\033[0m %s\n" "$*" >&2; }
need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

need curl
need tar
need uname

OS="$(uname -s)"
ARCH="$(uname -m)"

if [ "$OS" != "Linux" ]; then
  err "This installer is for Linux only (detected: $OS)."; exit 1; fi

# Raspberry Pi / ARM64 requirements
if command -v ldd >/dev/null 2>&1; then
  GLIBC_VER="$(ldd --version 2>/dev/null | head -n1 | grep -oE '[0-9]+\.[0-9]+' | tail -n1 || true)"
  if [ -n "$GLIBC_VER" ]; then
    GLIBC_MAJOR="${GLIBC_VER%%.*}"; GLIBC_MINOR="${GLIBC_VER#*.}"
    if [ "${GLIBC_MAJOR:-0}" -lt 2 ] || { [ "${GLIBC_MAJOR:-0}" -eq 2 ] && [ "${GLIBC_MINOR:-0}" -lt 28 ]; }; then
      err "Unsupported or too-old glibc version: $GLIBC_VER (glibc 2.28+ required)."
      err "Use Ubuntu 20.04+ (64-bit) or Raspberry Pi OS / Debian 11+ (64-bit)."
      exit 1
    fi
  fi
fi

case "$ARCH" in
  aarch64|arm64) ARCH_LABEL="arm64" ;;
  armv7l|armhf)
    err "Detected 32-bit ARM ($ARCH). Finch Code Raspberry Pi builds are provided for 64-bit OS (aarch64) only."
    err "Recommended: Raspberry Pi OS 64-bit or Ubuntu 64-bit on Raspberry Pi 4/5."
    exit 1
    ;;
  *)
    err "Unsupported architecture: $ARCH. This script is for Raspberry Pi 4/5 (ARM64)."
    exit 1
    ;;
esac

# Red Hat block
if [ -f /etc/os-release ]; then
  . /etc/os-release
  ID_LIKE_LOWER="$(echo "${ID_LIKE:-} ${ID:-}" | tr '[:upper:]' '[:lower:]')"
  if echo "$ID_LIKE_LOWER" | grep -Eq '(rhel|fedora|centos|rocky|almalinux|redhat)'; then
    err "Unsupported Linux distribution detected: ${PRETTY_NAME:-$ID}"
    err "Red Hat-based distros are not supported."
    exit 1
  fi
  say "Detected OS: ${PRETTY_NAME:-Linux}"
fi

# Recommend Ubuntu / Raspberry Pi OS but allow other non-RH ARM64 distros
if [ -f /etc/os-release ]; then
  . /etc/os-release
  ID_LIKE_LOWER="$(echo "${ID_LIKE:-} ${ID:-}" | tr '[:upper:]' '[:lower:]')"
  if ! echo "$ID_LIKE_LOWER" | grep -Eq '(debian|ubuntu|raspbian)'; then
    err "Note: This lightweight Pi installer is recommended for Ubuntu or Raspberry Pi OS (64-bit). Continuing anyway..."
  fi
fi

say "Fetching latest Finch Code release (Linux ARM64)..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"
[ -n "$RELEASE_JSON" ] || { err "Could not reach GitHub releases API. Manual download: https://github.com/$REPO/releases"; exit 1; }

ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep -i linux | grep -i "$ARCH_LABEL" | grep -i 'tar\.gz' | head -n1 || true)"
[ -n "$ASSET_URL" ] || { err "No Linux ARM64 tar.gz release asset found. See: https://github.com/$REPO/releases"; exit 1; }

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

FILE="$TMP/finch-code-arm64.tar.gz"
say "Downloading Finch Code (ARM64)..."
curl -fL --progress-bar "$ASSET_URL" -o "$FILE"

say "Installing to $INSTALL_DIR ..."
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
tar -xzf "$FILE" -C "$INSTALL_DIR" --strip-components=1 2>/dev/null || tar -xzf "$FILE" -C "$INSTALL_DIR"

EXEC=""
for c in "$INSTALL_DIR/finch-code" "$INSTALL_DIR/Finch Code" "$INSTALL_DIR/"*.AppImage; do
  if [ -f "$c" ]; then EXEC="$c"; break; fi
done
[ -n "$EXEC" ] || EXEC="$(find "$INSTALL_DIR" -maxdepth 2 -type f \( -name 'finch-code' -o -name '*Finch*Code*' \) | head -n1 || true)"
[ -n "$EXEC" ] || { err "Could not locate Finch Code executable after extract."; exit 1; }
chmod +x "$EXEC" || true

# Lightweight launcher wrapper (Raspberry Pi tuned)
WRAPPER="$BIN_DIR/finch-code"
cat > "$WRAPPER" <<WRAP
#!/usr/bin/env bash
# Finch Code Raspberry Pi launcher (lighter defaults)
export FINCH_RPI_MODE="\${FINCH_RPI_MODE:-1}"
# Lower GPU pressure on Pi; users can override by setting FINCH_RPI_MODE=0
if [ "\$FINCH_RPI_MODE" = "1" ]; then
  exec "$EXEC" --disable-gpu-sandbox --disable-dev-shm-usage --no-sandbox --js-flags="--max-old-space-size=1536" "\$@"
else
  exec "$EXEC" "\$@"
fi
WRAP
chmod +x "$WRAPPER"

# Install CLI (opens files/folders in Finch Code)
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true

# Desktop entry
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$DESKTOP_DIR" "$ICON_DIR"
ICON_PATH="$ICON_DIR/finch-code.png"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/assets/icon.png" -o "$ICON_PATH" 2>/dev/null || true
cat > "$DESKTOP_DIR/finch-code.desktop" <<DESK
[Desktop Entry]
Name=Finch Code (Raspberry Pi)
Comment=AI-native IDE by Finch Developer Software (Raspberry Pi lightweight mode)
Exec=$BIN_DIR/finch-code %U
Terminal=false
Type=Application
Icon=${ICON_PATH}
Categories=Development;IDE;TextEditor;
StartupWMClass=finch-code
DESK

say "Finch Code (Raspberry Pi lightweight) installed."
echo "Run: finch-code"
echo "CLI: finch ."
echo "Tip: set FINCH_RPI_MODE=0 to disable Pi-safe lightweight flags."
if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo "Add to PATH: export PATH=\"$BIN_DIR:\$PATH\""
fi
