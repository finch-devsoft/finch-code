#!/usr/bin/env bash
set -euo pipefail

# Finch IDE family Linux installer
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash -s -- finch-pyde
#   FINCH_PRODUCT=finch-pyde bash install.sh
#
# Supported: Ubuntu, Debian, and most Linux distros (x64 / ARM64)
# NOT supported: Red Hat-based distros (RHEL, Fedora, CentOS, Rocky, AlmaLinux).

REPO="finch-devsoft/finch-code"
DEFAULT_SLUG="finch-code"
SLUG="${1:-${FINCH_PRODUCT:-$DEFAULT_SLUG}}"
INSTALL_ROOT="${FINCH_INSTALL_ROOT:-$HOME/.local/share}"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"
APT_LIST="/etc/apt/sources.list.d/finch-code.list"
APT_REPO_LINE="deb [trusted=yes] https://finch-devsoft.github.io/finch-apt stable main"

say() { printf "\033[1;38;5;208m[finch]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch]\033[0m %s\n" "$*" >&2; }
need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

# Embedded product lookup table (works for curl | bash standalone usage)
# slug|productName|executableName|aptPackage|minRamGb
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
  err "Unknown product slug: $SLUG"
  err "Known slugs: finch-code finch-script finch-pyde finch-rustygo finch-cmonster finch-cup-of-java finch-database finch-webby finch-shell finch-docker finch-php finch-etcetera"
  exit 1
fi
IFS='|' read -r SLUG PRODUCT_NAME EXECUTABLE APT_PACKAGE MIN_RAM_GB <<< "$ROW"
INSTALL_DIR="${FINCH_INSTALL_DIR:-$INSTALL_ROOT/$SLUG}"

need curl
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
    err "Red Hat-based distros (RHEL, Fedora, CentOS, Rocky, AlmaLinux) are not supported by Finch IDEs."
    err "Supported Linux options: Ubuntu, Debian, and most non-Red-Hat distros."
    err "You can still try a manual tar.gz/AppImage download from: https://github.com/$REPO/releases (not supported)."
    exit 1
  fi
fi

# RAM check (best effort)
if [ -r /proc/meminfo ]; then
  MEM_KB="$(awk '/MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  MEM_GB_AWK="$(awk "BEGIN {printf \"%.2f\", ${MEM_KB:-0}/1048576}")"
  NEED_GB="$MIN_RAM_GB"
  if awk "BEGIN {exit !(${MEM_GB_AWK} < ${NEED_GB})}"; then
    if awk "BEGIN {exit !(${MEM_GB_AWK} < 1.0)}"; then
      err "Low RAM detected: ${MEM_GB_AWK} GB. ${PRODUCT_NAME} may not run reliably below 1.0 GB RAM."
      err "Consider a lighter Finch IDE (finch-pyde/finch-shell/finch-webby) and close other apps."
    else
      err "Warning: ${PRODUCT_NAME} recommends >= ${NEED_GB} GB RAM (detected ${MEM_GB_AWK} GB)."
    fi
  fi
fi

case "$ARCH" in
  x86_64|amd64) ARCH_LABEL="x64"; DPKG_ARCH="amd64" ;;
  aarch64|arm64) ARCH_LABEL="arm64"; DPKG_ARCH="arm64" ;;
  *)
    err "Unsupported architecture: $ARCH (supported: x86_64, arm64)"
    exit 1
    ;;
esac

say "Installing $PRODUCT_NAME ($SLUG) for Linux $ARCH_LABEL..."

API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"
if [ -z "$RELEASE_JSON" ]; then
  err "Could not reach GitHub releases API."
  err "You can download manually from: https://github.com/$REPO/releases"
  exit 1
fi

# Determine version (tag_name without leading v)
VERSION="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"tag_name"\s*:\s*"v?[^"]+"' | head -n1 | sed -E 's/.*"v?([^"]+)".*/\1/' || true)"
if [ -z "$VERSION" ]; then
  # Fallback: resolve latest redirect
  EFFECTIVE="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null || true)"
  VERSION="$(echo "$EFFECTIVE" | sed -E 's#.*/tag/v?##' | sed -E 's/[^0-9A-Za-z._-].*$//')"
fi
if [ -z "$VERSION" ]; then
  err "Could not determine latest release version."; exit 1
fi
say "Latest release: $VERSION"

# Prefer .deb on apt-based systems
ASSET_DEB=""
ASSET_TAR=""
if command -v dpkg >/dev/null 2>&1; then
  DPKG_ARCH_DETECTED="$(dpkg --print-architecture 2>/dev/null || echo "$DPKG_ARCH")"
  ASSET_DEB="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-${VERSION}-linux-${ARCH_LABEL}\.deb$" | head -n1 || true)"
  # fallback: by arch name
  if [ -z "$ASSET_DEB" ]; then
    ASSET_DEB="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-" | grep -i "linux" | grep -i "${DPKG_ARCH_DETECTED}\|${ARCH_LABEL}" | grep '\.deb$' | head -n1 || true)"
  fi
fi
ASSET_TAR="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-${VERSION}-linux-${ARCH_LABEL}\.tar\.gz$" | head -n1 || true)"
if [ -z "$ASSET_TAR" ]; then
  ASSET_TAR="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"\s*:\s*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-" | grep -i "linux" | grep -i "$ARCH_LABEL" | grep 'tar\.gz$' | head -n1 || true)"
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

