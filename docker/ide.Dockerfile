# Runs any Finch IDE inside a Docker container (GUI via X11 forwarding).
# Build: docker build --build-arg IDE_SLUG=finch-pyde --build-arg IDE_ARCH=arm64 -t finch-ide-pyde -f docker/ide.Dockerfile .
FROM debian:bookworm-slim
ARG IDE_SLUG=finch-code
ARG IDE_ARCH=arm64
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git tar libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libx11-xcb1 libxcomposite1 libxdamage1 libxrandr2 libatk-bridge2.0-0 libdrm2 libpango-1.0-0 libcairo2 \
 && rm -rf /var/lib/apt/lists/*

# Download Finch Code tarball for this IDE & arch from latest release
RUN set -e; \
    API="https://api.github.com/repos/finch-devsoft/finch-code/releases/latest"; \
    URL=$(curl -fsSL "$API" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' \
      | grep -i "${IDE_SLUG}" | grep -i linux | grep -i "${IDE_ARCH}" | grep 'tar\.gz$' | head -n1); \
    if [ -z "$URL" ]; then \
      URL=$(curl -fsSL "$API" | grep -oE '"browser_download_url"[^"]*"[^"]+"' | grep -oE 'https://[^"]+' \
        | grep -i linux | grep -i "${IDE_ARCH}" | grep 'tar\.gz$' | head -n1); \
    fi; \
    echo "Downloading $URL"; \
    mkdir -p /opt/finch; curl -fL "$URL" -o /tmp/finch.tar.gz; \
    tar -xzf /tmp/finch.tar.gz -C /opt/finch --strip-components=1 || tar -xzf /tmp/finch.tar.gz -C /opt/finch; \
    rm -f /tmp/finch.tar.gz; \
    chmod +x /opt/finch/finch* /opt/finch/*Code* 2>/dev/null || true; \
    ln -sf /opt/finch/finch-code /usr/local/bin/finch-ide || true

WORKDIR /workspace
CMD ["/bin/sh", "-c", "EXEC=$(ls /opt/finch/finch* /opt/finch/*Code* 2>/dev/null | head -n1); exec \"$EXEC\" --no-sandbox --disable-gpu /workspace"]
