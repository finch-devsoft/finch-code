# Finch — The IDE Family

**The central monorepo for Finch Developer Software’s IDEs, tooling, brand kits, and release pipeline.**

- **Central website (everything Finch):** https://finchcode.surge.sh
- **Releases & downloads:** https://github.com/finch-devsoft/finch-code/releases
- **APT repository (Debian / Ubuntu):** https://finch-devsoft.github.io/finch-apt (`finch-devsoft/finch-apt`)
- **Homebrew tap (macOS):** `brew tap finch-devsoft/finch` (`finch-devsoft/homebrew-finch`)
- **Coming January:** **Finch People** — keep track of your developers, who you hired, who you didn't, and a bunch more.

---

## Our Approach (The JetBrains Approach)

We take a JetBrains approach to coding: **dedicated, language-focused IDEs for specific ecosystems plus one all-language flagship IDE** — Finch Code IDE — ALL. We regularly update our IDEs and make new ones.

Across the family you get:
- **Familiar VS Code-like UX** — sidebar explorer, tabs, command palette, shortcuts, status bar.
- **Built-in terminal** — integrated terminal with interactive shell mode plus captured build/test tasks.
- **Cross-IDE shared folders** — open the same folder in two Finch IDEs and changes stay synced live (`fs.watch`). Files in languages your current IDE doesn’t edit open **view-only (read-only)** with a one-click **“Open in matching IDE”** action.
- **Finch AI — free for you and free for your users** — local **Ollama + `qwen2.5-coder:0.5b`** for auto syntax fix, chat, and coding, plus optional external API keys (OpenAI-compatible, Anthropic, Google Gemini, OpenRouter) encrypted with your OS keychain.
- **Docker support built in** — Docker panel, container lifecycle & exec tasks, a dedicated **Finch Docker Support IDE**, and `docker.sh` for any platform so you can use Docker with IDEs or run IDE workspaces in Docker.
- **Real GitHub OAuth** — GitHub Device Flow (plus browser and Personal Access Token login) with full GitHub API browsing: organizations, repositories, branches, nested trees, opening remote files, committing edits directly with `Ctrl/Cmd+S` via the Contents API, creating branches, and token-authenticated `git clone` (tokens never stored in remote URLs).
- **`finch` CLI** — `finch .`, `finch ide <slug> [path]`, `finch list`, `finch upgrade [slug]`, `finch docker ...`.
- **Dependabot auto-merge** — included GitHub workflow for automated dependency PR merging.
- **Per-IDE windows & shared services** — each IDE gets its own `userData` directory (independent windows and single-instance locks), while Ollama binaries/models (`~/.finch-ai`) and GitHub OAuth tokens + encrypted API keys (`~/.finch`, `0600` + `safeStorage`) are shared across all 12 IDEs.

---

## The 12 Products

| Slug | Product | Focus | APT package | Cask token | Min RAM | Executable |
|------|---------|-------|-------------|------------|---------|------------|
| `finch-code` | **Finch Code IDE** (`Finch Code.app` / `Finch Code.exe`) — flagship ALL | Every language | `finch-code` | `finch-code` | **1.5 GB** (big app, not ideal for everyone) | `finch-code` |
| `finch-script` | Finch Script | JavaScript & TypeScript | `finch-script` | `finch-script` | 1 GB | `finch-script` |
| `finch-pyde` | Finch Pyde | Python | `finch-pyde` | `finch-pyde` | 1 GB | `finch-pyde` |
| `finch-rustygo` | Finch Rustygo | Rust & Go | `finch-rustygo` | `finch-rustygo` | 1 GB | `finch-rustygo` |
| `finch-cmonster` | Finch CMonster | C, C++, C# | `finch-cmonster` | `finch-cmonster` | 1 GB | `finch-cmonster` |
| `finch-cup-of-java` | Finch Cup of Java | Java | `finch-cup-of-java` | `finch-cup-of-java` | 1 GB | `finch-cup-of-java` |
| `finch-database` | Finch Database | SQL, PostgreSQL, JSON, CSV | `finch-database` | `finch-database` | 1 GB | `finch-database` |
| `finch-webby` | Finch Webby | HTML & CSS | `finch-webby` | `finch-webby` | 1 GB | `finch-webby` |
| `finch-shell` | Finch Shell | Bash, Shell, PowerShell, Batch | `finch-shell` | `finch-shell` | 1 GB | `finch-shell` |
| `finch-docker` | Finch Docker Support IDE | Dockerfiles, Compose, containers | **`finch-docker-ide`** | `finch-docker` | 1 GB | `finch-docker-ide` |
| `finch-php` | Finch PHP IDE | PHP | `finch-php` | `finch-php` | 1 GB | `finch-php` |
| `finch-etcetera` | Finch Etcetera | Ruby, Kotlin, Swift, and more | `finch-etcetera` | `finch-etcetera` | 1 GB | `finch-etcetera` |

