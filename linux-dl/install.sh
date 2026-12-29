#!/usr/bin/env bash
set -euo pipefail

# Finch Code Linux installer
# Usage: curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash
#
# Supported: Ubuntu, Debian, and most Linux distros (x64 / ARM64)
# NOT supported: Red Hat-based distros (RHEL, Fedora, CentOS, Rocky, AlmaLinux) are unsupported.

REPO="finch-devsoft/finch-code"
APP="finch-code"
INSTALL_DIR="${FINCH_INSTALL_DIR:-$HOME/.local/share/finch-code}"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"

say() { printf "\033[1;38;5;208m[finch]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch]\033[0m %s\n" "$*" >&2; }

need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

need curl
need tar
need uname

OS="$(uname -s)"
ARCH="$(uname -m)"

if [ "$OS" != "Linux" ]; then
  err "This installer supports Linux only (detected: $OS)."
  err "For macOS/Windows downloads, visit: https://github.com/$REPO/releases"
  exit 1
fi

# Basic glibc check (Electron requires reasonably modern glibc; best-effort)
if command -v ldd >/dev/null 2>&1; then
  GLIBC_VER="$(ldd --version 2>/dev/null | head -n1 | grep -oE '[0-9]+\.[0-9]+' | tail -n1 || true)"
  if [ -n "$GLIBC_VER" ]; then
    GLIBC_MAJOR="${GLIBC_VER%%.*}"; GLIBC_MINOR="${GLIBC_VER#*.}"
    if [ "${GLIBC_MAJOR:-0}" -lt 2 ] || { [ "${GLIBC_MAJOR:-0}" -eq 2 ] && [ "${GLIBC_MINOR:-0}" -lt 28 ]; }; then
      err "Unsupported or too-old glibc version: $GLIBC_VER (glibc 2.28+ required)."
      err "Use a newer supported Linux distro release (Ubuntu 20.04+/Debian 10+ or equivalent)."
      exit 1
    fi
  fi
fi

# Explicitly block Red Hat-based distros
if [ -f /etc/os-release ]; then
  . /etc/os-release
  ID_LIKE_LOWER="$(echo "${ID_LIKE:-} ${ID:-}" | tr '[:upper:]' '[:lower:]')"
  if echo "$ID_LIKE_LOWER" | grep -Eq '(rhel|fedora|centos|rocky|almalinux|redhat)'; then
    err "Unsupported Linux distribution detected: ${PRETTY_NAME:-$ID}"
    err "Red Hat-based distros (RHEL, Fedora, CentOS, Rocky, AlmaLinux) are not supported by Finch Code."
    err "Supported Linux options: Ubuntu, Debian, and most non-Red-Hat distros."
    err "You can still try a manual tar.gz/AppImage download from: https://github.com/$REPO/releases (not supported)."
    exit 1
  fi
fi

case "$ARCH" in
  x86_64|amd64) ARCH_LABEL="x64" ;;
  aarch64|arm64) ARCH_LABEL="arm64" ;;
  *)
    err "Unsupported architecture: $ARCH (supported: x86_64, arm64)"
    exit 1
    ;;
esac

say "Detecting latest Finch Code release..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"

if [ -z "$RELEASE_JSON" ]; then
  err "Could not reach GitHub releases API."
  err "You can download manually from: https://github.com/$REPO/releases"
  exit 1
fi

# pick asset url matching linux + arch + tar.gz (prefer tar.gz for portable install)
ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -i linux | grep -i "$ARCH_LABEL" | grep -i 'tar\.gz' | head -n1 | sed -E 's/.*"([^"]+)".*/\1/')"

if [ -z "$ASSET_URL" ]; then
  # fallback to any linux asset for arch
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -i linux | grep -i "$ARCH_LABEL" | head -n1 | sed -E 's/.*"([^"]+)".*/\1/')"
fi

if [ -z "$ASSET_URL" ]; then
  err "No Linux $ARCH_LABEL release asset found."
  err "Check available downloads at: https://github.com/$REPO/releases"
  exit 1
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

FILE="$TMP/finch-code.tar.gz"
say "Downloading Finch Code ($ARCH_LABEL)..."
curl -fL --progress-bar "$ASSET_URL" -o "$FILE"

say "Installing to $INSTALL_DIR ..."
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
tar -xzf "$FILE" -C "$INSTALL_DIR" --strip-components=1 2>/dev/null || tar -xzf "$FILE" -C "$INSTALL_DIR"

# find executable
EXEC=""
for c in "$INSTALL_DIR/finch-code" "$INSTALL_DIR/Finch Code" "$INSTALL_DIR/finch-code.bin" "$INSTALL_DIR/"*.AppImage; do
  if [ -f "$c" ]; then EXEC="$c"; break; fi
done
if [ -z "$EXEC" ]; then
  EXEC="$(find "$INSTALL_DIR" -maxdepth 2 -type f \( -name 'finch-code' -o -name '*Finch*Code*' \) | head -n1 || true)"
fi

if [ -z "$EXEC" ]; then
  err "Install extracted, but could not locate the Finch Code executable in $INSTALL_DIR"
  err "Please check the release archive contents: $ASSET_URL"
  exit 1
fi

chmod +x "$EXEC" || true
ln -sf "$EXEC" "$BIN_DIR/finch-code"

# desktop entry
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$DESKTOP_DIR" "$ICON_DIR"

# try to grab icon from install or repo
ICON_PATH="$ICON_DIR/finch-code.png"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/assets/icon.png" -o "$ICON_PATH" 2>/dev/null || true

cat > "$DESKTOP_DIR/finch-code.desktop" <<DESK
[Desktop Entry]
Name=Finch Code
Comment=AI-native IDE by Finch Developer Software
Exec=$BIN_DIR/finch-code %U
Terminal=false
Type=Application
Icon=${ICON_PATH}
Categories=Development;IDE;TextEditor;
StartupWMClass=finch-code
DESK

say "Finch Code installed."
echo
# Install Finch CLI
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true

say "Run it with: finch-code"
say "CLI: finch .   (open a folder/file from terminal)"
if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo
  err "Note: $BIN_DIR is not on your PATH."
  echo "  Add this to your shell profile:"
  echo "    export PATH=\"$BIN_DIR:\$PATH\""
fi
echo
say "Docs & releases: https://github.com/$REPO"
say "Note: Red Hat-based distros (RHEL/Fedora/CentOS/Rocky/Alma) are not supported."
