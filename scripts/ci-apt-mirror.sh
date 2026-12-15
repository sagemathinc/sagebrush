#!/usr/bin/env bash
# On GitHub's hosted Ubuntu runners apt reads its mirrors from
# /etc/apt/apt-mirrors.txt, Azure's mirror first. On Nov 11 neither that
# mirror nor Ubuntu's own archive answered the runners for hours, so CI drops
# Azure's mirror and puts kernel.org's Ubuntu mirror first, with the rest of
# the list behind it. apt still checks every index against Ubuntu's signing keys.
# Where that file doesn't exist (a self-hosted runner, another image), this does nothing.
set -euo pipefail
# Hosted images also carry Microsoft's package source (packages.microsoft.com). Its 403s fail `apt-get update`
# before any job's own step runs (the webkit job, Dec 15 14:11Z and 14:43Z). No CI step installs from it, so
# it's disabled here, by a rename the runner's image restores on the next job.
for ms in /etc/apt/sources.list.d/microsoft-prod.list /etc/apt/sources.list.d/microsoft-prod.sources; do
  if [ -f "$ms" ]; then
    sudo mv "$ms" "$ms.disabled"
    echo "disabled $ms (packages.microsoft.com: no CI step installs from it)"
  fi
done
f=/etc/apt/apt-mirrors.txt
if [ ! -f "$f" ]; then
  echo "no $f: apt mirrors left as they are"
  exit 0
fi
# kernel.org's mirror can be down too (Nov 12). Put it first only if it answers
# now; otherwise leave the runner's list as it is, so apt doesn't spend each
# step waiting on a mirror that is gone.
codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
if ! curl -fsS --connect-timeout 5 --max-time 10 -o /dev/null \
    http://mirrors.edge.kernel.org/ubuntu/dists/$codename/InRelease; then
  echo "kernel.org's Ubuntu mirror doesn't answer: apt mirrors left as they are"
  cat "$f"
  exit 0
fi
rest=$(grep -v -e 'azure\.archive\.ubuntu\.com' -e 'mirrors\.edge\.kernel\.org' "$f" || true)
# Hosted images can give an EC2 mirror priority 1 too. APT spreads downloads
# across equal-priority mirrors, so the checked mirror must rank ahead of it.
printf 'http://mirrors.edge.kernel.org/ubuntu/\tpriority:0\n%s\n' "$rest" | sudo tee "$f" > /dev/null
echo "apt mirrors:"
cat "$f"
