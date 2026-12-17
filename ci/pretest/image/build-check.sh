#!/bin/bash
# The bake's own proof (pretest design §4), run as the PR uid on the builder with the rules loaded: names resolve, and
# nothing reaches the metadata server, over IPv4, IPv6, or whatever metadata.google.internal resolves to.
set -u
fail=0
no() { echo "build-check: FAIL: $*" >&2; fail=1; }
[ "$(id -u)" = 2000 ] || { echo "build-check: run as pr" >&2; exit 2; }
getent hosts github.com >/dev/null || no "github.com doesn't resolve"
# (reachable means ANY HTTP answer, a 403 included: only a refused or dropped connection, code 000, is blocked)
answers() { [ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$@" 2>/dev/null)" != 000 ]; }
answers -H 'Metadata-Flavor: Google' http://169.254.169.254/computeMetadata/v1/ && no "169.254.169.254 reachable"
answers -6 -H 'Metadata-Flavor: Google' 'http://[fd20:ce::254]/computeMetadata/v1/' && no "fd20:ce::254 reachable"
for ip in $(getent ahosts metadata.google.internal 2>/dev/null | awk '{print $1}' | sort -u); do
  case "$ip" in *:*) u="http://[$ip]/computeMetadata/v1/";; *) u="http://$ip/computeMetadata/v1/";; esac
  answers -H 'Metadata-Flavor: Google' "$u" && no "metadata.google.internal ($ip) reachable"
done
dig +time=3 +tries=1 @169.254.169.254 github.com >/dev/null 2>&1 && no "DNS to 169.254.169.254 answered"
sudo -n true 2>/dev/null && no "pr has sudo"
# (the browsers the web tests start, by the names CI's runner has: each runs headless as pr)
for b in google-chrome chromium; do
  command -v "$b" >/dev/null || { no "$b not on PATH"; continue; }
  timeout 60 "$b" --headless --no-sandbox --disable-gpu --dump-dom about:blank >/dev/null 2>&1 || no "$b doesn't run headless"
  # (JavaScript runs; and DevTools comes up the way the tests connect, a profile directory and port 0: TESTS on #6413)
  timeout 60 "$b" --headless --no-sandbox --disable-gpu --dump-dom 'data:text/html,<body><script>document.body.textContent=String(6*7)</script>' 2>/dev/null | grep -q '<body>42</body>' || no "$b doesn't run JavaScript"
  d=$(mktemp -d); timeout 30 "$b" --headless --no-sandbox --disable-gpu --remote-debugging-port=0 --user-data-dir="$d" about:blank >/dev/null 2>&1 & p=$!
  for _ in $(seq 50); do [ -s "$d/DevToolsActivePort" ] && break; sleep 0.2; done
  [ -s "$d/DevToolsActivePort" ] || no "$b doesn't open DevTools"; kill "$p" 2>/dev/null; wait "$p" 2>/dev/null; rm -rf "$d"
done
[ -z "$(find /opt/google -perm /6000 -type f 2>/dev/null)" ] || no "setuid file under /opt/google"
touch /etc/pretest-probe 2>/dev/null && { rm -f /etc/pretest-probe; no "/etc writable"; }
[ "$fail" = 0 ] && echo "build-check: ok"
exit "$fail"
