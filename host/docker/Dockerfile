# The Sagebrush agent host in a container. Build it beside this platform's release executable:
#   cp sagebrush-host-linux-x64 sagebrush-host && docker build -t sagebrush-host .
#   docker run -d --name sagebrush-host --restart unless-stopped --network host -v sagebrush-host-home:/home/agent sagebrush-host
#   docker exec sagebrush-host sagebrush-host pair
# The last prints a pairing link (once the host is up: it waits for it); run it again for another.
# --network host (Linux): the host listens on 127.0.0.1 only, and a container's own 127.0.0.1 can't be reached from
# outside it, with -p either. With a relay (--relay URL at the end, -e SB_RELAY_TOKEN) it isn't needed. For updates, add
# --update-url URL at the end, the release folder's address (and --channel stable for the stable one's).
# The host's folder is in the volume (/home/agent/.sagebrush-host); the entrypoint keeps it running and restarts it
# for an upgrade (exit 75), and adopts this image's executable when it's newer than the volume's.
FROM debian:stable-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git curl && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 1000 agent
COPY sagebrush-host /opt/sagebrush-host/sagebrush-host
COPY entrypoint.sh /opt/sagebrush-host/entrypoint.sh
COPY cli.sh /usr/local/bin/sagebrush-host
RUN chmod 755 /opt/sagebrush-host/sagebrush-host /opt/sagebrush-host/entrypoint.sh /usr/local/bin/sagebrush-host
# (so the commands the host prints are ones to run from outside: docker exec)
ENV SB_HOST_CONTAINER=1
USER agent
WORKDIR /home/agent
ENTRYPOINT ["/opt/sagebrush-host/entrypoint.sh"]
