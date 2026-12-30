# Finch Code

**A fast, AI-native integrated development environment built for modern software engineering — completely free forever.**

Developed by **Finch Developer Software**, Finch Code combines AI-assisted workflows with broad multi-language support and native performance across desktop platforms.

- **Website:** https://finchcode.surge.sh
- **Releases:** https://github.com/finch-devsoft/finch-code/releases

---

## Key Features

* **VS Code-style workflow (Finch flavor):** Activity bar, explorer, tabbed editor, status bar, settings, and built-in terminal inside the IDE.
* **Built-in Finch Lite AI (free):** Included out of the box for chat, code explanations, bug hints, and simple auto syntax/format fixes — no API key required.
* **Bring your own model (optional):** Connect Ollama (local), OpenAI-compatible APIs, or Anthropic when you want a stronger model.
* **Multi-language editing:** JavaScript, TypeScript, Python, Go, Rust, Java, C/C++, C#, PHP, Ruby, Swift, Kotlin, SQL, HTML/CSS, JSON/YAML/TOML, shell scripts, Dockerfile, and more.
* **Built-In Developer Tools:** File explorer, save/open workflow, integrated terminal, Git panel actions, and command/menu shortcuts.
* **GitHub-ready workflow:** Use built-in terminal + Git panel with your local `git` / GitHub CLI (`gh auth login`) to clone, pull, commit, and push repos.
* **Finch CLI:** Open files/folders in Finch Code from your terminal with `finch`.
* **Raspberry Pi Mode:** Lightweight ARM64 installer/launcher recommended for Ubuntu and Raspberry Pi OS on Raspberry Pi 4/5.
* **Free Forever:** 100% free for personal, educational, and commercial use.

---

## System Requirements (All Platforms)

### macOS
- **Minimum macOS version:** **macOS 12 Monterey (12.0) or newer** (your Mac must be at or above macOS 12.0).
- **Recommended:** macOS 13 Ventura or newer.
- **Supported architectures:** Apple Silicon (`arm64`, M1/M2/M3/M4+) and Intel (`x64`).
- **RAM:** 4 GB minimum (8 GB+ recommended).
- **Disk:** 500 MB free space for app + additional space for projects/caches.
- **Other:** Internet connection for installer/downloads and optional AI provider APIs.

### Windows
- **Supported OS:** Windows 10 (64-bit), version 1809 (build 17763) or newer; Windows 11.
- **Not supported:** Windows 7/8/8.1, Windows 10 older than 1809, 32-bit Windows.
- **Supported architectures:** `x64` (64-bit) and `arm64` (Windows on ARM).
- **RAM:** 4 GB minimum (8 GB+ recommended).
- **Disk:** 500 MB free space for app + additional space for projects/caches.
- **Other:** PowerShell 5.1+ for the install script, WebView2/runtime components as required by Electron on Windows, internet connection.

### Linux (Desktop)
- **Supported architectures:** `x86_64` (`x64`) and `aarch64` (`arm64`).
- **Supported distros (officially supported):** Ubuntu, Debian, Linux Mint, Pop!_OS, Zorin OS, elementary OS, and other Ubuntu/Debian-based distros.
- **May work (not officially supported, best-effort):** Arch/Manjaro, openSUSE, and other non-Red-Hat distros that meet library requirements.
- **Not supported:** **Red Hat-based distros are NOT supported** (RHEL, Fedora, CentOS, Rocky Linux, AlmaLinux, Oracle Linux, Amazon Linux, etc.).
- **Minimum OS/library baseline:** glibc **2.28+** and a modern 64-bit Linux userspace. Practical minimums: Ubuntu 20.04+, Debian 10+, or equivalent.
- **Desktop requirements:** X11 or Wayland session, GTK-compatible desktop environment recommended.
- **RAM:** 4 GB minimum (8 GB+ recommended).
- **Disk:** 500 MB free space for app + additional space for projects/caches.
- **Other:** `curl` and `tar` for the installer; internet connection.

### Raspberry Pi (Lightweight mode)
- **Supported hardware:** Raspberry Pi 4 and Raspberry Pi 5.
- **Supported OS (recommended):** Ubuntu 64-bit (ARM64) 22.04+ or Raspberry Pi OS 64-bit (Debian 11/Bookworm-based or newer).
- **Required architecture:** `aarch64` / ARM64 (64-bit OS only). **32-bit Raspberry Pi OS is not supported.**
- **Not supported:** Red Hat-based distros on Pi.
- **Minimum baseline:** glibc 2.28+, 4 GB RAM strongly recommended (8 GB preferred on Pi 5), 1 GB+ free disk.
- **Graphics:** Works best with desktop session; Pi lightweight launcher uses safer Electron flags by default.