Product manifests live in `products/<slug>.json` (plus `products/catalog.json`). Each IDE is packaged from the same Electron codebase with its manifest copied to `resources/product.json` and its icon to `resources/product-icon.png` (`resolveProduct()` in `src/main.js`).

Brand kits for all 12 products are in `brandkits/<slug>/` (icons PNG/SVG, wordmark logos, brand cards, `brand.json`) and prebuilt as `brandkits/zips/<slug>-brandkit.zip` (also published on every GitHub Release).

---

## System Requirements

- **macOS:** **macOS 12.0 Monterey or newer** (explicit minimum, `minimumSystemVersion: 12.0.0` in builds). Apple Silicon (`arm64`) and Intel (`x64`). Formats: `.dmg`, `.zip`.
- **Windows:** **Windows 10 64-bit version 1809 (build 17763) or later, or Windows 11**, on `x64` or `arm64`. Formats: NSIS `.exe` installer, portable `.zip`.
- **Linux:** Debian, Ubuntu, Linux Mint, Pop!_OS, Arch Linux, and other non-Red Hat distributions on `x64` and `arm64` (glibc 2.28+ baseline). Formats: `.deb`, `.tar.gz`, `AppImage`.
  - **Red Hat-based distros are NOT supported:** RHEL, Fedora, CentOS, Rocky Linux, AlmaLinux (and other RHEL derivatives) are explicitly unsupported and blocked by `linux-dl/install.sh`. (`docker.sh` can still install Docker itself there to run containers, with a clear warning.)
- **Raspberry Pi 4 & Raspberry Pi 5:** lightweight **ARM64** builds recommended on **Ubuntu (64-bit) or Raspberry Pi OS (64-bit)**. Prefer focused ~1 GB IDEs over the big flagship on constrained boards. Use `rpi/install.sh` for Pi-friendly flags.
- **RAM:** Finch checks total system RAM in GB at startup and shows a warning banner when RAM is below **1.5 GB** (minimum for flagship Finch Code IDE — ALL).

---

## Install & Upgrade

### Linux — APT repository (recommended on Debian / Ubuntu)

One-time repository setup (writes `/etc/apt/sources.list.d/finch-code.list` with `deb [trusted=yes] https://finch-devsoft.github.io/finch-apt stable main`):

```bash
curl -fsSL https://finch-devsoft.github.io/finch-apt/setup.sh | sudo bash
```

Install any IDE:

```bash
sudo apt install finch-code
sudo apt install finch-pyde finch-script
sudo apt install finch-docker-ide   # note: Docker Support IDE package is finch-docker-ide
```

**Upgrade** (future releases publish straight to the APT pool):

```bash
sudo apt update && sudo apt upgrade
```

On Arch Linux and other non-APT distros, download `.tar.gz` or `AppImage` from Releases or run the direct installer below.

### Linux — direct per-product installer (x64 & ARM64)

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash -s -- finch-pyde
```

### macOS — Homebrew tap (macOS 12.0 Monterey+)

```bash
brew tap finch-devsoft/finch
brew install --cask finch-code        # or finch-pyde, finch-docker, etc. (cask tokens = slugs)
```

**Upgrade via Homebrew:**

```bash
brew update && brew upgrade           # or: brew upgrade --cask finch-code
```

Manual DMG/ZIP install or script:

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/mac-dl/install.sh | bash -s -- finch-code
# add --brew to install via Homebrew instead
```

### Windows (Windows 10 1809+ / Windows 11, x64 & ARM64)

PowerShell:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/install.ps1))) -Product finch-code
```

Or download `<slug>-1.1.0-win-<arch>.exe` (NSIS) or `.zip` from Releases. Upgrades: Help → Upgrade inside the app, `finch upgrade <slug>`, or `windows-dl/upgrade.ps1 -Product <slug>`.

### Raspberry Pi 4 / 5

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash -s -- finch-pyde
```

### Inside the app & CLI

- Menu: **Help → Upgrade** (uses APT/brew when installed from a package manager, otherwise fetches the latest release asset).
- CLI: `finch upgrade [slug]` or `curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/scripts/finch-upgrade.sh | bash -s -- <slug>`.

---

## Docker

`docker.sh` installs Docker Engine/Desktop, Compose, Buildx, and the `finch-docker` helper on Linux, macOS, and Windows (Git Bash/WSL); on Windows PowerShell use `windows-dl/docker.ps1`.

```bash
# Hosted directly on the central Finch site:
curl -fsSL https://finchcode.surge.sh/docker.sh | bash

# Or from the repo (non-interactive + verify):
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/docker.sh | bash -s -- --yes --verify
```

