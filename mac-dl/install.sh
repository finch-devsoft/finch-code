#!/usr/bin/env bash
set -euo pipefail

# Finch IDE family macOS installer
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/mac-dl/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/mac-dl/install.sh | bash -s -- finch-pyde
#   curl -fsSL .../mac-dl/install.sh | bash -s -- finch-pyde --brew
# Supports: macOS (Apple Silicon arm64 and Intel x64), macOS 12+

REPO="finch-devsoft/finch-code"
DEFAULT_SLUG="finch-code"
SLUG="${FINCH_PRODUCT:-$DEFAULT_SLUG}"
USE_BREW=0
for arg in "$@"; do
  case "$arg" in
    --brew) USE_BREW=1 ;;
    --help|-h)
      echo "Usage: install.sh [slug] [--brew]"; exit 0 ;;
    -*) echo "Unknown option: $arg" >&2; exit 1 ;;
    *) SLUG="$arg" ;;
  esac
done

INSTALL_DIR="/Applications"
BIN_DIR="${FINCH_BIN_DIR:-$HOME/.local/bin}"

say() { printf "\033[1;38;5;208m[finch]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch]\033[0m %s\n" "$*" >&2; }
need() { command -v "$1" >/dev/null 2>&1 || { err "Missing required command: $1"; exit 1; }; }

product_row() {
  case "$1" in
    finch-code)        echo "finch-code|Finch Code|finch-code|1.5" ;;
    finch-script)      echo "finch-script|Finch Script|finch-script|1.0" ;;
    finch-pyde)        echo "finch-pyde|Finch Pyde|finch-pyde|1.0" ;;
    finch-rustygo)     echo "finch-rustygo|Finch Rustygo|finch-rustygo|1.0" ;;
    finch-cmonster)    echo "finch-cmonster|Finch CMonster|finch-cmonster|1.0" ;;
    finch-cup-of-java) echo "finch-cup-of-java|Finch Cup of Java|finch-cup-of-java|1.0" ;;
    finch-database)    echo "finch-database|Finch Database|finch-database|1.0" ;;
    finch-webby)       echo "finch-webby|Finch Webby|finch-webby|1.0" ;;
    finch-shell)       echo "finch-shell|Finch Shell|finch-shell|1.0" ;;
    finch-docker)      echo "finch-docker|Finch Docker Support IDE|finch-docker-ide|1.0" ;;
    finch-php)         echo "finch-php|Finch PHP IDE|finch-php|1.0" ;;
    finch-etcetera)    echo "finch-etcetera|Finch Etcetera|finch-etcetera|1.0" ;;
    *) return 1 ;;
  esac
}

ROW="$(product_row "$SLUG" || true)"
if [ -z "$ROW" ]; then
  err "Unknown product slug: $SLUG"; exit 1
fi
IFS='|' read -r SLUG PRODUCT_NAME EXECUTABLE MIN_RAM_GB <<< "$ROW"

need curl
need uname

OS="$(uname -s)"
ARCH="$(uname -m)"
if [ "$OS" != "Darwin" ]; then
  err "This installer is for macOS only (detected: $OS)."
  err "For Linux: curl -fsSL https://raw.githubusercontent.com/$REPO/main/linux-dl/install.sh | bash -s -- $SLUG"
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

# Brew option
if [ "$USE_BREW" = "1" ] || { [ "${FINCH_USE_BREW:-0}" = "1" ] && command -v brew >/dev/null 2>&1; }; then
  if command -v brew >/dev/null 2>&1; then
    say "Installing $PRODUCT_NAME via Homebrew cask..."
    brew tap finch-devsoft/finch https://github.com/finch-devsoft/homebrew-finch >/dev/null 2>&1 || true
    brew install --cask "finch-devsoft/finch/$SLUG"
    say "$PRODUCT_NAME installed via Homebrew."
    exit 0
  else
    err "Homebrew not found. Install Homebrew or rerun without --brew."
    exit 1
  fi
fi

say "Detecting latest $PRODUCT_NAME release for macOS ($ARCH_LABEL)..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"
[ -n "$RELEASE_JSON" ] || { err "Could not reach GitHub releases API. Download manually: https://github.com/$REPO/releases"; exit 1; }

