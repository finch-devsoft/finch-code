# Finch Code for Raspberry Pi (Lightweight)

Recommended for **Raspberry Pi 5** and **Raspberry Pi 4**.

## Supported OS (64-bit only)
- **Ubuntu 64-bit (ARM64)** 22.04+ (recommended)
- **Raspberry Pi OS 64-bit** / Debian 11+ (recommended)

## Requirements
- Raspberry Pi 4 or Raspberry Pi 5
- 64-bit OS (`aarch64`) required — **32-bit OS is not supported**
- glibc 2.28+
- 4 GB RAM minimum (8 GB recommended, especially on Pi 4)
- 1 GB+ free disk space
- Desktop environment recommended (X11/Wayland)

## Not supported
- **Red Hat-based distros are not supported**
- 32-bit Raspberry Pi OS
- Raspberry Pi 3/older models (not officially supported)

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/finch-devsoft/finch-code/main/rpi/install.sh | bash
```

## Run

```bash
finch-code
# or open a project folder
finch .
```

## Notes
- Uses Pi-friendly lightweight launch flags by default.
- To disable Pi lightweight flags:

```bash
FINCH_RPI_MODE=0 finch-code
```
