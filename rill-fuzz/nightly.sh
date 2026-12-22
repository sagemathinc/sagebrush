#!/usr/bin/env bash
# Operator template. Configure the TODOs in the scheduler before enabling.
# This machine runs the watcher, stages the bundles and receives the results.
set -euo pipefail

# TODO: assign a unique VM name per run, the directory containing sbvm.py
# and the paths for the copied oracle, locale and launcher.
: "${VM:?unique spot VM name}" "${TOOLS:?VM tool directory}"
: "${BUNDLES:?staging directory}" "${PIN:?absolute destination prefix on VM}"
: "${LAUNCHER:?launcher relative to PIN}" "${LOCALE:?locale directory relative to PIN}"
: "${REPORTS:?report upload destination}" "${KNOWN:?known signatures JSON}"
: "${SEED:?first seed}" "${IMAGE:?prepared build image}"
minutes=${WATCH_MINUTES:-90}
[[ $minutes =~ ^[1-9][0-9]*$ ]] || { echo "WATCH_MINUTES must be a positive integer" >&2; exit 2; }
# Reserve the final five minutes of the hour for finishing active replays,
# triage and upload. The watcher is a separate safety deadline.
shrink_until=$(( $(date +%s) + 55 * 60 ))
here=$(cd "$(dirname "$0")" && pwd)
state=$(mktemp -d)
sbvm=$TOOLS/sbvm.py

# Independent process, independent session and no inherited pipes. It starts
# before the VM is created, so a failure during or after creation still ends
# in a delete. It deletes promptly on completion, or at the deadline even if
# the driver disappears; a VM that never existed shows null and ends it.
nohup setsid bash -c '
    until [[ -e "$1/finished" ]] || (( SECONDS >= $4 )); do sleep 1; done
    until python3 "$2" delete "$3"; do
        [[ $(python3 "$2" show "$3") == null ]] && exit 0
        sleep 5
    done
' watcher "$state" "$sbvm" "$VM" "$((minutes * 60))" </dev/null >"$state/teardown.log" 2>&1 &
trap 'touch "$state/finished"' EXIT
echo "Watcher log in $state"
# Keep fresh processes. Match the pilot's ratio of one worker per two vCPUs.
# The provider lifetime is a second bound if this machine fails.
python3 "$sbvm" create "$VM" --type n2-standard-64 --image "$IMAGE" \
    --hours "$(( (minutes + 59) / 60 ))" --purpose rill-fuzz
# A per-run host key file, and no agent or port forwarding to the VM.
opts=(-o UserKnownHostsFile="$state/known_hosts" -o StrictHostKeyChecking=accept-new
      -o ForwardAgent=no -o ClearAllForwardings=yes)
ssh_cmd="ssh ${opts[*]}"
remote="user@$(python3 "$sbvm" ip "$VM")"
for attempt in {1..30}; do
    if ssh "${opts[@]}" -o ConnectTimeout=5 "$remote" true; then break; fi
    sleep 2
done

# BUNDLES holds only the pinned prefix (copied loader, libraries, locale,
# packages and the canonical stdin launcher): nothing else is staged to the VM.
ssh "${opts[@]}" "$remote" "mkdir -p '$PIN' job"
rsync -a -e "$ssh_cmd" "$BUNDLES/" "$remote:$PIN/"
rsync -a -e "$ssh_cmd" --exclude __pycache__ "$here/" "$remote:job/rill-fuzz/"
scp "${opts[@]}" "$KNOWN" "$remote:job/known.json"
ssh "${opts[@]}" "$remote" bash -s -- "$PIN" "$LAUNCHER" "$LOCALE" "$SEED" "${COST:--}" "$shrink_until" <<'REMOTE'
set -euo pipefail
cd job
repo=https://github.com/sagemathinc/sagebrush.git
git clone --depth 1 --branch master "$repo" master
git clone --depth 1 --branch track/r "$repo" track
for tree in master track; do
    (cd "$tree" && pnpm install --frozen-lockfile && pnpm run build)
done
# Use the same oracle harness as the master under test.
ln -s master/rill-tests rill-tests
export LOCPATH="$1/$3"
config=(--rscript "$1/$2" --pinned-prefix "$1" --provenance-check -j 32 --out run)
for tree in master track; do
    config+=(--rill "$tree=node $PWD/$tree/dist/src/cli.js --rill"
             --rill-commit "$tree=$(git -C "$tree" rev-parse HEAD)")
done
python3 rill-fuzz/gen.py --seed "$4" --count 20000 --out cases
python3 rill-fuzz/run.py cases "${config[@]}"
python3 rill-fuzz/shrink.py run/results.jsonl "${config[@]}" --until "$6"
cost=()
if [[ "$5" != - ]]; then cost=(--cost "$5"); fi
python3 rill-fuzz/triage.py run/shrunk.jsonl --out reports --known known.json "${cost[@]}"
cp run/provenance.json reports/
REMOTE
# Upload drafts and summaries only. Filing remains a separate review step.
# Links from the VM are not followed or recreated.
rsync -a --no-links -e "$ssh_cmd" "$remote:job/reports/" "$state/reports/"
rsync -a --no-links "$state/reports/" "$REPORTS/"
cat -v "$state/reports/summary.txt"
