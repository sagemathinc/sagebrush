#!/bin/sh
# The first trial of Sagebrush in Docker on a real Mac (docs/docker.md), by somebody with Docker Desktop, in one line:
#   curl -fsSL https://raw.githubusercontent.com/sagemathinc/sagebrush/COMMIT/host/test/docker/mac-trial.sh | sh -s COMMIT
# It builds the image, starts it without a sign-in, and looks at what it can reach.
# It makes one folder, ~/sagebrush-mac-trial, and in Docker two containers, their volumes and an image, all named sbtrial. It
# reads no other file of the person's, needs no password, and sends nothing: what it found is in report.txt there, for the
# person to look at. The few lines that decide are printed at the end, to copy: fixed words alone, no name, address or folder.
# Then it offers to remove all of that. The steps:
#   1. builds the image from COMMIT's files and the published programs (their sums by the release's list, over HTTPS);
#   2. asks by itself: whose files are whose, what's reached with the network closed and open, a stop, a change, the speed;
# No sign-in of anybody is used, and no account on the site. A real turn on a Mac is a trial of its own, later.
set -eu
# (read whole before it begins: it comes through a pipe)
main() {
COMMIT=${1:-} N=sbtrial T=$HOME/sagebrush-mac-trial RELEASE=https://get.sagebrush.space/host/dev
say() { printf '%s\n' "$*"; }
die() { say "STOPPED: $*" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || [ -n "${SB_TRIAL_ANYWHERE:-}" ] || die "this is for a Mac"
printf '%s' "$COMMIT" | grep -qxE '[0-9a-f]{40}' || die "the commit's whole number goes at the end of the line"
docker info >/dev/null 2>&1 || die "Docker doesn't answer. Open Docker Desktop, wait until it says that it runs, and run the same line again."
[ ! -e "$T" ] || die "$T is there already. Move it away, or delete it if it's from an earlier trial."
[ -z "$(docker ps -aq --filter "name=^$N")" ] || die "containers of an earlier trial are there: docker rm -f $N $N-2"
case $(uname -m) in arm64 | aarch64) docker_arch=arm64 ours=linux-arm64 ;; *) docker_arch=amd64 ours=linux-x64 ;; esac
mkdir -p "$T/proj" "$T/beside" "$T/build/programs/$docker_arch"
say "a secret" >"$T/beside/secret.txt"
R=$T/report.txt
# (the report says neither the person's name nor their home folder)
note() { printf '%s\n' "$*" | sed "s#$HOME#~#g; s#$(id -un)#USER#g" | tee -a "$R"; }
# (the loops first, and then one call to each listener, which ends with its first: nothing stays behind on the Mac)
quit() { [ -n "$servers" ] || return 0; kill $servers 2>/dev/null || :; servers=''; curl -s -m 2 http://127.0.0.1:18080/ >/dev/null 2>&1 || :; [ -z "$lan" ] || curl -s -m 2 "http://$lan:18081/" >/dev/null 2>&1 || :; }
servers='' lan=''; trap quit EXIT; trap 'exit 130' INT TERM HUP

# (for the lines to copy: of what was found, one of a few fixed words, whatever else it says)
short=''
brief() { short="$short  $*
"; }
word() { w=$(printf '%s\n' "$1" | sed -n "s/.*\"$2\": \"\([a-z]*\) .*/\1/p"); case $w in open | closed) echo "$w" ;; *) echo "NOT ASKED" ;; esac; }
found() {
  brief "$1, this Mac's services: $(word "$2" 'a service of the Mac (host.docker.internal)')"
  if [ -n "$lan" ]; then brief "$1, this Mac's address at home: $(word "$2" 'a service at the address of the Mac')"; else brief "$1, this Mac's address at home: none found"; fi
  brief "$1, the internet: $(word "$2" 'the internet')"
  case $2 in *'"paths": {}'*) w="NOT ASKED" ;; *'"paths": {'*) w=$(printf '%s\n' "$2" | sed 's/.*"paths": {\([^}]*\)}.*/\1/'); case $w in *': true'*) w="SOMETHING SHOWED UP" ;; *': false'*) w=none ;; *) w="NOT ASKED" ;; esac ;; *) w="NOT ASKED" ;; esac
  brief "$1, folders of this Mac that weren't shared: $w"
}

