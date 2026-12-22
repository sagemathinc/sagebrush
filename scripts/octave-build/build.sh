#!/usr/bin/env bash
set -euo pipefail
mode=build
if [[ ${1-} == --fetch-only ]]; then mode=fetch; shift; fi
if [[ $# != 1 || -z $1 ]]; then
    echo "usage: bash build.sh [--fetch-only] WORKDIR" >&2
    exit 2
fi
umask 022
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
work=$(cd "$1" && pwd)
exec 9>"$work/.lock"
flock -n 9 || { echo "busy work directory" >&2; exit 1; }
echo "Log: $work/build.log"
exec >"$work/build.log" 2>&1
if [[ $mode == build && ( -e $work/run || -e $work/out ) ]]; then
    echo "Use a fresh work directory or move run/ and out/ aside."
    exit 1
fi
cp "$here"/{build.py,lock.json,expected.json} "$work/"
cd "$work"
python3 -I -u build.py fetch
if [[ $mode == fetch ]]; then exit; fi

# Private mount for stable prefixes and a network namespace without interfaces.
# Drop privileges before running any of the downloaded tools.
exec sudo -n unshare --mount --net --pid --mount-proc --fork --kill-child bash -ec '
    mount --bind "$PWD" /mnt
    cd /mnt
    exec setpriv --reuid="$1" --regid="$2" --clear-groups env -i \
        HOME=/mnt/run PATH=/usr/bin:/bin TMPDIR=/mnt/run TZ=UTC LC_ALL=C.UTF-8 \
        SOURCE_DATE_EPOCH=1773246668 PYTHONHASHSEED=0 EMCC_CORES=3 \
        python3 -I -u build.py offline
' bash "$(id -u)" "$(id -g)"
