# Sagebrush in a container: agents reach the folders the person chose, and nothing else of the computer (docs/docker.md).
# Built beside the release's two programs, each checked against the signed manifest (fetch.ts):
#   bun fetch.ts https://get.sagebrush.space/host/stable && docker build -t sagebrush-host .
# What a person runs, with a --mount for each folder they chose:
#   docker run -d --name sagebrush --restart unless-stopped --cap-add NET_ADMIN --security-opt no-new-privileges \
#     -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush --mount type=bind,src=FOLDER,dst=FOLDER \
#     -e SB_RELAY_TOKEN IMAGE --relay wss://RELAY && docker exec sagebrush sagebrush-host pair
# It starts as root, for start.sh alone: that closes the network, takes the folders' owner, and becomes `agent` for good.
# More of the computer is the person's choice, by a word on that line: -e SB_NETWORK=open, SB_FOLDERS=any, SB_RIGHTS=any, SB_SUDO=on.
# /home/agent is the agents' (a volume); Sagebrush's own folder is apart from it, in a second one.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
ARG TARGETARCH
# (the usual tools; then, in a layer of its own, those for building and for maths, so that `docker history` says what they take)
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  bzip2 ca-certificates curl file git jq less nano nftables openssh-client patch procps \
  python3 python3-pip python3-venv ripgrep rsync sudo tini unzip util-linux xz-utils zip \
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
# (for SB_SUDO=on: Docker's own list of system calls, less those that make a setuid or setgid file: sudo-calls.jq. Its sum is on the page too: docs/docker.md)
COPY sudo-calls.jq /opt/sagebrush-host/
RUN curl -fsSL --proto =https -o /tmp/calls https://raw.githubusercontent.com/moby/profiles/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json \
 && echo '3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406  /tmp/calls' | sha256sum -c - \
 && jq -c -f /opt/sagebrush-host/sudo-calls.jq /tmp/calls >/opt/sagebrush-host/sudo-calls.json && rm /tmp/calls \
 && echo '1976941eb013785d1103368d1f33fd3dceb9481cd63ccc46184ee2b03ead6954  /opt/sagebrush-host/sudo-calls.json' | sha256sum -c -
# (and packages that would make such a file are told here that theirs is an ordinary one, so they install; sudo's own stays as it is)
RUN set -eu; find / -xdev -type f -perm /6000 ! -path /usr/bin/sudo -exec dpkg-statoverride --force-statoverride-add --update --add root root 0755 {} \;; \
  for f in /usr/lib/dbus-1.0/dbus-daemon-launch-helper /usr/bin/crontab /usr/sbin/exim4 /usr/bin/dotlockfile /usr/bin/dotlock.mailutils; do dpkg-statoverride --add root root 0755 $f; done; \
  echo 'path-exclude=/usr/lib/*/gstreamer1.0/gstreamer-1.0/gst-ptp-helper' >/etc/dpkg/dpkg.cfg.d/sagebrush; \
  install -d -m 1777 /run/postgresql; apt-mark hold sudo
# (what packages only recommend isn't installed along with them: a mail server, and others that would need such a program)
RUN printf '%s\n' '// For one package: sudo apt-get install --install-recommends NAME. For all: take this file away.' 'APT::Install-Recommends "false";' >/etc/apt/apt.conf.d/90sagebrush
RUN useradd -m -u 1000 -s /bin/bash agent && install -d -o agent -g agent -m 700 /var/lib/sagebrush
COPY programs/${TARGETARCH}/sagebrush-host programs/release /opt/sagebrush-host/
COPY start.sh entrypoint.sh container.sh open.jq /opt/sagebrush-host/
COPY cli.sh /usr/local/bin/sagebrush-host
# (before Debian's own, which can't work without SB_SUDO=on: start.sh takes these away with it)
COPY no-root.sh /usr/local/bin/sudo
RUN chmod 644 /opt/sagebrush-host/release /opt/sagebrush-host/open.jq
RUN chmod 755 /opt/sagebrush-host /opt/sagebrush-host/sagebrush-host /opt/sagebrush-host/*.sh /usr/local/bin/sudo /usr/local/bin/sagebrush-host
RUN for n in apt apt-get aptitude; do ln -s sudo /usr/local/bin/$n; done
# (SB_HOST_CONTAINER: the commands the host prints are ones to run from outside, with docker exec)
ENV SB_HOST_CONTAINER=1 SB_HOST_DIR=/var/lib/sagebrush/host LANG=C.UTF-8
WORKDIR /home/agent
ENTRYPOINT ["/opt/sagebrush-host/start.sh"]
