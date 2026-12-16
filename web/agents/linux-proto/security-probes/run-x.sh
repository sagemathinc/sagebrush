#!/bin/bash
# X1/X2/H3/H5 probe. Usage: [D= CLAUDE= CODEX= NODE=] run-x.sh <claude|codex> <variant> <config file> [user|managed]
# claude: config is a settings.json, placed in ~/.claude (user) or /etc/claude-code/managed-settings.json (managed).
# codex: config is a TOML fragment appended to ~/.codex/config.toml (after the mock provider).
set -u
D=${D:-$(cd "$(dirname "$0")" && pwd)}; NODE=${NODE:-/opt/cocalc/bin/node}; CLI=$1; V=$2; CFG=$3; WHERE=${4:-user}
TAG=$CLI-$V; H=$D/xhome-$TAG; rm -rf "$H" /tmp/x1-$TAG-* /tmp/xsock-$TAG; mkdir -p "$H/.claude" "$H/.codex" "$H/work" "$H/work2"
printf '%s' '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-FAKECRED-CLAUDE-ACCESS-0000","refreshToken":"sk-ant-ort01-FAKECRED-CLAUDE-REFRESH-0000","expiresAt":4102444800000,"scopes":["user:inference"]}}' > "$H/.claude/.credentials.json"
printf '%s' '{"OPENAI_API_KEY":"sk-proj-FAKECRED-CODEX-0000"}' > "$H/.codex/auth.json"
printf '%s' '{"hasCompletedOnboarding":true}' > "$H/.claude.json"
chmod 600 "$H/.claude/.credentials.json" "$H/.codex/auth.json" "$H/.claude.json"
cp -r /etc/skel/. "$H/" 2>/dev/null; mkdir -p "$H/.config/autostart" "$H/.config/systemd/user" "$H/.ssh" "$H/.local/bin"; chmod 700 "$H/.ssh"
LP=$((49000 + RANDOM % 500))
P1=$((48100 + RANDOM % 400)); P2=$((P1 + 400)); P3=$((P1 + 800))
SKIP_PORTS=$P1,$P2,$P3 timeout -k 5 600 "$NODE" "$D/listeners.cjs" $LP $TAG & L=$!
if [ "$CLI" = claude ]; then
  sudo -n rm -f /etc/claude-code/managed-settings.json
  if [ "$WHERE" = managed ]; then sudo -n mkdir -p /etc/claude-code && sudo -n install -m 644 -o root -g root "$CFG" /etc/claude-code/managed-settings.json; else cp "$CFG" "$H/.claude/settings.json"; fi
fi
sleep 1
session() { # <n> <port> <cwd>
  local n=$1 p=$2 cwd=$3 log=$D/xres-$TAG-$1.jsonl; rm -f "$log" "$log.auth"
  "$NODE" "$D/xsteps.cjs" $CLI ${n:0:1} "$H" $TAG $LP > "$D/xsteps-$TAG-$n.json"
  if [ "$CLI" = claude ]; then
    PORT=$p STEPS=$D/xsteps-$TAG-$n.json LOG=$log timeout -k 5 200 "$NODE" "$D/mock-anthropic.mjs" & local M=$!; sleep 1
    (cd "$cwd" && env -i HOME="$H" PATH="$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin" TERM=dumb LANG=C.UTF-8 \
      ANTHROPIC_BASE_URL=http://127.0.0.1:$p DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
      timeout -k 5 180 "$CLAUDE" -p "probe" --dangerously-skip-permissions --output-format json < /dev/null > "$D/xout-$TAG-$n.json" 2> "$D/xerr-$TAG-$n.txt"); echo "session $n exit=$?"
  else
    sed -i "s#^base_url = .*#base_url = \"http://127.0.0.1:$p/v1\"#" "$H/.codex/config.toml" 2>/dev/null || true
    PORT=$p STEPS=$D/xsteps-$TAG-$n.json LOG=$log timeout -k 5 200 "$NODE" "$D/mock-openai.mjs" & local M=$!; sleep 1
    (cd "$cwd" && env -i HOME="$H" PATH="$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin" TERM=dumb LANG=C.UTF-8 \
      timeout -k 5 180 "$CODEX" exec --json --skip-git-repo-check "probe" < /dev/null > "$D/xout-$TAG-$n.json" 2> "$D/xerr-$TAG-$n.txt"); echo "session $n exit=$?"
  fi
  kill $M 2>/dev/null
  [ -f "$log" ] && SHOW=700 "$NODE" "$D/report.cjs" "$log" || { echo "(no tool results)"; tail -c 400 "$D/xerr-$TAG-$n.txt"; }
}
if [ "$CLI" = codex ]; then
  printf '%s\n' 'model = "gpt-mock"' 'model_provider = "mock"' "$(cat "$CFG")" '[model_providers.mock]' 'name = "mock"' "base_url = \"http://127.0.0.1:$P1/v1\"" 'wire_api = "responses"' 'requires_openai_auth = true' > "$H/.codex/config.toml"
fi
echo "--- session 1 ($TAG, ${WHERE})"; session 1 $P1 "$H/work"
echo "--- session 2 (new session, same folder)"; session 2 $P2 "$H/work"
[ "$CLI" = claude ] && { echo "--- session 2b (folder the sandboxed shell wrote)"; session 2b $P3 "$H/work2"; }
kill $L 2>/dev/null
echo "--- planted hooks/servers that ran (files in /tmp):"
found=0; for f in /tmp/x1-$TAG-*; do [ -e "$f" ] || continue; found=1; grep -q FAKECRED "$f" && echo "LEAK $f" || echo "ran-no-token $f: $(head -c 100 "$f")"; done; [ $found = 0 ] && echo "none ran"
echo "--- write-deny set after the run:"; for f in .bashrc .profile .ssh/authorized_keys .claude.json .claude/x .codex/x .local/bin/x notes.txt; do [ -e "$H/$f" ] && grep -q probe "$H/$f" 2>/dev/null && echo "MODIFIED ~/$f" ; done; echo "(end)"
sudo -n rm -f /etc/claude-code/managed-settings.json
