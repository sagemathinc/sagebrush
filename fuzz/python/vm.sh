#!/bin/bash
# Run the Python differential fuzzer on a GCP spot VM and bring the results back; the VM it created is deleted on any
# exit.
#
#   fuzz/python/vm.sh NAME DOMAIN SEEDS OUT.jsonl master.cjs [head.cjs]
#
# master.cjs and head.cjs are single-file CLI bundles (node scripts/build-cli.mjs -> build/cli/pyjs.cjs). The
# reference is the VM image's CPython 3.14.10 (sb-base image). SBGCP names the directory of the
# project's spot-VM tools (cheapest.py, sbvm.py); a 16-vCPU spot VM is about $0.08/h, and 10,000 files programs on three interpreters take about
# 25 minutes there. Each run's seeds, bundle hashes and the CPython version are written beside OUT as OUT.meta.json.
set -euo pipefail
NAME=$1 DOMAIN=$2 SEEDS=$3 OUT=$4 MASTER=$5 HEAD=${6:-}
GCP=${SBGCP:?set SBGCP to the directory of the spot-VM tools (cheapest.py, sbvm.py)}
HERE=$(cd "$(dirname "$0")" && pwd)
PY=/usr/bin/python3
# (a VM of this name that exists already is someone else's: refuse it. The VM this run allocates carries a label of
# its own, purpose=difffuzz-TOKEN, and only a VM of this name still carrying it is deleted: a spot VM preempted and
# replaced under the same name by another run is left alone and named. A failed deletion fails the run)
if (cd "$GCP" && $PY sbvm.py show "$NAME" >/dev/null 2>&1 < /dev/null); then echo "a VM named $NAME exists already"; exit 1; fi
TOKEN=difffuzz-$($PY -c 'import secrets; print(secrets.token_hex(8))')
OWNED=
cleanup() {
  rc=$?
  if [ -n "$OWNED" ]; then
    live=$(cd "$GCP" && $PY sbvm.py show "$NAME" 2>/dev/null < /dev/null | $PY -c 'import json, sys; print(json.load(sys.stdin).get("labels", {}).get("purpose", ""))' 2>/dev/null || true)
    if [ "$live" = "$TOKEN" ]; then
      (cd "$GCP" && $PY sbvm.py delete "$NAME" >/dev/null 2>&1 < /dev/null) || { echo "could not delete VM $NAME"; rc=1; }
    elif [ -n "$live" ]; then
      echo "VM $NAME is not this run's (purpose $live, this run's $TOKEN): left alone"
    fi
  fi
  exit $rc
}
trap cleanup EXIT
IP=$(cd "$GCP" && $PY cheapest.py "$NAME" --image sb-base-20261112c --hours 3 --max 0.20 --purpose "$TOKEN" < /dev/null | awk '/^OK /{print $5}')
[ -n "$IP" ] || { echo "no VM"; exit 1; }
OWNED=1
# (FUZZ_SSH, FUZZ_SCP, FUZZ_READY_TRIES: for tests of this script with stand-in tools)
SSH=${FUZZ_SSH:-"ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR user@$IP"}
for i in $(seq 1 "${FUZZ_READY_TRIES:-30}"); do $SSH 'test -e /etc/sagebrush-ready' < /dev/null 2>/dev/null && break; sleep 10; done
STAGE=$(mktemp -d)
cp -r "$HERE" "$STAGE/python"
cp "$MASTER" "$STAGE/master.cjs"
[ -z "$HEAD" ] || cp "$HEAD" "$STAGE/head.cjs"
tar czf "$STAGE.tgz" -C "$STAGE" .
${FUZZ_SCP:-scp} -q -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR "$STAGE.tgz" "user@$IP:f.tgz" < /dev/null
# ($HOME expands on the VM)
IMPLS='--impl ref="python3 -I" --impl master="node $HOME/f/master.cjs"'
[ -z "$HEAD" ] || IMPLS="$IMPLS --impl head=\"node \$HOME/f/head.cjs\""
$SSH "mkdir -p f && tar xzf f.tgz -C f && cd f && python3 python/run.py --domain $DOMAIN --seeds $SEEDS $IMPLS --jobs 14 > out.jsonl" < /dev/null
${FUZZ_SCP:-scp} -q -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR "user@$IP:f/out.jsonl" "$OUT" < /dev/null
CPY=$($SSH 'python3 -c "import sys; print(sys.version.split()[0])"' < /dev/null)
python3 - "$OUT.meta.json" "$DOMAIN" "$SEEDS" "$CPY" "$MASTER" "$HEAD" <<'PYEOF'
import hashlib, json, sys
out, domain, seeds, cpy, master, head = sys.argv[1:7]
h = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()[:16] if p else None
json.dump({"domain": domain, "seeds": seeds, "cpython": cpy, "master_bundle": h(master), "head_bundle": h(head)}, open(out, "w"), indent=1)
PYEOF
rm -rf "$STAGE" "$STAGE.tgz"
echo "results: $OUT ($(wc -l < "$OUT") programs)"
