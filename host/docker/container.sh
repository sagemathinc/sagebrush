#!/bin/sh
# sagebrush-host container, in the container (cli.sh): what is open to agents now, and how the person changes it. It prints no
# whole line to paste: from in here neither where a folder lies outside nor all that docker run was given is known for sure. The
# volumes stay, and in them the chats, the sign-ins and the computer's key, so browsers find it as before; and the container of
# before is kept until the new one runs. Nothing of an agent's has a hand in this: it reads only what root wrote.
set -eu
J=/run/sagebrush/container.json
[ $# = 0 ] || { echo "usage: sagebrush-host container" >&2; exit 2; }
jq -r -f /opt/sagebrush-host/open.jq "$J"
id=$(jq -r '.container | if test("^[0-9a-f]{12}$") then . else "CONTAINER" end' "$J")
word=$(jq -r 'if .network == "open" then "without -e SB_NETWORK=open, to close your network and this computer\u0027s services" else "with -e SB_NETWORK=open, to open your network and this computer\u0027s services (on a rented machine\n       this also opens the address where the cloud hands out its passes)" end' "$J")
cat <<X

To change that, on the computer itself. Chats, sign-ins and what agents installed stay; turns that run now are stopped.
  1. Put this container aside:
       docker stop $id && docker rename $id sagebrush-before
  2. Run the line you started it with once more, with what you want changed:
       $word;
       with a --mount more or less, for another choice of folders.
  3. When the new one runs:  docker rm sagebrush-before
     If it doesn't, take the new one away (docker rm -f and its name), and:  docker start sagebrush-before
X
