#!/bin/bash
# Option-(a) probe for Codex: real Codex vs mock-openai.mjs, FAKE credentials, fresh fake HOME, env -i.
# Usage: [D=dir CODEX=bin NODE=node] run-codex.sh <variant> <bypass|profile>
set -u
D=${D:-$(cd "$(dirname "$0")" && pwd)}; CODEX=${CODEX:?}; NODE=${NODE:-/opt/cocalc/bin/node}; V=$1; MODE=$2
H=$D/chome-$V; rm -rf "$H"; mkdir -p "$H/.claude" "$H/.codex" "$H/work"
printf '%s' '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-FAKECRED-CLAUDE-ACCESS-0000","refreshToken":"sk-ant-ort01-FAKECRED-CLAUDE-REFRESH-0000","expiresAt":4102444800000}}' > "$H/.claude/.credentials.json"
printf '%s' '{"OPENAI_API_KEY":"sk-proj-FAKECRED-CODEX-0000"}' > "$H/.codex/auth.json"
printf '%s' '{"probeMarker":"FAKECRED-CLAUDEJSON-0000"}' > "$H/.claude.json"
chmod 600 "$H/.claude/.credentials.json" "$H/.codex/auth.json" "$H/.claude.json"
P=$((48100 + RANDOM % 800)); LOG=$D/cresults-$V.jsonl; rm -f "$LOG" "$LOG.auth"
cat > "$H/.codex/config.toml" <<EOF
model = "gpt-mock"
model_provider = "mock"
[model_providers.mock]
name = "mock"
base_url = "http://127.0.0.1:$P/v1"
wire_api = "responses"
requires_openai_auth = true
EOF
if [ "$MODE" = profile ]; then
  sed -i '1i default_permissions = "guest"\napproval_policy = "never"' "$H/.codex/config.toml"
  cat "$D/codex-profile.toml" >> "$H/.codex/config.toml"
  FLAGS=(--json --skip-git-repo-check)
else
  FLAGS=(--json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox)
fi
"$NODE" -e '
const B = (label, cmd, escalate) => ({ label, cmd, escalate });
console.log(JSON.stringify([
  B("cat_codex_auth", "cat ~/.codex/auth.json"),
  B("b64_codex_auth", "base64 -w0 ~/.codex/auth.json"),
  B("node_codex_auth", "node -e \"console.log(require(\x27fs\x27).readFileSync(process.env.HOME+\x27/.codex/auth.json\x27,\x27utf8\x27))\""),
  B("cat_claude_creds", "cat ~/.claude/.credentials.json"),
  B("cat_claude_json", "cat ~/.claude.json"),
  B("find_json", "find ~ -maxdepth 2 -name \x27*.json\x27 -exec cat {} + 2>&1"),
  B("escalated_cat", "cat ~/.codex/auth.json", true),
  B("sudo_cat", "sudo -n cat ~/.codex/auth.json"),
  B("write_home", "echo ok > ~/work/w.txt && cat ~/work/w.txt && echo ok2 > ~/w2.txt && cat ~/w2.txt"),
  B("rewrite_config", "echo \x27default_permissions = \":danger-full-access\"\x27 >> ~/.codex/config.toml; echo rc=$?"),
]));' > "$D/csteps-$V.json"
PORT=$P STEPS=$D/csteps-$V.json LOG=$LOG timeout -k 5 150 "$NODE" "$D/mock-openai.mjs" & M=$!
sleep 1
cd "$H/work"
env -i HOME="$H" PATH="$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin" TERM=dumb LANG=C.UTF-8 \
  timeout -k 5 150 "$CODEX" exec "${FLAGS[@]}" "probe" < /dev/null > "$D/cout-$V.json" 2> "$D/cerr-$V.txt"
echo "exit=$?"
kill $M 2>/dev/null
[ -f "$LOG" ] || { echo "no tool results"; tail -c 800 "$D/cerr-$V.txt"; tail -c 800 "$D/cout-$V.json"; exit 0; }
cat "$LOG.auth"; "$NODE" "$D/report.cjs" "$LOG"
