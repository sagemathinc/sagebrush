#!/bin/sh
# sagebrush-host inside the container (/usr/local/bin/sagebrush-host), for docker exec: the version the host's folder runs
# now, which may be newer than the image's; the image's own until the entrypoint has put one there. So
# `docker exec CONTAINER sagebrush-host pair` works right after docker run: pair waits for the host to come up.
# docker exec comes in as root: so it's `agent` first, for good, before anything of the volumes is looked at.
if [ "$(/usr/bin/id -u)" = 0 ]; then
  # (start.sh first: it gives `agent` its number, or says why it doesn't start)
  n=0
  until [ -e /run/sagebrush/container.json ]; do
    if [ -s /run/sagebrush/refused ]; then /usr/bin/cat /run/sagebrush/refused >&2; exit 1; fi
    n=$((n + 1)); [ "$n" -le 300 ] || { echo "Sagebrush's container didn't get ready in a minute. docker logs and its name say more." >&2; exit 1; }
    /usr/bin/sleep 0.2
  done
  # (what is open in here, and how it's changed: nothing of an agent's has a hand in that, so a number that isn't theirs)
  if [ "${1-}" = container ]; then
    shift
    n=65534; [ "$(/usr/bin/id -u agent)" != "$n" ] || n=65533
    exec /usr/bin/setpriv --reuid "$n" --regid "$n" --clear-groups --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs \
      /usr/bin/env -i PATH=/usr/bin:/bin LANG=C.UTF-8 /opt/sagebrush-host/container.sh "$@"
  fi
  exec /usr/bin/setpriv --reuid "$(/usr/bin/id -u agent)" --regid "$(/usr/bin/id -g agent)" --clear-groups --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs \
    /usr/bin/env HOME=/home/agent USER=agent LOGNAME=agent PATH=/usr/local/bin:/usr/bin:/bin "$0" "$@"
fi
dir=${SB_HOST_DIR:-$HOME/.sagebrush-host}
[ -x "$dir/bin/current" ] && exec "$dir/bin/current" "$@"
exec "${SB_IMAGE_HOST:-/opt/sagebrush-host/sagebrush-host}" "$@"