Use Docker with your IDEs through the built-in Docker panel, or run IDE project environments in containers with live shared folders (`scripts/finch-docker.sh` / `finch docker ...`).

---

## GitHub OAuth vs. old `gh auth login` launcher

Previously, the GitHub button launched `gh auth login` so local git could authenticate — it could not browse or edit repositories inside the IDE. Now `src/github.js` + the GitHub panel provide:
- **GitHub OAuth Device Flow** (public client ID `178c6fc778ccc68e1d6a`, scopes `repo read:org workflow`), browser/device verification helpers, and Personal Access Token login.
- Tokens encrypted with Electron `safeStorage` in `~/.finch` and shared across all Finch IDEs.
- Browse user/org repositories, branches, and recursive trees; open remote files in tabs.
- Commit remote file edits with `Ctrl/Cmd+S` (`PUT /repos/{owner}/{repo}/contents/{path}`), create branches, and clone with `-c http.https://github.com/.extraheader=AUTHORIZATION: bearer ...` so tokens never land in `.git/config`.

Note: local `git push` in the terminal on a clone still uses your local git credential setup (SSH keys, credential helper, or `gh auth login` if you use it).

---

## Finch AI (Ollama + API keys)

`src/ai-runtime.js` manages a shared Ollama runtime in `~/.finch-ai`:
- Reuses a running server on `127.0.0.1:11434` if present.
- Looks for `~/.finch-ai/ollama/bin`, bundled installers, or `ollama` on `PATH`.
- Otherwise downloads a pinned Ollama `v0.11.0` binary **without sudo** using partial archive fetches (Linux tar.gz 32 MB prefix fetch, macOS flat `ollama-darwin.tgz`, Windows EOCD ZIP central-directory range fetch of `ollama.exe` and required DLLs).
- Pulls `qwen2.5-coder:0.5b` into shared `~/.finch-ai/models` (or your running server’s store) and powers Auto Fix, chat, and code generation for free.
- External API keys (OpenAI-compatible, Anthropic, Gemini, OpenRouter) are stored encrypted via `safeStorage` in `~/.finch/api-keys.json` (`chmod 600`), never in `localStorage`.

---

## Building locally

Requires Node 22 and `npm install`.

```bash
# Dev run (default flagship, or pass --product=<slug> / FINCH_PRODUCT=<slug>)
npm start
FINCH_PRODUCT=finch-pyde npm start

# Syntax checks
npm run check

# Build one product (outputs dist/<slug>/ and copies artifacts to dist/)
node scripts/build-product.js finch-pyde --os linux --arch x64
node scripts/build-product.js finch-code --os mac --arch arm64
node scripts/build-product.js finch-docker --os win --arch x64

# All products
node scripts/build-product.js --all --os linux --arch x64
```

Artifact naming convention (all uploaded to GitHub Releases on tag `v*`):
- Linux: `<slug>-<version>-linux-{x64,arm64}.{deb,tar.gz,AppImage}`
- macOS: `<slug>-<version>-mac-{x64,arm64}.{dmg,zip}`
- Windows: `<slug>-<version>-win-{x64,arm64}.{exe,zip}`
- Brand kits & helpers: `<slug>-brandkit.zip`, `docker.sh`, `finch-docker.sh`, `sha256sums-*.txt`

On ARM64 Linux hosts where electron-builder 24’s bundled x86 `fpm` fails, `scripts/build-product.js` automatically falls back to `dpkg-deb` to build a valid `.deb`.

### Release CI (`.github/workflows/release.yml`)

Pushing a tag `v*` runs 6 build jobs:
- `linux` (`x64`, `arm64` on `ubuntu-latest`) — `deb`, `tar.gz`, `AppImage` + brandkit zips & docker scripts
- `macos` (`arm64`, `x64` on `macos-14`) — `dmg`, `zip` (unsigned, `CSC_IDENTITY_AUTO_DISCOVERY=false`)
- `windows` (`x64`, `arm64` on `windows-latest`) — NSIS `.exe`, `.zip`

A final `publish-packages` job updates:
- `finch-devsoft/finch-apt` — downloads release `.deb`s into `pool/main/`, runs `python3 rebuild-apt.py --repo-root . --keep-latest`, and force-pushes a single clean orphan `main` snapshot commit (avoids git bloat from binary `.deb` history). GitHub Pages serves the updated repo.
- `finch-devsoft/homebrew-finch` — downloads `.dmg` checksums and regenerates `Casks/*.rb` via `generate_casks.py`.

Both cross-repo pushes use the `FINCH_RELEASE_TOKEN` Actions secret (a PAT with `repo` scope on `finch-devsoft`).

---

## License

See `LICENSE.md`.
