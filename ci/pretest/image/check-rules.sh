#!/bin/sh
# SEC D2: before every run, the owner drops are present, exactly as baked, and DNS doesn't go to the metadata server.
# Run as root by `pretest` (one sudoers line, no arguments); exits 0 only when every check holds.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
[ "$#" -eq 0 ] || exit 2
ok=0
iptables -w -C OUTPUT -d 169.254.169.254/32 -p udp -m udp --dport 53 -m owner --uid-owner 2000 -j DROP 2>/dev/null || ok=1
iptables -w -C OUTPUT -d 169.254.169.254/32 -p tcp -m tcp --dport 53 -m owner --uid-owner 2000 -j DROP 2>/dev/null || ok=1
iptables -w -C OUTPUT -d 169.254.169.254/32 -m owner --uid-owner 2000 -j REJECT --reject-with icmp-port-unreachable 2>/dev/null || ok=1
ip6tables -w -C OUTPUT -d fd20:ce::254/128 -m owner --uid-owner 2000 -j REJECT --reject-with icmp6-port-unreachable 2>/dev/null || ok=1
# (the resolver: resolved's own upstreams only, and no name server on the metadata address)
grep -q '^nameserver 127.0.0.53$' /etc/resolv.conf || ok=1
grep -q '169\.254\.169\.254' /etc/resolv.conf && ok=1
resolvectl dns 2>/dev/null | grep -q '169\.254\.169\.254' && ok=1
[ "$(stat -c %u /etc/systemd/resolved.conf)" = 0 ] || ok=1
exit "$ok"
