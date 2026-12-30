#!/usr/bin/env bash
set -euo pipefail

# Finch IDE family Raspberry Pi installer (LIGHTWEIGHT)
# Recommended for: Ubuntu (ARM64) on Raspberry Pi 5 / Raspberry Pi 4, and Raspberry Pi OS (64-bit).
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash -s -- finch-pyde
#
# Notes:
# - Installs the Linux ARM64 build with Raspberry Pi-friendly defaults.
# - Disables GPU/sandbox features that can be heavy/problematic on some Pi setups.
# - Red Hat-based distros are NOT supported.

REPO="finch-devsoft/finch-code"
DEFAULT_SLUG="finch-code"
SLUG="${1:-${FINCH_PRODUCT:-$DEFAULT_SLUG}}"
INSTALL_ROOT="${FINCH_INSTALL_ROOT:-$HOME/.local/share}"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"

say() { printf "\033[1;38;5;208m[finch-rpi]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch-rpi]\033[0m %s\n" "$*" >&2; }
need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

product_row() {
  case "$1" in
    finch-code)        echo "finch-code|Finch Code|finch-code|finch-code|1.5" ;;
    finch-script)      echo "finch-script|Finch Script|finch-script|finch-script|1.0" ;;
    finch-pyde)        echo "finch-pyde|Finch Pyde|finch-pyde|finch-pyde|1.0" ;;
    finch-rustygo)     echo "finch-rustygo|Finch Rustygo|finch-rustygo|finch-rustygo|1.0" ;;
    finch-cmonster)    echo "finch-cmonster|Finch CMonster|finch-cmonster|finch-cmonster|1.0" ;;
    finch-cup-of-java) echo "finch-cup-of-java|Finch Cup of Java|finch-cup-of-java|finch-cup-of-java|1.0" ;;
    finch-database)    echo "finch-database|Finch Database|finch-database|finch-database|1.0" ;;
    finch-webby)       echo "finch-webby|Finch Webby|finch-webby|finch-webby|1.0" ;;
    finch-shell)       echo "finch-shell|Finch Shell|finch-shell|finch-shell|1.0" ;;
    finch-docker)      echo "finch-docker|Finch Docker Support IDE|finch-docker-ide|finch-docker-ide|1.0" ;;
    finch-php)         echo "finch-php|Finch PHP IDE|finch-php|finch-php|1.0" ;;
    finch-etcetera)    echo "finch-etcetera|Finch Etcetera|finch-etcetera|finch-etcetera|1.0" ;;
    *) return 1 ;;
  esac
}

ROW="$(product_row "$SLUG" || true)"
if [ -z "$ROW" ]; then
  err "Unknown product slug: $SLUG"; exit 1
fi
IFS='|' read -r SLUG PRODUCT_NAME EXECUTABLE APT_PACKAGE MIN_RAM_GB <<< "$ROW"
INSTALL_DIR="${FINCH_INSTALL_DIR:-$INSTALL_ROOT/$SLUG}"

need curl
need tar
need uname

OS="$(uname -s)"
ARCH="$(uname -m)"
if [ "$OS" != "Linux" ]; then
  err "This installer is for Linux only (detected: $OS)."; exit 1
fi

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
    err "Detected 32-bit ARM ($ARCH). Finch IDE Raspberry Pi builds are provided for 64-bit OS (aarch64) only."
    err "Recommended: Raspberry Pi OS 64-bit or Ubuntu 64-bit on Raspberry Pi 4/5."
    exit 1
    ;;
  *)
    err "Unsupported architecture: $ARCH. This script is for Raspberry Pi 4/5 (ARM64)."
    exit 1
    ;;
esac

# RAM guidance
if [ -r /proc/meminfo ]; then
  MEM_KB="$(awk '/MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  MEM_GB_AWK="$(awk "BEGIN {printf \"%.2f\", ${MEM_KB:-0}/1048576}")"
  if awk "BEGIN {exit !(${MEM_GB_AWK} < 1.0)}"; then
    err "Low RAM detected (${MEM_GB_AWK} GB). Finch IDEs need >= 1.0 GB RAM; ${PRODUCT_NAME} recommends >= ${MIN_RAM_GB} GB."
  elif awk "BEGIN {exit !(${MEM_GB_AWK} < ${MIN_RAM_GB})}"; then
    err "Warning: ${MEM_GB_AWK} GB RAM detected. ${PRODUCT_NAME} recommends >= ${MIN_RAM_GB} GB RAM on Raspberry Pi."
    err "Tip: finch-pyde, finch-shell, finch-webby are lighter choices on 2GB/4GB Pi models."
  fi
