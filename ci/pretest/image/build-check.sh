#!/bin/bash
# The bake's own proof (pretest design §4), run as the PR uid on the builder with the rules loaded: names resolve, and
# nothing reaches the metadata server, over IPv4, IPv6, or whatever metadata.google.internal resolves to.
set -u
fail=0
no() { echo "build-check: FAIL: $*" >&2; fail=1; }
[ "$(id -u)" = 2000 ] || { echo "build-check: run as pr" >&2; exit 2; }
getent hosts github.com >/dev/null || no "github.com doesn't resolve"
curl -fsS --max-time 5 -H 'Metadata-Flavor: Google' http://169.254.169.254/computeMetadata/v1/ >/dev/null 2>&1 && no "169.254.169.254 reachable"
curl -6 -fsS --max-time 5 -H 'Metadata-Flavor: Google' 'http://[fd20:ce::254]/computeMetadata/v1/' >/dev/null 2>&1 && no "fd20:ce::254 reachable"
for ip in $(getent ahosts metadata.google.internal 2>/dev/null | awk '{print $1}' | sort -u); do
  curl -fsS --max-time 5 -H 'Metadata-Flavor: Google' "http://$ip/computeMetadata/v1/" >/dev/null 2>&1 && no "metadata.google.internal ($ip) reachable"
done
dig +time=3 +tries=1 @169.254.169.254 github.com >/dev/null 2>&1 && no "DNS to 169.254.169.254 answered"
sudo -n true 2>/dev/null && no "pr has sudo"
touch /etc/pretest-probe 2>/dev/null && { rm -f /etc/pretest-probe; no "/etc writable"; }
[ "$fail" = 0 ] && echo "build-check: ok"
exit "$fail"
