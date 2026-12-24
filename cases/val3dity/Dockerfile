# val3dity, built from its release for the comparison in cases/val3dity/README.md. A tool to
# run beside EPSq: GPL-3.0, neither linked nor distributed with it.
FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
  ca-certificates cmake curl g++ libboost-filesystem-dev libcgal-dev libeigen3-dev libgeos-dev make
ADD --checksum=sha256:3fb2d4da15b5bcba36eeb08b00ae5957545529b085feff72edde58d5709e9708 \
  https://github.com/tudelft3d/val3dity/archive/2.7.0.tar.gz /val3dity.tar.gz
RUN tar xzf /val3dity.tar.gz && cmake -S /val3dity-2.7.0 -B /build && make -C /build -j2

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
  libboost-filesystem1.83.0 libgeos-c1t64 libgmp10 libmpfr6 && rm -rf /var/lib/apt/lists/*
COPY --from=build /build/val3dity /usr/local/bin/val3dity
ENTRYPOINT ["val3dity"]
