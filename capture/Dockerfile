FROM ubuntu:22.04 AS engine
ARG RUSTUDIO_TAG=v0.10.0
ARG RUSTUDIO_ARCHIVE_SHA256=d1feba24d70875743ec5ef33b448a8afeab73b272b725a91607615c6fd56ae89
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN curl --fail --location --retry 3 --output /tmp/rustudio.tar.gz \
        "https://github.com/rustudio-org/rustudio/releases/download/${RUSTUDIO_TAG}/rustudio-linux-x86_64.tar.gz" \
    && echo "${RUSTUDIO_ARCHIVE_SHA256}  /tmp/rustudio.tar.gz" | sha256sum -c - \
    && mkdir /opt/rustudio \
    && tar -xzf /tmp/rustudio.tar.gz --strip-components=1 -C /opt/rustudio

FROM ubuntu:22.04
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates ffmpeg fonts-dejavu-core libasound2 libegl1 libgl1 libudev1 \
      libseccomp2 libvulkan1 libwayland-client0 libx11-6 libxcursor1 libxi6 libxkbcommon0 \
      libxrandr2 mesa-vulkan-drivers python3 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 capture && useradd -m -u 1000 -g capture capture \
    && install -d -m 700 -o capture -g capture /tmp/capture-runtime \
    && install -d -o capture -g capture /home/capture/.local/share/rustudio /home/capture/.cache /output
COPY --from=engine /opt/rustudio /opt/rustudio
COPY capture/ /opt/capture/
ENV PATH="/opt/rustudio:${PATH}" WGPU_BACKEND=vulkan RUSTUDIO_NO_SESSION=1 \
    XDG_RUNTIME_DIR=/tmp/capture-runtime PLACE_PLAYER_ENGINE_ID=rustudio-v0.10.0
LABEL org.opencontainers.image.source="https://github.com/matthewgard1/place-player" \
      org.opencontainers.image.licenses="GPL-3.0-only"
USER capture
WORKDIR /work
ENTRYPOINT ["python3", "/opt/capture/place-capture.py"]
