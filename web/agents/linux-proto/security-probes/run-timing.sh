#!/bin/bash
# Long-context timing: real Claude Code vs mock-timing.mjs, FAKE key, fresh fake HOME, env -i. 12 steps of 40 KB.
# Usage: [D= CLAUDE= NODE=] run-timing.sh <tag>   (prints per-step gap and request size)
set -u
D=${D:-$(cd "$(dirname "$0")" && pwd)}; CLAUDE=${CLAUDE:-$D/bin/claude}; NODE=${NODE:-/opt/cocalc/bin/node}; TAG=$1
H=$D/thome-$TAG; rm -rf "$H"; mkdir -p "$H/.claude" "$H/work" "$H/chunks"
printf '%s' '{"hasCompletedOnboarding":true}' > "$H/.claude.json"
for i in $(seq 0 31); do head -c 15000 /dev/urandom | base64 -w 100 > "$H/chunks/chunk$i"; done
P=$((48500 + RANDOM % 400)); LOG=$D/timing-$TAG.jsonl; rm -f "$LOG"
PORT=$P STEPS_N=32 DIR="$H/chunks" LOG=$LOG timeout -k 5 600 "$NODE" "$D/mock-timing.mjs" & M=$!; sleep 1
cd "$H/work"; t0=$(date +%s%N)
env -i HOME="$H" PATH="$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin" TERM=dumb LANG=C.UTF-8 \
  ANTHROPIC_BASE_URL=http://127.0.0.1:$P ANTHROPIC_API_KEY=sk-ant-api03-FAKE-not-a-real-key \
  DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  timeout -k 5 580 "$CLAUDE" -p "probe" --dangerously-skip-permissions --output-format json < /dev/null > "$D/tout-$TAG.json" 2> "$D/terr-$TAG.txt"
echo "exit=$? total_ms=$(( ($(date +%s%N) - t0) / 1000000 ))"
kill $M 2>/dev/null
cat "$LOG" 2>/dev/null | tr '\n' ' '; echo
