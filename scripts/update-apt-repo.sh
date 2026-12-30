#!/usr/bin/env bash
set -euo pipefail

# Update a Finch APT repo (GitHub Pages) with .deb artifacts.
#
# Usage:
#   scripts/update-apt-repo.sh <repo-checkout-dir> <dir-with-debs>
#
# Example:
#   scripts/update-apt-repo.sh /tmp/opencode/finch-apt dist/
#
# Produces/updates:
#   pool/main/*.deb
#   dists/stable/main/binary-amd64/Packages(.gz)
#   dists/stable/main/binary-arm64/Packages(.gz)
#   dists/stable/Release
#   setup.sh (APT source setup helper)

REPO_DIR="${1:-}"
DEB_DIR="${2:-}"

if [ -z "$REPO_DIR" ] || [ -z "$DEB_DIR" ]; then
  echo "Usage: $0 <repo-checkout-dir> <dir-with-debs>" >&2
  exit 1
fi
if [ ! -d "$REPO_DIR" ]; then
  echo "Repo dir not found: $REPO_DIR" >&2
  exit 1
fi
if [ ! -d "$DEB_DIR" ]; then
  echo "Deb dir not found: $DEB_DIR" >&2
  exit 1
fi

command -v dpkg-scanpackages >/dev/null 2>&1 || { echo "dpkg-scanpackages not found (install dpkg-dev)" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 not found" >&2; exit 1; }
command -v gzip >/dev/null 2>&1 || { echo "gzip not found" >&2; exit 1; }

mkdir -p "$REPO_DIR/pool/main"
mkdir -p "$REPO_DIR/dists/stable/main/binary-amd64"
mkdir -p "$REPO_DIR/dists/stable/main/binary-arm64"

shopt -s nullglob
DEBS=("$DEB_DIR"/*.deb)
if [ ${#DEBS[@]} -eq 0 ]; then
  echo "No .deb files found in $DEB_DIR" >&2
  exit 1
fi

echo "[apt-repo] Copying ${#DEBS[@]} deb(s) into pool/main ..."
for deb in "${DEBS[@]}"; do
  cp -f "$deb" "$REPO_DIR/pool/main/$(basename "$deb")"
done

cd "$REPO_DIR"

scan_arch() {
  local arch="$1"
  local out="dists/stable/main/binary-${arch}/Packages"
  echo "[apt-repo] Scanning packages for $arch ..."
  # Scan all and filter by Architecture for portability.
  dpkg-scanpackages pool/main /dev/null > "$out.tmp" 2>/dev/null || true
  python3 - "$arch" "$out.tmp" "$out" <<'PY'
import sys
arch, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(src, encoding='utf-8', errors='ignore').read()
blocks = [b.strip() for b in text.split('\n\n') if b.strip()]
keep = []
for b in blocks:
    fields = {}
    for line in b.splitlines():
        if ':' in line:
            k,v = line.split(':',1)
            fields[k.strip()] = v.strip()
    a = fields.get('Architecture','')
    if a == arch or a == 'all':
        keep.append(b)
open(dst,'w',encoding='utf-8').write(('\n\n'.join(keep) + ('\n' if keep else '')))
PY
  rm -f "$out.tmp"
  gzip -9fk "$out"
}

scan_arch amd64
scan_arch arm64

echo "[apt-repo] Generating Release file ..."
python3 - <<'PY'
import hashlib, os, time
root='dists/stable'
components='main'
arches='amd64 arm64'
def hashes(path):
    b=open(path,'rb').read()
    return len(b), hashlib.md5(b).hexdigest(), hashlib.sha256(b).hexdigest()
files=[]
for arch in arches.split():
    for name in ('Packages','Packages.gz'):
        p=f'{root}/main/binary-{arch}/{name}'
        if os.path.exists(p):
            size,md5,sha=hashes(p)
            files.append((size,md5,sha,f'main/binary-{arch}/{name}'))
release=f"""Origin: Finch Developer Software
Label: Finch
Suite: stable
Codename: stable
Components: {components}
Architectures: {arches}
Date: {time.strftime('%a, %d %b %Y %H:%M:%S UTC', time.gmtime())}
Description: Finch IDE family APT repository
"""
release += 'MD5Sum:\n'
for size,md5,sha,rel in files:
    release += f' {md5} {size:>16} {rel}\n'
release += 'SHA256:\n'
for size,md5,sha,rel in files:
    release += f' {sha} {size:>16} {rel}\n'
open(f'{root}/Release','w').write(release)
print('Wrote', f'{root}/Release')
PY

echo "[apt-repo] Writing setup.sh ..."
cat > setup.sh <<'SETUP'
#!/usr/bin/env bash
set -euo pipefail
# Finch APT repo setup
# Usage: curl -fsSL https://finch-devsoft.github.io/finch-apt/setup.sh | bash

LIST=/etc/apt/sources.list.d/finch-code.list
LINE='deb [trusted=yes] https://finch-devsoft.github.io/finch-apt stable main'

say() { printf "\033[1;38;5;208m[finch-apt]\033[0m %s\n" "$*"; }

SUDO=""
if [ "$(id -u 2>/dev/null || echo 1)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then SUDO="sudo"; fi
fi

if [ -f "$LIST" ] && grep -qF 'finch-devsoft.github.io/finch-apt' "$LIST" 2>/dev/null; then
  say "Finch APT repo already configured in $LIST"
else
  say "Configuring Finch APT repo..."
  echo "$LINE" | $SUDO tee "$LIST" >/dev/null
fi

say "Updating apt package index..."
$SUDO apt-get update

say "Finch APT repo is ready."
echo
say "Install an IDE with:"
echo "  sudo apt install finch-code"
echo "  sudo apt install finch-pyde"
echo "  sudo apt install finch-script"
echo "  sudo apt install finch-rustygo"
echo "  sudo apt install finch-cmonster"
echo "  sudo apt install finch-cup-of-java"
echo "  sudo apt install finch-database"
echo "  sudo apt install finch-webby"
echo "  sudo apt install finch-shell"
echo "  sudo apt install finch-docker-ide"
echo "  sudo apt install finch-php"
echo "  sudo apt install finch-etcetera"
echo
say "Upgrade all installed Finch IDEs later with:"
echo "  sudo apt update && sudo apt upgrade"
SETUP
chmod +x setup.sh

echo "[apt-repo] Done."
echo "  pool/main: $(ls -1 pool/main/*.deb 2>/dev/null | wc -l) deb(s)"
echo "  amd64 packages: $(grep -c '^Package:' dists/stable/main/binary-amd64/Packages 2>/dev/null || echo 0)"
echo "  arm64 packages: $(grep -c '^Package:' dists/stable/main/binary-arm64/Packages 2>/dev/null || echo 0)"
