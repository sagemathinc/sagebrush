# Sagebrush in a container: agents reach the folders the person chose, and nothing else of the computer (docs/docker.md).
# Built beside the release's two programs, each checked against the signed manifest (fetch.ts):
#   bun fetch.ts https://get.sagebrush.space/host/stable && docker build -t sagebrush-host .
# What a person runs, with a --mount for each folder they chose:
#   docker run -d --name sagebrush --restart unless-stopped --cap-add NET_ADMIN --security-opt no-new-privileges \
#     -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush --mount type=bind,src=FOLDER,dst=FOLDER \
#     -e SB_RELAY_TOKEN IMAGE --relay wss://RELAY && docker exec sagebrush sagebrush-host pair
# It starts as root, for start.sh alone: that closes the network, takes the folders' owner, and becomes `agent` for good.
# More of the computer is the person's choice, by a word on that line: -e SB_NETWORK=open, SB_FOLDERS=any, SB_RIGHTS=any.
# /home/agent is the agents' (a volume); Sagebrush's own folder is apart from it, in a second one.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
ARG TARGETARCH
# (the usual tools; then, in a layer of its own, those for building and for maths, so that `docker history` says what they take)
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  bzip2 ca-certificates curl file git jq less nano nftables openssh-client patch procps \
  python3 python3-pip python3-venv ripgrep rsync tini unzip util-linux xz-utils zip \
 && rm -rf /var/lib/apt/lists/*
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  autoconf automake bison build-essential cmake flex gdb gfortran libgmp-dev libmpc-dev libmpfr-dev libopenblas-dev \
  libssl-dev libtool m4 ninja-build pkg-config python3-dev zlib1g-dev \
 && rm -rf /var/lib/apt/lists/*
# (what installs without root, into the home folder: npm, and conda's packages by micromamba; pip is Debian's)
RUN set -eu; case $TARGETARCH in \
    amd64) n=x64 ns=4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb m=64 ms=73ffc9f5294c552c6abf3c647a014e3076a19e6dccd01286302e923a1cba9d1d ;; \
    arm64) n=arm64 ns=6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c m=aarch64 ms=5f052d6b83c48b49cadd4a1819600835e8d9d33052879a9b68c9880de90e4b07 ;; \
  esac; cd /tmp; \
  curl -fsSL --proto =https -o node.tar.xz https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-$n.tar.xz; \
  curl -fsSL --proto =https -o micromamba https://github.com/mamba-org/micromamba-releases/releases/download/2.10.0-1/micromamba-linux-$m; \
  printf '%s  node.tar.xz\n%s  micromamba\n' $ns $ms | sha256sum -c -; \
  tar -xJf node.tar.xz -C /usr/local --strip-components=1 --no-same-owner --exclude='*/CHANGELOG.md' --exclude='*/include'; \
  install -m 755 micromamba /usr/local/bin/micromamba; rm node.tar.xz micromamba
ENV NPM_CONFIG_PREFIX=/home/agent/.local PIP_BREAK_SYSTEM_PACKAGES=1 MAMBA_ROOT_PREFIX=/home/agent/micromamba
RUN useradd -m -u 1000 -s /bin/bash agent && install -d -o agent -g agent -m 700 /var/lib/sagebrush
COPY programs/${TARGETARCH}/sagebrush-host programs/release /opt/sagebrush-host/
COPY start.sh entrypoint.sh container.sh open.jq /opt/sagebrush-host/
COPY cli.sh /usr/local/bin/sagebrush-host
COPY no-root.sh /usr/local/bin/sudo
RUN chmod 644 /opt/sagebrush-host/release /opt/sagebrush-host/open.jq
RUN chmod 755 /opt/sagebrush-host /opt/sagebrush-host/sagebrush-host /opt/sagebrush-host/*.sh /usr/local/bin/sudo /usr/local/bin/sagebrush-host
RUN for n in apt apt-get aptitude; do ln -s sudo /usr/local/bin/$n; done
# (SB_HOST_CONTAINER: the commands the host prints are ones to run from outside, with docker exec)
ENV SB_HOST_CONTAINER=1 SB_HOST_DIR=/var/lib/sagebrush/host LANG=C.UTF-8
WORKDIR /home/agent
ENTRYPOINT ["/opt/sagebrush-host/start.sh"]
