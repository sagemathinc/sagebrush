#!/usr/bin/env bash
# On GitHub's hosted Ubuntu runners apt reads its mirrors from
# /etc/apt/apt-mirrors.txt, Azure's mirror first. On Nov 11 neither that
# mirror nor Ubuntu's own archive answered the runners for hours, so CI drops
# Azure's mirror and puts kernel.org's Ubuntu mirror first, with the rest of
# the list behind it. apt still checks every index against Ubuntu's signing keys.
# Where that file doesn't exist (a self-hosted runner, another image), this does nothing.
set -euo pipefail
f=/etc/apt/apt-mirrors.txt
conf=/etc/apt/apt.conf.d/98sb-ci-net
# `ci-apt-mirror.sh --restore` puts back the runner's own mirror list, as it was before this script reordered it, for a
# step whose install failed on the preferred mirror to try again on (kernel.org's mirror answered the probe and then
# timed out mid-install, three trains on Dec 18: webkit 13:3xZ, app + webkit 14:56Z, webkit 15:43Z).
if [ "${1:-}" = --restore ]; then
  if [ -f "$f.orig" ]; then
    sudo cp "$f.orig" "$f"
    echo "apt mirrors restored to the runner's own list:"
    cat "$f"
  else
    echo "no saved mirror list: apt mirrors left as they are"
  fi
  exit 0
fi
# Hosted images also carry Microsoft's package source (packages.microsoft.com). Its 403s fail `apt-get update`
# before any job's own step runs (the webkit job, Dec 15 14:11Z and 14:43Z). No CI step installs from it, so
# it's disabled here, by a rename the runner's image restores on the next job.
for ms in /etc/apt/sources.list.d/microsoft-prod.list /etc/apt/sources.list.d/microsoft-prod.sources; do
  if [ -f "$ms" ]; then
    sudo mv "$ms" "$ms.disabled"
    echo "disabled $ms (packages.microsoft.com: no CI step installs from it)"
  fi
done
if [ ! -f "$f" ]; then
  echo "no $f: apt mirrors left as they are"
  exit 0
fi
# Every apt run after this one, on a hosted runner (the mirror list is its mark): a fetch that stalls gives up after
# 30 s and is retried (moving on to the list's next mirror), and it connects over IPv4 only, since the hosted runners
# have no IPv6 route (each try's first attempt failed "connect (101: Network is unreachable)" before the IPv4 one).
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\nAcquire::ForceIPv4 "true";\n' | sudo tee "$conf" > /dev/null
# (the runner's own list, kept once, for --restore)
[ -f "$f.orig" ] || sudo cp "$f" "$f.orig"
# kernel.org's mirror can be down too (Nov 12), or answer but crawl (Dec 19: 39 kB/s, three app runs in a row stalled
# on it). Put it first only if it serves its whole release file (a few hundred KB) within 10 s at an average of
# 100 kB/s or more, as curl measures it (speed_download, bytes/s); otherwise leave the runner's list as it is, so apt
# doesn't spend each step waiting on a mirror that is gone or slow. (The average is checked after the transfer:
# curl's --speed-limit needs the low speed to last --speed-time seconds, longer than a slow but short transfer takes.)
codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
speed=$(curl -fsS --connect-timeout 5 --max-time 10 -o /dev/null -w '%{speed_download}' \
    http://mirrors.edge.kernel.org/ubuntu/dists/$codename/InRelease) || speed=
if ! awk -v s="$speed" 'BEGIN { exit !(s + 0 >= 100000) }'; then
  echo "kernel.org's Ubuntu mirror doesn't answer, or answers slowly (${speed:-no} bytes/s): apt mirrors left as they are"
  cat "$f"
  exit 0
fi
rest=$(grep -v -e 'azure\.archive\.ubuntu\.com' -e 'mirrors\.edge\.kernel\.org' "$f" || true)
# Hosted images can give an EC2 mirror priority 1 too. APT spreads downloads
# across equal-priority mirrors, so the checked mirror must rank ahead of it.
printf 'http://mirrors.edge.kernel.org/ubuntu/\tpriority:0\n%s\n' "$rest" | sudo tee "$f" > /dev/null
echo "apt mirrors:"
cat "$f"
