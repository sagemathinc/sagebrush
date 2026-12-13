#!/usr/bin/env bash
# Operator template. Configure the TODOs in the scheduler before enabling.
# This machine runs the watcher, stages the bundles and receives the results.
set -euo pipefail

# TODO: assign a unique VM name per run, the directory containing sbvm.py
# and cheapest.py, and the paths for the copied oracle, locale and launcher.
: "${VM:?unique spot VM name}" "${TOOLS:?VM tool directory}"
: "${BUNDLES:?staging directory}" "${PIN:?absolute destination prefix on VM}"
: "${LAUNCHER:?launcher relative to PIN}" "${LOCALE:?locale directory relative to PIN}"
: "${REPORTS:?report upload destination}" "${KNOWN:?known signatures JSON}"
: "${SEED:?first seed}"
here=$(cd "$(dirname "$0")" && pwd)
state=$(mktemp -d)
sbvm=$TOOLS/sbvm.py

# cheapest.py invokes sbvm.py create for the cheapest available 16-vCPU
# candidate. The provider lifetime is a second bound if this machine fails.
python3 "$TOOLS/cheapest.py" "$VM" --hours 1 --purpose rill-fuzz
# Independent process, independent session and no inherited pipes. Delete
# promptly on completion, or after 60 minutes even if the driver disappears.
nohup setsid bash -c '
    until [[ -e "$1/finished" ]] || (( SECONDS >= 3600 )); do sleep 1; done
    until python3 "$2" delete "$3"; do
        [[ $(python3 "$2" show "$3") == null ]] && exit 0
        sleep 5
    done
' watcher "$state" "$sbvm" "$VM" </dev/null >"$state/teardown.log" 2>&1 &
trap 'touch "$state/finished"' EXIT
echo "Watcher log in $state"
remote="user@$(python3 "$sbvm" ip "$VM")"
for attempt in {1..30}; do
    if ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new "$remote" true; then break; fi
    sleep 2
done

# BUNDLES contains the complete pinned prefix, including copied loader,
# libraries, locale, packages and the canonical stdin launcher.
ssh "$remote" "mkdir -p '$PIN' job"
rsync -a "$BUNDLES/" "$remote:$PIN/"
rsync -a --exclude __pycache__ "$here/" "$remote:job/rill-fuzz/"
scp "$KNOWN" "$remote:job/known.json"
ssh "$remote" bash -s -- "$PIN" "$LAUNCHER" "$LOCALE" "$SEED" "${COST:-}" <<'REMOTE'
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
config=(--rscript "$1/$2" --pinned-prefix "$1" --provenance-check -j 14 --out run)
for tree in master track; do
    config+=(--rill "$tree=node $PWD/$tree/dist/src/cli.js --rill"
             --rill-commit "$tree=$(git -C "$tree" rev-parse HEAD)")
done
python3 rill-fuzz/gen.py --seed "$4" --count 20000 --out cases
python3 rill-fuzz/run.py cases "${config[@]}"
python3 rill-fuzz/shrink.py run/results.jsonl "${config[@]}"
cost=()
if [[ -n "$5" ]]; then cost=(--cost "$5"); fi
python3 rill-fuzz/triage.py run/shrunk.jsonl --out reports --known known.json "${cost[@]}"
cp run/provenance.json reports/
REMOTE
# Upload drafts and summaries only. Filing remains a separate review step.
rsync -a "$remote:job/reports/" "$state/reports/"
rsync -a "$state/reports/" "$REPORTS/"
cat "$state/reports/summary.txt"