> **Important Linux support note:** Red Hat-based distributions (RHEL, Fedora, CentOS, Rocky Linux, AlmaLinux) are **not supported** by Finch Code.

---

## Installation

### Linux (Ubuntu/Debian/most distros)

Install the latest Linux release (auto-detects x64 / ARM64):

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash
```

Manual downloads: [Releases](https://github.com/finch-devsoft/finch-code/releases/latest) (`.AppImage`, `.tar.gz`, `.deb`)

**Supported:** Ubuntu 20.04+, Debian 10+, and Ubuntu/Debian-based distros (x64/ARM64, glibc 2.28+).  
**Not supported:** Red Hat-based distros (RHEL, Fedora, CentOS, Rocky, AlmaLinux, Oracle Linux, Amazon Linux).

### Raspberry Pi 4 / 5 (Ubuntu or Raspberry Pi OS, 64-bit) — Lightweight

Recommended lightweight installer for Raspberry Pi 5 and Raspberry Pi 4:

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
```

**Requirements:** Pi 4/5, 64-bit OS only (`aarch64`), Ubuntu 22.04+ or Raspberry Pi OS/Debian 11+ (64-bit), glibc 2.28+. 32-bit OS not supported. Red Hat-based distros not supported.

### macOS (Apple Silicon & Intel)

**Your macOS version must be macOS 12 Monterey (12.0) or newer.** macOS 13+ recommended.

Install via script:

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/mac-dl/install.sh | bash
```

Or download the latest macOS `.dmg` / `.zip` from [Releases](https://github.com/finch-devsoft/finch-code/releases/latest) and drag **Finch Code** to **Applications**.

### Windows (x64 & ARM64)

**Requires Windows 10 (64-bit, version 1809/build 17763) or newer, or Windows 11.** 32-bit Windows is not supported.

Install via PowerShell:

```powershell
irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/install.ps1 | iex
```

Or download the latest Windows installer (`.exe`) / `.zip` from [Releases](https://github.com/finch-devsoft/finch-code/releases/latest).

---

## Built-in Terminal + AI (inside Finch Code)

Finch Code includes a built-in terminal panel (toggle with `Ctrl+\`` / `Cmd+\``) so you can run commands without leaving the IDE.

It also includes **Finch Lite AI (built-in, free)**:
- chat/help in the AI panel
- code explanations and quick bug hints
- **Auto Fix** button for simple syntax/format cleanup in the active file

Optional: switch to Ollama / OpenAI-compatible / Anthropic in Settings for more powerful models.

## Finch Code CLI

Finch Code includes a CLI (`finch`) so you can open projects from the terminal.

```bash
finch .                  # open current folder
finch ~/my-project       # open a folder
finch README.md          # open a file
finch --help
```

The Linux and Raspberry Pi installers install the CLI automatically. On macOS the installer also installs the CLI to `~/.local/bin/finch`.

---

## Getting Started

1. **Launch Finch Code** (or run `finch .` from a project folder).
2. **Open a Folder:** Use `Ctrl+O` (Windows/Linux) or `Cmd+O` (macOS), or `finch <path>`.
3. **Configure AI (optional):** Open **Settings** to connect your preferred local model or API provider.
4. **Code:** Edit files, use the built-in terminal, and ask Finch AI for help.

---

## Support & Feedback

* **Documentation:** Refer to the in-app **Help > Documentation** guide for keyboard shortcuts, AI prompt tips, and extension APIs.
* **Bug Reports & Feature Requests:** Please open an issue in this repository with your OS, architecture, and steps to reproduce.

---

## License & Trademarks

Finch Code is licensed under the **Finch Code License (FCL) Version 1.0**.

* **Free for Commercial Use:** You are free to download, install, and use Finch Code for personal, educational, and commercial software development forever.
* **Branding Protection:** Modification, reverse-engineering, white-labeling, or removal of Finch Code or Finch Developer Software branding is strictly prohibited.

See the `LICENSE` file in the root of this repository for the full terms and conditions.

Copyright (c) 2026 **Finch Developer Software**. All rights reserved.
