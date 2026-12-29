# Finch Code for Linux

## Quick install (recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash
```

This auto-detects your architecture (x64 / ARM64) and installs the latest release.

## Supported distributions
- Ubuntu 20.04+ (and Ubuntu-based: Linux Mint, Pop!_OS, Zorin OS, elementary OS)
- Debian 10+
- Other Debian/Ubuntu-based distros that meet the requirements below

## May work (best-effort, not officially supported)
- Arch/Manjaro, openSUSE, and other non-Red-Hat distros with compatible libraries

## Not supported
- **Red Hat-based distros are NOT supported**: RHEL, Fedora, CentOS, Rocky Linux, AlmaLinux, Oracle Linux, Amazon Linux.

## System requirements
- Architecture: `x86_64` (x64) or `aarch64` (ARM64)
- 64-bit Linux userspace
- glibc 2.28+
- 4 GB RAM minimum (8 GB+ recommended)
- 500 MB free disk space (+ space for projects/caches)
- X11 or Wayland desktop session (GTK-compatible desktop recommended)
- `curl` and `tar` installed

## Raspberry Pi (lighter build/mode)
For Raspberry Pi 4/5 on Ubuntu or Raspberry Pi OS (64-bit), use the Pi installer:

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
```

## Manual download
Download `.AppImage`, `.tar.gz`, or `.deb` from:
https://github.com/finch-devsoft/finch-code/releases/latest
