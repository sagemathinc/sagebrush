#!/bin/sh
# The image's HEALTHCHECK: the site's sign-in page, from inside the container.  The server answers only requests for its
# own public host (anything else is 421), so the request names it: public_url's host[:port], from config.json.
set -eu
C=/var/lib/sagebrush/site/config.json
field() { sed -n "s/^ *\"$1\": *\"\([^\"]*\)\".*/\1/p" "$C" | head -1; }
url=$(field public_url); listen=$(field listen)
host=${url#*://}; host=${host%%/*}
exec curl -fsS -o /dev/null --max-time 4 -H "Host: $host" "http://127.0.0.1:${listen##*:}/auth/login"