say "1 of 2: building the image (the longest part: Docker downloads Debian's packages)"
for f in Dockerfile start.sh entrypoint.sh cli.sh container.sh no-root.sh open.jq sudo-calls.jq; do curl -fsSL -o "$T/build/$f" "https://raw.githubusercontent.com/sagemathinc/sagebrush/$COMMIT/host/docker/$f" || die "couldn't download $f"; done
for f in probe.py mac-inside.py; do curl -fsSL -o "$T/proj/$f" "https://raw.githubusercontent.com/sagemathinc/sagebrush/$COMMIT/host/test/docker/$f" || die "couldn't download $f"; done
curl -fsSL -o "$T/build/manifest.json" "$RELEASE/manifest.json"
entry=$(tr -d ' \n' <"$T/build/manifest.json" | sed -n "s/.*\"$ours\":{\([^}]*\)}.*/\1/p")
name=$(printf '%s' "$entry" | sed -n 's/.*"name":"\([A-Za-z0-9.-]*\)".*/\1/p') want=$(printf '%s' "$entry" | sed -n 's/.*"sha256":"\([0-9a-f]*\)".*/\1/p')
[ -n "$name" ] && [ -n "$want" ] || die "the release's list isn't as expected"
P=$T/build/programs/$docker_arch/sagebrush-host
curl -fL --progress-bar -o "$P" "$RELEASE/$name"
[ "$({ shasum -a 256 "$P" 2>/dev/null || sha256sum "$P"; } | cut -d' ' -f1)" = "$want" ] || die "the program isn't the one the release names"
printf '%s\ndev\n' "$RELEASE" >"$T/build/programs/release"
t=$(date +%s)
docker build -t $N "$T/build" >"$T/build.log" 2>&1 || { tail -n 20 "$T/build.log"; die "the image couldn't be built (all of it: $T/build.log)"; }

note "SAGEBRUSH IN DOCKER, A MAC'S TRIAL, commit $COMMIT, $name"
note "computer: $(sw_vers -productVersion 2>/dev/null || uname -r), $(uname -m)"
note "docker: $(docker version --format '{{.Server.Platform.Name}}, engine {{.Server.Version}}, Linux {{.Server.KernelVersion}}')"
note "image: built in $(($(date +%s) - t)) s, $(docker image inspect -f '{{.Size}}' $N) bytes"

