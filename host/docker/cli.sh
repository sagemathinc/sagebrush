#!/bin/sh
# sagebrush-host inside the container (/usr/local/bin/sagebrush-host), for docker exec: the version the host's folder runs
# now, which may be newer than the image's; the image's own until the entrypoint has put one there. So
# `docker exec CONTAINER sagebrush-host pair` works right after docker run: pair waits for the host to come up.
dir=${SB_HOST_DIR:-$HOME/.sagebrush-host}
[ -x "$dir/bin/current" ] && exec "$dir/bin/current" "$@"
exec "${SB_IMAGE_HOST:-/opt/sagebrush-host/sagebrush-host}" "$@"