if [ -n "$ASSET_DEB" ] && command -v apt-get >/dev/null 2>&1; then
  say "Downloading $PRODUCT_NAME .deb package ($ARCH_LABEL)..."
  FILE="$TMP/${SLUG}.deb"
  curl -fL --progress-bar "$ASSET_DEB" -o "$FILE"
  say "Installing .deb via apt (you may be prompted for sudo password)..."
  sudo apt-get install -y "$FILE"
  # also configure apt repo for future upgrades (idempotent)
  if [ "${FINCH_SETUP_APT_REPO:-1}" = "1" ]; then
    if [ ! -f "$APT_LIST" ] || ! grep -qF "finch-devsoft.github.io/finch-apt" "$APT_LIST" 2>/dev/null; then
      say "Configuring Finch APT repo for future upgrades..."
      echo "$APT_REPO_LINE" | sudo tee "$APT_LIST" >/dev/null
      sudo apt-get update || true
    fi
  fi
  EXEC="$(command -v "$EXECUTABLE" || true)"
  if [ -z "$EXEC" ] && [ -x "/opt/$PRODUCT_NAME/$EXECUTABLE" ]; then EXEC="/opt/$PRODUCT_NAME/$EXECUTABLE"; fi
  mkdir -p "$BIN_DIR"
  if [ -n "$EXEC" ]; then ln -sf "$EXEC" "$BIN_DIR/$EXECUTABLE" 2>/dev/null || true; fi
else
  if [ -z "$ASSET_TAR" ]; then
    err "No Linux $ARCH_LABEL release asset found for $SLUG ($VERSION)."
    err "Check available downloads at: https://github.com/$REPO/releases"
    exit 1
  fi
  say "Downloading $PRODUCT_NAME ($ARCH_LABEL) tarball..."
  FILE="$TMP/${SLUG}.tar.gz"
  curl -fL --progress-bar "$ASSET_TAR" -o "$FILE"

  say "Installing to $INSTALL_DIR ..."
  rm -rf "$INSTALL_DIR"
  mkdir -p "$INSTALL_DIR" "$BIN_DIR"
  tar -xzf "$FILE" -C "$INSTALL_DIR" --strip-components=1 2>/dev/null || tar -xzf "$FILE" -C "$INSTALL_DIR"

  # find executable
  EXEC=""
  for c in "$INSTALL_DIR/$EXECUTABLE" "$INSTALL_DIR/$PRODUCT_NAME" "$INSTALL_DIR/"*.AppImage; do
    if [ -f "$c" ]; then EXEC="$c"; break; fi
  done
  if [ -z "$EXEC" ]; then
    EXEC="$(find "$INSTALL_DIR" -maxdepth 2 -type f \( -name "$EXECUTABLE" -o -name "$PRODUCT_NAME" \) | head -n1 || true)"
  fi
  if [ -z "$EXEC" ]; then
    err "Install extracted, but could not locate the $PRODUCT_NAME executable in $INSTALL_DIR"
    err "Please check the release archive contents: $ASSET_TAR"
    exit 1
  fi
  chmod +x "$EXEC" || true
  ln -sf "$EXEC" "$BIN_DIR/$EXECUTABLE"
fi

# Install Finch CLI (general multi-IDE launcher)
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true
# Back-compat finch-code command (wrapper)
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch-code" -o "$BIN_DIR/finch-code" 2>/dev/null || true
chmod +x "$BIN_DIR/finch-code" 2>/dev/null || true
# Install upgrader helper
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/scripts/finch-upgrade.sh" -o "$BIN_DIR/finch-upgrade" 2>/dev/null || true
chmod +x "$BIN_DIR/finch-upgrade" 2>/dev/null || true

# Desktop entry
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
mkdir -p "$DESKTOP_DIR" "$ICON_DIR"
ICON_PATH="$ICON_DIR/${SLUG}.png"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/brandkits/${SLUG}/icon-512.png" -o "$ICON_PATH" 2>/dev/null || \
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/assets/icon.png" -o "$ICON_PATH" 2>/dev/null || true

cat > "$DESKTOP_DIR/${SLUG}.desktop" <<DESK
[Desktop Entry]
Name=$PRODUCT_NAME
Comment=$PRODUCT_NAME by Finch Developer Software
Exec=$BIN_DIR/$EXECUTABLE %U
Terminal=false
Type=Application
Icon=${ICON_PATH}
Categories=Development;IDE;TextEditor;
StartupWMClass=$EXECUTABLE
DESK

say "$PRODUCT_NAME installed."
echo
say "Run it with: $EXECUTABLE"
say "CLI: finch ide $SLUG .   (open a folder/file from terminal)"
say "Upgrade later: finch upgrade $SLUG   (or rerun this installer)"

if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo
  err "Note: $BIN_DIR is not on your PATH."
  echo "  Add this to your shell profile:"
  echo "    export PATH=\"$BIN_DIR:\$PATH\""
fi
echo
say "Docs & releases: https://github.com/$REPO"
say "Note: Red Hat-based distros (RHEL/Fedora/CentOS/Rocky/Alma) are not supported."
