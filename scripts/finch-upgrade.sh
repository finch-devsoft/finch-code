#!/usr/bin/env bash
set -euo pipefail

# Finch IDE family upgrader
# Usage:
#   finch-upgrade [slug]
#   curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/scripts/finch-upgrade.sh | bash -s -- finch-pyde

REPO="finch-devsoft/finch-code"
DEFAULT_SLUG="finch-code"
SLUG="${1:-${FINCH_PRODUCT:-${FINCH_IDE:-$DEFAULT_SLUG}}}"

say() { printf "\033[1;38;5;208m[finch-upgrade]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[finch-upgrade]\033[0m %s\n" "$*" >&2; }

product_row() {
  case "$1" in
    finch-code)        echo "finch-code|Finch Code|finch-code|finch-code" ;;
    finch-script)      echo "finch-script|Finch Script|finch-script|finch-script" ;;
    finch-pyde)        echo "finch-pyde|Finch Pyde|finch-pyde|finch-pyde" ;;
    finch-rustygo)     echo "finch-rustygo|Finch Rustygo|finch-rustygo|finch-rustygo" ;;
    finch-cmonster)    echo "finch-cmonster|Finch CMonster|finch-cmonster|finch-cmonster" ;;
    finch-cup-of-java) echo "finch-cup-of-java|Finch Cup of Java|finch-cup-of-java|finch-cup-of-java" ;;
    finch-database)    echo "finch-database|Finch Database|finch-database|finch-database" ;;
    finch-webby)       echo "finch-webby|Finch Webby|finch-webby|finch-webby" ;;
    finch-shell)       echo "finch-shell|Finch Shell|finch-shell|finch-shell" ;;
    finch-docker)      echo "finch-docker|Finch Docker Support IDE|finch-docker-ide|finch-docker-ide" ;;
    finch-php)         echo "finch-php|Finch PHP IDE|finch-php|finch-php" ;;
    finch-etcetera)    echo "finch-etcetera|Finch Etcetera|finch-etcetera|finch-etcetera" ;;
    *) return 1 ;;
  esac
}

ROW="$(product_row "$SLUG" || true)"
if [ -z "$ROW" ]; then
  err "Unknown product slug: $SLUG"; exit 1
fi
IFS='|' read -r SLUG PRODUCT_NAME EXECUTABLE APT_PACKAGE <<< "$ROW"

OS="$(uname -s 2>/dev/null || echo unknown)"

if [ "$OS" = "Darwin" ]; then
  # Prefer brew cask if installed
  if command -v brew >/dev/null 2>&1; then
    if brew list --cask "$SLUG" >/dev/null 2>&1; then
      say "Upgrading $PRODUCT_NAME via Homebrew cask..."
      brew upgrade --cask "$SLUG"
      exit 0
    fi
  fi
  say "Upgrading $PRODUCT_NAME via macOS installer..."
  curl -fsSL "https://raw.githubusercontent.com/$REPO/main/mac-dl/install.sh" | bash -s -- "$SLUG"
  exit 0
fi

if [ "$OS" = "Linux" ]; then
  # Block Red Hat-based distros
  if [ -f /etc/os-release ]; then
    . /etc/os-release
    ID_LIKE_LOWER="$(echo "${ID_LIKE:-} ${ID:-}" | tr '[:upper:]' '[:lower:]')"
    if echo "$ID_LIKE_LOWER" | grep -Eq '(rhel|fedora|centos|rocky|almalinux|redhat)'; then
      err "Red Hat-based distros are not supported."; exit 1
    fi
  fi

  # Apt-based systems: prefer apt upgrade when package/repo is present
  if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
    if dpkg -s "$APT_PACKAGE" >/dev/null 2>&1; then
      say "Upgrading $APT_PACKAGE via apt..."
      sudo apt-get update
      sudo apt-get install -y --only-upgrade "$APT_PACKAGE" || sudo apt-get install -y "$APT_PACKAGE"
      echo "Tip: future upgrades can also be done with: sudo apt upgrade"
      exit 0
    fi

    # If Finch apt repo is configured, try installing/upgrading via apt
    if [ -f /etc/apt/sources.list.d/finch-code.list ] && grep -q "finch-devsoft.github.io/finch-apt" /etc/apt/sources.list.d/finch-code.list 2>/dev/null; then
      say "Finch APT repo detected. Upgrading $APT_PACKAGE via apt..."
      sudo apt-get update
      sudo apt-get install -y "$APT_PACKAGE"
      echo "Tip: future upgrades can also be done with: sudo apt upgrade"
      exit 0
    fi

    # No apt package yet: fall back to installer (which will also configure apt repo for .deb installs)
    say "No apt-installed $APT_PACKAGE found; using Linux installer..."
    curl -fsSL "https://raw.githubusercontent.com/$REPO/main/linux-dl/install.sh" | bash -s -- "$SLUG"
    echo "Tip: after .deb install, you can upgrade with: sudo apt update && sudo apt upgrade"
    exit 0
  fi

  # Fallback portable installer
  say "Upgrading $PRODUCT_NAME via Linux installer..."
  curl -fsSL "https://raw.githubusercontent.com/$REPO/main/linux-dl/install.sh" | bash -s -- "$SLUG"
  exit 0
fi

err "Unsupported OS: $OS"
exit 1
