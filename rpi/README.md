# Finch Code for Raspberry Pi (Lightweight)

Recommended for **Raspberry Pi 5** and **Raspberry Pi 4** running:
- **Ubuntu 64-bit (ARM64)** (recommended)
- **Raspberry Pi OS 64-bit** (recommended)

This installer uses the Linux ARM64 build and launches Finch Code with lighter Raspberry Pi-friendly flags by default.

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

- 64-bit OS required (`aarch64`).
- **Red Hat-based distros are not supported.**
- To disable Pi lightweight flags:

```bash
FINCH_RPI_MODE=0 finch-code
```
