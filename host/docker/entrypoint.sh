#!/bin/sh
# The container's supervisor for the host: the image's executable adopted into the host's folder when it's newer than
# the one there (sagebrush-host adopt --if-newer), then bin/start run, which runs bin/current, and goes back from a new
# version that doesn't come up; and run again whenever it exits with 75 (an upgrade or a rollback asked for a restart).
# Any other exit ends the container (its restart policy decides).
#   SB_HOST_DIR: the host's folder (default ~/.sagebrush-host, in the volume); SB_IMAGE_HOST: the image's executable.
set -eu
dir=${SB_HOST_DIR:-$HOME/.sagebrush-host}
img=${SB_IMAGE_HOST:-/opt/sagebrush-host/sagebrush-host}
"$img" adopt --if-newer --dir "$dir"
export SB_HOST_SERVICE=1
# (a bin/start that isn't the host's is left alone: bin/current then, which counts its own starts)
run=$dir/bin/start
head -n 2 "$run" 2>/dev/null | grep -q '^# sagebrush-host start: ' || run=$dir/bin/current
while :; do
  code=0
  "$run" run --dir "$dir" "$@" || code=$?
  [ "$code" = 75 ] || exit "$code"
  echo "sagebrush-host: restarting (upgrade)" >&2
done
