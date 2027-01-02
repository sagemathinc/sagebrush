#!/bin/sh
# The container's supervisor for the host, as the ordinary user (start.sh): the image's executable adopted into the host's
# folder when it's newer than the one there (sagebrush-host adopt --if-newer), then bin/start run, which runs bin/current,
# and goes back from a new version that doesn't come up; and run again whenever it exits with 75 (an upgrade or a rollback
# asked for a restart). Any other exit ends the container (its restart policy decides). Asked to stop (docker stop), it
# asks the host to, and waits for it.
#   SB_HOST_DIR: the host's folder (in the volume); SB_IMAGE_HOST: the image's executable; SB_IMAGE_RELEASE: a file with
#   the release folder it came from and its channel, a line each, for its updates.
set -eu
dir=${SB_HOST_DIR:-$HOME/.sagebrush-host}
img=${SB_IMAGE_HOST:-/opt/sagebrush-host/sagebrush-host}
rel=${SB_IMAGE_RELEASE:-/opt/sagebrush-host/release}
child='' over=''
trap 'over=1; [ -z "$child" ] || kill -TERM "$child" 2>/dev/null || :' TERM INT HUP
"$img" adopt --if-newer --dir "$dir"
export SB_HOST_SERVICE=1
# (the relay's token is kept in the folder, where the host looks for it: the next container on this volume needs none)
if [ -n "${SB_RELAY_TOKEN:-}" ]; then
  (umask 077; mkdir -p "$dir/state" && printf '%s\n' "$SB_RELAY_TOKEN" >"$dir/state/relay-token.tmp" && mv -f "$dir/state/relay-token.tmp" "$dir/state/relay-token")
  unset SB_RELAY_TOKEN
fi
# (before the person's own options, so that theirs win)
if [ -s "$rel" ]; then set -- --update-url "$(sed -n 1p "$rel")" --channel "$(sed -n 2p "$rel")" "$@"; fi
# (a bin/start that isn't the host's is left alone: bin/current then, which counts its own starts)
run=$dir/bin/start
head -n 2 "$run" 2>/dev/null | grep -q '^# sagebrush-host start: ' || run=$dir/bin/current
while [ -z "$over" ]; do
  "$run" run --dir "$dir" "$@" &
  child=$!
  [ -z "$over" ] || kill -TERM "$child" 2>/dev/null || :
  # (a signal ends a wait early: until it's really gone)
  while :; do code=0; wait "$child" || code=$?; kill -0 "$child" 2>/dev/null || break; done
  child=''
  [ -z "$over" ] || break
  [ "$code" = 75 ] || exit "$code"
  echo "sagebrush-host: restarting (upgrade)" >&2
done
exit 0
