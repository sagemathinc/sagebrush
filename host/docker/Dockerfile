# The Sagebrush agent host in a container. Build it beside this platform's release executable:
#   cp sagebrush-host-linux-x64 sagebrush-host && docker build -t sagebrush-host .
#   docker run -d --name sagebrush-host --restart unless-stopped -v sagebrush-host-home:/home/agent sagebrush-host
# The host's folder is in the volume (/home/agent/.sagebrush-host); the entrypoint keeps it running and restarts it
# for an upgrade (exit 75), and adopts this image's executable when it's newer than the volume's.
FROM debian:stable-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git curl && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 1000 agent
COPY sagebrush-host /opt/sagebrush-host/sagebrush-host
COPY entrypoint.sh /opt/sagebrush-host/entrypoint.sh
RUN chmod 755 /opt/sagebrush-host/sagebrush-host /opt/sagebrush-host/entrypoint.sh
USER agent
WORKDIR /home/agent
ENTRYPOINT ["/opt/sagebrush-host/entrypoint.sh"]
