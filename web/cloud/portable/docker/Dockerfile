# The self-hosted server as one Docker image, for evaluation (QUICKSTART.md; a production deployment follows RUNBOOK.md).
# Built from the reproducible linux-x64 download, checked against its .sha256 and unpacked as is: nothing is compiled here.
# The build context is a directory holding this file, entrypoint.sh, healthcheck.sh and the download with its .sha256
# (exactly one release); ci-smoke.sh assembles it and builds:
#   docker build --platform linux/amd64 --build-arg RELEASE=nN --build-arg DOWNLOAD_SHA256=... -t sagebrush-server:nN CONTEXT
ARG UBUNTU=ubuntu:24.04@sha256:73b999393d07f2bf65a40373778a44dc9a6d54ad7718d29247d8ff9413c4d6a8

FROM ${UBUNTU} AS unpack
RUN apt-get update && apt-get install -y --no-install-recommends zstd && rm -rf /var/lib/apt/lists/*
COPY sagebrush-server-n*-linux-x64.tar.zst sagebrush-server-n*-linux-x64.tar.zst.sha256 /dl/
RUN cd /dl && set -- *.tar.zst && [ $# = 1 ] && sha256sum -c "$1.sha256" && mkdir /out && tar --zstd -xf "$1" -C /out \
  && mv /out/sagebrush-server-n*-linux-x64 /out/current && /out/current/bin/sagebrush-server --version

FROM ${UBUNTU}
ARG RELEASE=unknown
ARG DOWNLOAD_SHA256=unknown
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 10001 sagebrush \
  && useradd --system --uid 10001 --gid 10001 --home-dir /var/lib/sagebrush --shell /usr/sbin/nologin sagebrush \
  && install -d -o 10001 -g 10001 -m 0700 /var/lib/sagebrush /backups
COPY --from=unpack /out/current /opt/sagebrush/current
COPY entrypoint.sh healthcheck.sh /opt/sagebrush/
LABEL org.opencontainers.image.title="Sagebrush server (evaluation)" \
  org.opencontainers.image.description="The self-hosted Sagebrush server, for evaluation on one computer (QUICKSTART.md)" \
  org.opencontainers.image.version="${RELEASE}" \
  space.sagebrush.download-sha256="${DOWNLOAD_SHA256}"
USER 10001:10001
# /var/lib/sagebrush: site/ (the data directory) and site.backup-key beside it.  (/backups, owned by the same user, is
# where QUICKSTART mounts a second named volume for `backup --to /backups`; not a VOLUME, so other runs make none.)
VOLUME ["/var/lib/sagebrush"]
# 8787 the site, 8788 the files origin (a second origin: users' files never share the site's)
EXPOSE 8787 8788
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["/opt/sagebrush/healthcheck.sh"]
ENTRYPOINT ["/opt/sagebrush/entrypoint.sh"]
CMD ["serve"]
