#!/bin/sh
# The image's entrypoint.  `serve` (the default): on a volume without a site, `init` it first, then serve it.  Anything
# else is a sagebrush-server command run as is (backup, restore, check, admin ...: QUICKSTART.md).
#   SB_ADMIN_EMAIL  the first admin's email (default admin@example.com)
#   SB_PUBLIC_URL   the site's URL, as the browser opens it (default http://site.localhost:8787)
#   SB_FILES_URL    the files origin's URL (default http://files.localhost:8788)
#   SB_RELAY=1      the site's own relay for people's hosts is on, for every account (default: off)
#   SB_SIGNUP=1     people can make their own accounts (default: only an admin makes them)
# These are read only by the first start, which writes them into the site's config.json.  The first admin's one-time
# password goes to /var/lib/sagebrush/first-admin.txt (0600), never to the container's log.
set -eu
BIN=/opt/sagebrush/current/bin/sagebrush-server
D=/var/lib/sagebrush
[ "${1:-serve}" = serve ] || exec "$BIN" "$@"
if [ ! -e "$D/site/config.json" ]; then
  if [ -e "$D/site" ] && [ -n "$(ls -A "$D/site")" ]; then
    echo "sagebrush: $D/site exists but has no config.json: an earlier first start failed or a restore is unfinished." >&2
    echo "sagebrush: look at it with 'docker run --rm -it -v VOLUME:$D --entrypoint sh IMAGE'; nothing was changed." >&2
    exit 1
  fi
  rmdir "$D/site" 2> /dev/null || true
  umask 077
  SB_RELAY_FLAG=
  [ "${SB_RELAY:-}" != 1 ] || SB_RELAY_FLAG=--relay
  SB_SIGNUP_FLAG=
  [ "${SB_SIGNUP:-}" != 1 ] || SB_SIGNUP_FLAG=--signup
  if ! "$BIN" init --data "$D/site" --admin-email "${SB_ADMIN_EMAIL:-admin@example.com}" \
      --public-url "${SB_PUBLIC_URL:-http://site.localhost:8787}" --files-url "${SB_FILES_URL:-http://files.localhost:8788}" \
      $SB_RELAY_FLAG $SB_SIGNUP_FLAG --listen 0.0.0.0:8787 --listen-files 0.0.0.0:8788 > "$D/first-admin.txt" 2>&1; then
    grep -v -i 'one-time password' "$D/first-admin.txt" >&2 || true
    rm -f "$D/first-admin.txt"
    exit 1
  fi
  echo "sagebrush: a new site was set up at ${SB_PUBLIC_URL:-http://site.localhost:8787}. Its first admin is ${SB_ADMIN_EMAIL:-admin@example.com}."
  echo "sagebrush: the admin's one-time password is in $D/first-admin.txt (0600, owned by the container's user). Show it with:"
  echo "sagebrush:   docker exec CONTAINER cat $D/first-admin.txt"
  echo "sagebrush: and delete that file once you have signed in: docker exec CONTAINER rm $D/first-admin.txt"
  echo "sagebrush: copy the backup key off this machine too: docker cp CONTAINER:$D/site.backup-key ."
fi
exec "$BIN" serve --data "$D/site"
