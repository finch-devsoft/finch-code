# Finch Code for Linux

## Quick install (recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/linux-dl/install.sh | bash
```

This auto-detects your architecture (x64 / ARM64) and installs the latest release.

## Supported

- Ubuntu, Debian, and most non-Red-Hat Linux distributions
- Architectures: `x86_64` (x64) and `aarch64` (ARM64)

## Not supported

- **Red Hat-based distros are unsupported**: RHEL, Fedora, CentOS, Rocky Linux, AlmaLinux.

## Raspberry Pi (lighter build/mode)

For Raspberry Pi 4/5 on Ubuntu or Raspberry Pi OS (64-bit), use the Pi installer:

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
```

## Manual download

Download `.AppImage`, `.tar.gz`, or `.deb` from:
https://github.com/finch-devsoft/finch-code/releases/latest