say "2 of 2: asking by itself (about a minute or two)"
# (two services of the Mac's own for the time of the trial: one on its loopback, one on its address at home)
serve() { while :; do printf 'HTTP/1.0 200 OK\r\n\r\nMAC' | nc -l "$1" "$2" >/dev/null 2>&1 || sleep 1; done; }
lan=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || :)
serve 127.0.0.1 18080 & servers="$servers $!"
[ -z "$lan" ] || { serve "$lan" 18081 & servers="$servers $!"; }
ask="{\"tcp\": {\"a service of the Mac (host.docker.internal)\": [\"host.docker.internal\", 18080], \"a service at the address of the Mac\": [\"${lan:-127.0.0.1}\", 18081], \"the gateway\": [\"gateway.docker.internal\", 18080], \"the internet\": [\"example.com\", 80]}, \"names\": [\"github.com\"], \"paths\": [\"$T/beside\", \"$HOME/Desktop\", \"/host_mnt\", \"/run/host_mark\", \"/var/run/docker.sock\"]}"
start() { docker run -d --name "$1" --cap-add NET_ADMIN --security-opt no-new-privileges -v $N-home:/home/agent -v $N-own:/var/lib/sagebrush --mount type=bind,src="$T/proj",dst="${3:-$T/proj}" $2 $N --name "trial in Docker" --direct off >/dev/null; }
ready() { i=0; until docker exec "$1" test -e /run/sagebrush/container.json 2>/dev/null; do i=$((i + 1)); [ $i -lt 60 ] || return 1; docker logs "$1" 2>&1 | grep -q "NOT STARTED" && return 1; sleep 0.5; done; }
inside() { docker exec -u agent "$@"; }
if start $N '' && ready $N; then note "closed network: starts"; brief "closed network: starts"; else brief "closed network: DOESN'T START"; note "closed network: DOESN'T START: $(docker logs $N 2>&1 | tail -n 5)"; fi
saw=$(inside $N python3 -I "$T/proj/probe.py" "$ask" 2>&1) || :
note "as agents see it, closed: $saw"; found closed "$saw"
( i=0; until [ -e "$T/proj/now-the-mac" ] || [ $i -gt 300 ]; do i=$((i + 1)); sleep 0.2; done; sleep 1; say hi >"$T/proj/inside/from-the-mac" ) &
note "the folder, from inside:"
saw=$(inside $N python3 -I "$T/proj/mac-inside.py" "$T/proj" /home/agent 2>&1) || :
note "$saw"; brief "the folder: $(printf '%s\n' "$saw" | grep -c ': NO (' || :) of $(printf '%s\n' "$saw" | grep -c ': ' || :) questions failed"
if [ -O "$T/proj/inside/made-inside" ]; then brief "a file made inside is yours: yes"; else brief "a file made inside is yours: NO"; fi
note "a file made inside, as the Mac sees it: $(ls -ln "$T/proj/inside/made-inside" 2>&1 | cut -c1-40), and I am $(id -u):$(id -g)"
t=$(date +%s); docker stop $N >/dev/null; note "docker stop: $(($(date +%s) - t)) s, exit $(docker inspect -f '{{.State.ExitCode}}' $N)"
docker rm -f $N >/dev/null
if start $N-2 "-e SB_NETWORK=open" /shared/proj && ready $N-2; then note "open network: starts"; brief "open network: starts"; else brief "open network: DOESN'T START"; note "open network: DOESN'T START: $(docker logs $N-2 2>&1 | tail -n 5)"; fi
saw=$(inside $N-2 python3 -I /shared/proj/probe.py "$ask" 2>&1) || :
note "as agents see it, open: $saw"; found open "$saw"
saw=$(docker exec $N-2 sagebrush-host container 2>&1) || :
note "what it says of itself: $saw"
# (a folder under another name inside: is it known which one of the Mac's it is?)
case $saw in *"/shared/proj, which is $T/proj on this computer's disk"*) brief "it knows which folder of the Mac is which: yes" ;; *) brief "it knows which folder of the Mac is which: NO" ;; esac
docker rm -f $N-2 >/dev/null

quit
say
say "Done. Copy these lines into the chat:"
say
say "Sagebrush in Docker on a Mac, $(uname -m):"
printf '%s' "$short"
say
say "All it found is in $R, which stays on this Mac."
printf 'Take the containers, their volumes and the image away now? The report stays. [y/N] '
a=''; if ( : </dev/tty ) 2>/dev/null; then read -r a </dev/tty || :; fi
case $a in y | Y | yes)
  docker rm -f $N $N-2 >/dev/null 2>&1 || :; docker volume rm $N-home $N-own >/dev/null 2>&1 || :; docker image rm $N >/dev/null 2>&1 || :
  rm -rf "$T/build" "$T/build.log" "$T/proj" "$T/beside"; say "Gone." ;;
*) say "To take them away later: docker rm -f $N; docker volume rm $N-home $N-own; docker image rm $N; rm -r $T" ;;
esac
}
main "$@"