VERSION="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"tag_name"\s*:\s*"v?[^"]+"' | head -n1 | sed -E 's/.*"v?([^"]+)".*/\1/' || true)"
if [ -z "$VERSION" ]; then
  EFFECTIVE="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null || true)"
  VERSION="$(echo "$EFFECTIVE" | sed -E 's#.*/tag/v?##' | sed -E 's/[^0-9A-Za-z._-].*$//')"
fi
[ -n "$VERSION" ] || { err "Could not determine latest release version."; exit 1; }
say "Latest release: $VERSION"

# prefer dmg, then zip
ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-${VERSION}-mac-${ARCH_LABEL}\.dmg$" | head -n1 || true)"
if [ -z "$ASSET_URL" ]; then
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-" | grep -i mac | grep -i "$ARCH_LABEL" | grep -i '\.dmg' | head -n1 || true)"
fi
if [ -z "$ASSET_URL" ]; then
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-${VERSION}-mac-${ARCH_LABEL}\.zip$" | head -n1 || true)"
fi
if [ -z "$ASSET_URL" ]; then
  ASSET_URL="$(printf '%s\n' "$RELEASE_JSON" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' | grep "/${SLUG}-" | grep -i mac | grep -i "$ARCH_LABEL" | grep -i '\.zip' | head -n1 || true)"
fi
[ -n "$ASSET_URL" ] || { err "No macOS $ARCH_LABEL asset found for $SLUG. See: https://github.com/$REPO/releases"; exit 1; }

TMP="$(mktemp -d)"
cleanup() { hdiutil detach "$TMP/mnt" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

FILE="$TMP/${SLUG}-asset"
say "Downloading $PRODUCT_NAME for macOS ($ARCH_LABEL)..."
curl -fL --progress-bar "$ASSET_URL" -o "$FILE"

APP_DEST="$INSTALL_DIR/$PRODUCT_NAME.app"
if echo "$ASSET_URL" | grep -qi '\.dmg'; then
  say "Mounting DMG..."
  mkdir -p "$TMP/mnt"
  hdiutil attach "$FILE" -nobrowse -quiet -mountpoint "$TMP/mnt"
  APP_SRC="$(find "$TMP/mnt" -maxdepth 2 -name '*.app' | head -n1)"
  [ -n "$APP_SRC" ] || { err "Could not find .app in DMG."; exit 1; }
  say "Installing to $APP_DEST ..."
  rm -rf "$APP_DEST"
  cp -R "$APP_SRC" "$APP_DEST"
  hdiutil detach "$TMP/mnt" -quiet || true
else
  say "Extracting zip..."
  mkdir -p "$TMP/extracted"
  unzip -q "$FILE" -d "$TMP/extracted"
  APP_SRC="$(find "$TMP/extracted" -maxdepth 3 -name '*.app' | head -n1)"
  [ -n "$APP_SRC" ] || { err "Could not find .app in zip."; exit 1; }
  rm -rf "$APP_DEST"
  cp -R "$APP_SRC" "$APP_DEST"
fi

# Clear quarantine (best effort, may need user approval on managed machines)
xattr -dr com.apple.quarantine "$APP_DEST" 2>/dev/null || true

# install CLI + upgrader
mkdir -p "$BIN_DIR"
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch" -o "$BIN_DIR/finch" 2>/dev/null || true
chmod +x "$BIN_DIR/finch" 2>/dev/null || true
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/bin/finch-code" -o "$BIN_DIR/finch-code" 2>/dev/null || true
chmod +x "$BIN_DIR/finch-code" 2>/dev/null || true
curl -fsSL "https://raw.githubusercontent.com/$REPO/main/scripts/finch-upgrade.sh" -o "$BIN_DIR/finch-upgrade" 2>/dev/null || true
chmod +x "$BIN_DIR/finch-upgrade" 2>/dev/null || true

say "$PRODUCT_NAME installed to $APP_DEST"
say "CLI installed to $BIN_DIR/finch (if download succeeded)"
if ! echo ":$PATH:" | grep -q ":$BIN_DIR:"; then
  echo "Add to PATH: export PATH=\"$BIN_DIR:\$PATH\""
fi
say "Upgrade later with: finch upgrade $SLUG"
say "Done. Launch $PRODUCT_NAME from Applications or run: finch ide $SLUG ."
