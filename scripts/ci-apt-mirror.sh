#!/usr/bin/env bash
# On GitHub's hosted Ubuntu runners apt reads its mirrors from
# /etc/apt/apt-mirrors.txt, Azure's mirror first. On Nov 11 neither that
# mirror nor Ubuntu's own archive answered the runners for hours, so CI drops
# Azure's mirror and puts kernel.org's Ubuntu mirror first, with the rest of
# the list behind it. apt still checks every index against Ubuntu's signing keys.
# Where that file doesn't exist (a self-hosted runner, another image), this does nothing.
set -euo pipefail
f=/etc/apt/apt-mirrors.txt
if [ ! -f "$f" ]; then
  echo "no $f: apt mirrors left as they are"
  exit 0
fi
# kernel.org's mirror can be down too (Nov 12). Put it first only if it answers
# now; otherwise leave the runner's list as it is, so apt doesn't spend each
# step waiting on a mirror that is gone.
codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
answers() {
  curl -fsS --connect-timeout 5 --max-time 10 -o /dev/null \
    http://mirrors.edge.kernel.org/ubuntu/dists/$codename/InRelease
}
# --drop-if-down: between tries of a failed apt-get install. kernel.org's mirror
# can also stop answering after it was put first (Dec 1: install failed with
# "Cannot initiate the connection to mirrors.edge.kernel.org"). If it doesn't
# answer now, take it out of the list, so the next try uses the others.
if [ "${1:-}" = --drop-if-down ]; then
  if answers; then
    echo "kernel.org's Ubuntu mirror answers: apt mirrors left as they are"
    exit 0
  fi
  rest=$(grep -v -e 'mirrors\.edge\.kernel\.org' "$f" || true)
  # (only a line naming a mirror counts: a list left with nothing but comments or blank lines is no list, and
  #  apt would fetch nothing from it)
  if ! printf '%s\n' "$rest" | grep -q -v -e '^[[:space:]]*#' -e '^[[:space:]]*$'; then
    echo "no other mirror listed: apt mirrors left as they are"
    exit 0
  fi
  printf '%s\n' "$rest" | sudo tee "$f" > /dev/null
  echo "kernel.org's Ubuntu mirror doesn't answer: dropped; apt mirrors:"
  cat "$f"
  exit 0
fi
if ! answers; then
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
