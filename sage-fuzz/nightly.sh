#!/usr/bin/env bash
# Run from a clean checkout. Set VM_TOOLS to the directory containing sbvm.py
# and SAGE_INSTALL to the pinned installation prefix (local/ and sage/).
# To resume after preemption, set RESUME=1 with the same SEED, COUNT and commit.
# Optional SAGE_ARCHIVE is a pre-staged POSIX tar.zst of those two directories.
# REPORTS defaults to sage-fuzz-reports. COUNT defaults to 10000, WORKERS to 14,
# SEED to today's UTC day number times COUNT, and HOURS to a six-hour hard stop.
set -euo pipefail
: "${VM_TOOLS:?}" "${SAGE_INSTALL:?}"
[[ $SAGE_INSTALL =~ ^/[a-zA-Z0-9_./-]+$ && $SAGE_INSTALL != / ]]
count=${COUNT:-10000}
seed=${SEED:-$(( $(date -u +%s) / 86400 * count ))}
hours=${HOURS:-6}
workers=${WORKERS:-14}
[[ $seed =~ ^[0-9]+$ && $count =~ ^[1-9][0-9]*$ && $workers =~ ^[1-9][0-9]*$ ]]
sha=$(git rev-parse HEAD)
vm=${VM_NAME:-sage-fuzz-$(date -u +%Y%m%d-%H%M%S)}
reports=${REPORTS:-sage-fuzz-reports}
out=$reports/$seed
mkdir -p "$reports"
resume=
if [[ ${RESUME:-0} == 1 ]]; then
    test -s "$out/provenance.json"
    resume=--resume
else
    mkdir "$out"
fi

# The provisioner uses sbvm.py and a provider-side maximum lifetime. An
# independent local watcher also covers a lost parent or a disconnected run.
manage() { python3 -I "$VM_TOOLS/sbvm.py" "$@" "$vm"; }
created=$(python3 -I "$VM_TOOLS/cheapest.py" "$vm" --hours "$hours" --purpose sage-fuzz)
cleanup() {
    if [[ -n ${backup:-} ]]; then kill "$backup" 2>/dev/null || true; fi
    kill "$watcher" 2>/dev/null || true
    manage delete >/dev/null || true
    status=0
    manage show >/dev/null || status=$?
    if [[ $status != 3 ]]; then echo "VM deletion unverified" >&2; exit 1; fi
    echo "VM deletion verified" >&2
}
(
    trap '' HUP
    while kill -0 "$$" 2>/dev/null; do sleep 30; done
    manage delete >/dev/null
) </dev/null >/dev/null 2>&1 &
watcher=$!
trap cleanup EXIT
rate=$(sed -n 's/.*\$\([0-9.]*\)\/h$/\1/p' <<< "$created")
ip=$(manage ip)
remote() {
    ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o LogLevel=ERROR "user@$ip" "$@"
}
until remote true 2>/dev/null; do
    manage show >/dev/null
    sleep 5
done
seen=
if [[ -f $reports/seen.json ]]; then
    remote 'cat > seen.json' < "$reports/seen.json"
    seen="--seen ../seen.json"
fi
remote "set -e; mkdir work; sudo mkdir -p '$SAGE_INSTALL'; sudo chown user '$SAGE_INSTALL'
    sudo apt-get update -qq && sudo apt-get -qq install -y ninja-build libboost-dev libcurl4-openssl-dev libffi-dev libltdl-dev libsqlite3-dev libtirpc-dev cmake zstd rsync" >&2
archive() {
    if [[ -n ${SAGE_ARCHIVE:-} ]]; then
        cat "$SAGE_ARCHIVE"
    else
        tar --format=posix --exclude=.git --exclude=sage/upstream -C "$SAGE_INSTALL" -cf - local sage | zstd -q -1
    fi
}
archive | remote "cd '$SAGE_INSTALL' && tar --zstd -xf -"
git archive "$sha" | remote 'cd work && tar xf -'
# Pull atomic snapshots of the append-only streams. A failed copy leaves the
# last complete snapshot available for another spot worker.
snapshot() {
    rsync -a --include=provenance.json --include='*.jsonl' --exclude='*' "$@"
}
remote 'mkdir report'
if [[ $resume ]]; then snapshot "$out/" "user@$ip:report/"; fi
(while sleep 60; do snapshot "user@$ip:report/" "$out/" || true; done) </dev/null &
backup=$!
remote "set -e
    cd work
    pnpm install --frozen-lockfile >&2
    node scripts/wasm-fetch.mjs >&2
    pnpm run build >&2
    export SAGE_ROOT='$SAGE_INSTALL/sage' SAGE_LOCAL='$SAGE_INSTALL/local' SAGE_VENV='$SAGE_INSTALL/local'
    export PATH=\$SAGE_ROOT:\$SAGE_LOCAL/bin:\$PATH SAGE=\$SAGE_LOCAL/bin/sage
    python3 sage-fuzz/run.py ../report --commit '$sha' --count '$count' --seed '$seed' --workers '$workers' --rate '${rate:?}' $seen $resume"
kill "$backup" 2>/dev/null || true
wait "$backup" 2>/dev/null || true
backup=
remote 'tar -C report -cf - .' | tar -C "$out" -xf -
cp "$out/seen.json" "$reports/seen.json"
