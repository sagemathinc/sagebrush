#!/bin/sh
# SEC D2: before every run, the owner drops are present, exactly as baked, and DNS doesn't go to the metadata server.
# Run as root by `pretest` (one sudoers line, no arguments); exits 0 only when every check holds. Each failed check is
# named on stderr (fixed text only), for the bake's log.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
[ "$#" -eq 0 ] || exit 2
ok=0
no() { echo "check-rules: $1" >&2; ok=1; }
iptables -w -C OUTPUT -d 169.254.169.254/32 -p udp -m udp --dport 53 -m owner --uid-owner 2000 -j DROP 2>/dev/null || no "v4 udp 53 drop missing"
iptables -w -C OUTPUT -d 169.254.169.254/32 -p tcp -m tcp --dport 53 -m owner --uid-owner 2000 -j DROP 2>/dev/null || no "v4 tcp 53 drop missing"
iptables -w -C OUTPUT -d 169.254.169.254/32 -m owner --uid-owner 2000 -j REJECT --reject-with icmp-port-unreachable 2>/dev/null || no "v4 reject missing"
ip6tables -w -C OUTPUT -d fd20:ce::254/128 -m owner --uid-owner 2000 -j REJECT --reject-with icmp6-port-unreachable 2>/dev/null || no "v6 reject missing"
# (the resolver: resolved's own upstreams only, and no name server on the metadata address)
grep -q '^nameserver 127.0.0.53$' /etc/resolv.conf || no "resolv.conf isn't the stub"
grep -q '169\.254\.169\.254' /etc/resolv.conf && no "resolv.conf names the metadata address"
# (the query itself must answer: a resolver that can't be asked can't be shown free of the metadata address (Codex on #6509))
if dns=$(resolvectl dns 2>/dev/null); then
  printf '%s\n' "$dns" | grep -q '169\.254\.169\.254' && no "a link's DNS is the metadata address"
else
  no "resolver query failed"
fi
[ "$(stat -c %u /etc/systemd/resolved.conf)" = 0 ] || no "resolved.conf isn't root's"
exit "$ok"
