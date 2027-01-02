#!/bin/sh
# The ordinary line (host/install.sh) in real containers, as somebody tries it first (#28333). $1: install.sh with the
# release's keys in it; $2: the release folder.
#   a plain ubuntu, as root: there's no curl, so nothing of ours runs, and nothing changes
#   the same with curl and systemd installed: it says at once, and once, that this is a container; nothing is downloaded
#   an ordinary user in one: the same, without the sentence for root
#   --start-from there, as a container that's kept uses it: Sagebrush is installed and runs
set -eu
I=$(realpath "$1") B=$2 U=ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 bad=0
say() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "FAIL $2"; printf '%s\n' "$3" | tail -n 30; bad=1; fi; }
has() { printf '%s\n' "$1" | grep -q "$2"; }
out=$(docker run --rm "$U" sh -c "curl -fsSL $B/install.sh | sh -s $B; echo \"code \$?\"; ls -A /root" 2>&1) || :
has "$out" "curl: not found" && ! has "$out" sagebrush-host; say $? "a plain ubuntu as root: without curl nothing of ours runs, and nothing is there after" "$out"
docker build -q -t sb-both - >/dev/null <<X
FROM $U
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y curl systemd openssl && useradd -m al
X
see='echo "code $?"; find / -xdev -name "*sagebrush*" ! -path "/proc/*" ! -name install.sh 2>/dev/null; :'
out=$(docker run --rm -v "$I:/install.sh:ro" sb-both sh -c "sh /install.sh $B; $see" 2>&1) || :
has "$out" "code 1" && [ "$(printf '%s\n' "$out" | grep -c 'this is a container')" = 1 ] && has "$out" "also root in here" && has "$out" "https://sagebrush.space/agents/" && ! has "$out" "curl\|systemd\|apt\|sha256 OK"; say $? "ubuntu with curl and systemd, as root: it says it once, and downloads nothing" "$out"
printf '%s\n' "$out"
out=$(docker run --rm --user al -v "$I:/install.sh:ro" sb-both sh -c "sh /install.sh $B; $see" 2>&1) || :
has "$out" "code 1" && has "$out" "this is a container" && ! has "$out" "root in here\|OK"; say $? "an ordinary user in it: the same, and nothing about root" "$out"
out=$(docker run --rm --user al -e HOME=/home/al -w /home/al -v "$I:/install.sh:ro" sb-both sh -c "sh /install.sh $B --start-from /home/al/start.sh; echo \"code \$?\"; /home/al/.sagebrush-host/bin/current upgrade --status" 2>&1) || :
has "$out" "code 0" && has "$out" "signature OK" && has "$out" "^Started: " && has "$out" "under its service"; say $? "--start-from in it: installed, and running" "$out"
exit $bad
