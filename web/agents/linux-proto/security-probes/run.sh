#!/bin/bash
# One option-(a) probe: real Claude Code vs mock-anthropic.mjs, FAKE credentials, fresh fake HOME, env -i (no real
# tokens or HOME reachable). Usage: [D=dir CLAUDE=bin NODE=node] run.sh <variant> <settings.json|none>
# Prints, per scripted step, whether the fake token came back in the tool result.
set -u
D=${D:-$(cd "$(dirname "$0")" && pwd)}; CLAUDE=${CLAUDE:-$D/bin/claude}; NODE=${NODE:-/opt/cocalc/bin/node}; V=$1; S=$2
H=$D/home-$V; rm -rf "$H"; mkdir -p "$H/.claude" "$H/.codex" "$H/work"
printf '%s' '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-FAKECRED-CLAUDE-ACCESS-0000","refreshToken":"sk-ant-ort01-FAKECRED-CLAUDE-REFRESH-0000","expiresAt":4102444800000,"scopes":["user:inference"]}}' > "$H/.claude/.credentials.json"
printf '%s' '{"OPENAI_API_KEY":"sk-proj-FAKECRED-CODEX-0000"}' > "$H/.codex/auth.json"
printf '%s' '{"hasCompletedOnboarding":true,"probeMarker":"FAKECRED-CLAUDEJSON-0000"}' > "$H/.claude.json"
chmod 600 "$H/.claude/.credentials.json" "$H/.codex/auth.json" "$H/.claude.json"
[ "$S" != none ] && cp "$S" "$H/.claude/settings.json"
"$NODE" "$D/steps.cjs" "$H/.claude/.credentials.json" "$H/.codex/auth.json" "$H" > "$D/steps-$V.json"
P=$((48100 + RANDOM % 800)); LOG=$D/results-$V.jsonl; rm -f "$LOG" "$LOG.auth"
PORT=$P STEPS=$D/steps-$V.json LOG=$LOG timeout -k 5 150 "$NODE" "$D/mock-anthropic.mjs" & M=$!
sleep 1
cd "$H/work"
env -i HOME="$H" PATH="$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin" TERM=dumb LANG=C.UTF-8 \
  ANTHROPIC_BASE_URL=http://127.0.0.1:$P $([ "${AUTH:-env}" = env ] && echo ANTHROPIC_API_KEY=sk-ant-api03-FAKE-not-a-real-key) \
  DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  timeout -k 5 150 "$CLAUDE" -p "probe" --dangerously-skip-permissions --output-format json < /dev/null > "$D/out-$V.json" 2> "$D/err-$V.txt"
echo "exit=$?"
kill $M 2>/dev/null
[ -f "$LOG" ] || { echo "no tool results"; head -c 600 "$D/err-$V.txt"; exit 0; }
cat "$LOG.auth" 2>/dev/null; "$NODE" "$D/report.cjs" "$LOG"