fi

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
  if ! echo "$ID_LIKE_LOWER" | grep -Eq '(debian|ubuntu|raspbian)'; then
    err "Note: This lightweight Pi installer is recommended for Ubuntu or Raspberry Pi OS (64-bit). Continuing anyway..."
  fi
fi

say "Fetching latest Finch release for $PRODUCT_NAME (Linux ARM64)..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"
[ -n "$RELEASE_JSON" ] || { err "Could not reach GitHub releases API. Manual download: https://github.com/$REPO/releases"; exit 1; }

VERSION="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"tag_name"\s*:\s*"v?[^"]+"' | head -n1 | sed -E 's/.*"v?([^"]+)".*/\1/' || true)"
if [ -z "$VERSION" ]; then
  EFFECTIVE="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null || true)"
  VERSION="$(echo "$EFFECTIVE" | sed -E 's#.*/tag/v?##' | sed -E 's/[^0-9A-Za-z._-].*$//')"
fi
[ -n "$VERSION" ] || { err "Could not determine latest release version."; exit 1; }

ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-${VERSION}-linux-arm64\.tar\.gz$" | head -n1 || true)"
if [ -z "$ASSET_URL" ]; then
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-" | grep -i linux | grep -i "arm64" | grep -i 'tar\.gz' | head -n1 || true)"
fi
[ -n "$ASSET_URL" ] || { err "No Linux ARM64 tar.gz release asset found for $SLUG. See: https://github.com/$REPO/releases"; exit 1; }

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

FILE="$TMP/${SLUG}-arm64.tar.gz"
say "Downloading $PRODUCT_NAME ($VERSION, ARM64)..."
curl -fL --progress-bar "$ASSET_URL" -o "$FILE"

say "Installing to $INSTALL_DIR ..."
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
tar -xzf "$FILE" -C "$INSTALL_DIR" --strip-components=1 2>/dev/null || tar -xzf "$FILE" -C "$INSTALL_DIR"

EXEC=""
for c in "$INSTALL_DIR/$EXECUTABLE" "$INSTALL_DIR/$PRODUCT_NAME" "$INSTALL_DIR/"*.AppImage; do
  if [ -f "$c" ]; then EXEC="$c"; break; fi
done
[ -n "$EXEC" ] || EXEC="$(find "$INSTALL_DIR" -maxdepth 2 -type f \( -name "$EXECUTABLE" -o -name "$PRODUCT_NAME" \) | head -n1 || true)"
[ -n "$EXEC" ] || { err "Could not locate $PRODUCT_NAME executable after extract."; exit 1; }
chmod +x "$EXEC" || true

# Lightweight launcher wrapper (Raspberry Pi tuned)
WRAPPER="$BIN_DIR/$EXECUTABLE"
cat > "$WRAPPER" <<WRAP
#!/usr/bin/env bash
# $PRODUCT_NAME Raspberry Pi launcher (lighter defaults)
export FINCH_RPI_MODE="\${FINCH_RPI_MODE:-1}"
# Lower GPU pressure on Pi; users can override by setting FINCH_RPI_MODE=0
if [ "\$FINCH_RPI_MODE" = "1" ]; then
  exec "$EXEC" --disable-gpu-sandbox --disable-dev-shm-usage --no-sandbox --js-flags="--max-old-space-size=1536" "\$@"
else
  exec "$EXEC" "\$@"
fi
WRAP
chmod +x "$WRAPPER"

# Install CLI (opens files/folders in Finch IDEs)
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch-code" -o "$BIN_DIR/finch-code" 2>/dev/null || true
chmod +x "$BIN_DIR/finch-code" 2>/dev/null || true

# Desktop entry
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
mkdir -p "$DESKTOP_DIR" "$ICON_DIR"
ICON_PATH="$ICON_DIR/${SLUG}.png"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/brandkits/${SLUG}/icon-512.png" -o "$ICON_PATH" 2>/dev/null || \
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/assets/icon.png" -o "$ICON_PATH" 2>/dev/null || true
cat > "$DESKTOP_DIR/${SLUG}.desktop" <<DESK
[Desktop Entry]
Name=$PRODUCT_NAME (Raspberry Pi)
Comment=$PRODUCT_NAME by Finch Developer Software (Raspberry Pi lightweight mode)
Exec=$BIN_DIR/$EXECUTABLE %U
Terminal=false
Type=Application
Icon=${ICON_PATH}
Categories=Development;IDE;TextEditor;
StartupWMClass=$EXECUTABLE
DESK

say "$PRODUCT_NAME (Raspberry Pi lightweight) installed."
echo "Run: $EXECUTABLE"
echo "CLI: finch ide $SLUG ."
echo "Tip: set FINCH_RPI_MODE=0 to disable Pi-safe lightweight flags."
if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo "Add to PATH: export PATH=\"$BIN_DIR:\$PATH\""
fi
