#!/bin/bash
# The per-project entry Worker's deploy steps (web/cocalc-entry-worker: worker.mjs, wrangler.jsonc, its assets the
# build's web/dist-cocalc), run by .github/workflows/cloud-entry.yml from the repository's root, one target at a time:
#   dev:  sagebrush-cocalc-entry-dev on *.sagebrushusercontent.dev/* (wrangler --env dev), the DEV Worker token;
#   prod: sagebrush-cocalc-entry on *.sagebrushusercontent.com/* (wrangler's top level), the PROD Worker token.
#   cocalc-entry.sh preflight <dev|prod>   the token sees the account's Workers, the zone and the zone's Workers routes,
#                                          and no other Worker holds the route; nothing is changed
#   cocalc-entry.sh deploy <dev|prod>      wrangler deploy (from web/cocalc-entry-worker's lockfile), its log scanned
#                                          for the token before a line is printed
#   cocalc-entry.sh smoke <dev|prod>       the deployed Worker answers as worker.mjs does (no credential)
# The token is read from CLOUDFLARE_API_TOKEN (and the account from CLOUDFLARE_ACCOUNT_ID); it is never printed, and
# never on a command line: curl reads its Authorization header from standard input.
set -uo pipefail
die() { echo "::error::$*"; exit 1; }
STEP=${1:-}; TARGET=${2:-}
case "$TARGET" in
  dev) ZONE=sagebrushusercontent.dev; WORKER=sagebrush-cocalc-entry-dev; ENV_ARG=--env=dev ;;
  prod) ZONE=sagebrushusercontent.com; WORKER=sagebrush-cocalc-entry; ENV_ARG=--env= ;;
  *) die "usage: cocalc-entry.sh preflight|deploy|smoke dev|prod" ;;
esac
PATTERN="*.$ZONE/*"
DIR=web/cocalc-entry-worker
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

# GET a Cloudflare API path with the token; the body in $T/body, the HTTP status echoed
cfget() {
  printf 'Authorization: Bearer %s\n' "$CLOUDFLARE_API_TOKEN" | curl -sS --max-time 30 -H @- -o "$T/body" -w '%{http_code}' "https://api.cloudflare.com/client/v4$1"
}
# Cloudflare's own errors from the last answer (codes and messages: no credential in them)
cferrors() { jq -c '[.errors[]? | {code, message}]' "$T/body" 2>/dev/null || head -c 200 "$T/body"; }

preflight() {
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] || die "no token in CLOUDFLARE_API_TOKEN (is the job's environment's secret set?)"
  [[ "${CLOUDFLARE_ACCOUNT_ID:-}" =~ ^[0-9a-f]{32}$ ]] || die "CLOUDFLARE_ACCOUNT_ID isn't an account id (the repository variable)"
  local code id n other
  # (the account's Workers: what deploying the script needs, Workers Scripts)
  code=$(cfget "/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts") || die "the Cloudflare API can't be reached"
  [ "$code" = 200 ] && [ "$(jq -r .success "$T/body")" = true ] || die "preflight: the token can't list the account's Workers (HTTP $code, $(cferrors)): it needs Account / Workers Scripts: Edit. Nothing was deployed."
  echo "preflight ok: the token sees the account's Workers"
  # (the zone, by name: what wrangler looks up for the route's zone_name)
  code=$(cfget "/zones?name=$ZONE") || die "the Cloudflare API can't be reached"
  [ "$code" = 200 ] && [ "$(jq -r .success "$T/body")" = true ] || die "preflight: the zone lookup for $ZONE failed (HTTP $code, $(cferrors)). Nothing was deployed."
  n=$(jq '.result | length' "$T/body")
  [ "$n" = 1 ] || die "preflight: the token can't see the zone $ZONE ($n zones by that name): it needs a permission on that zone (Zone / Workers Routes: Edit). Nothing was deployed."
  id=$(jq -r '.result[0].id' "$T/body")
  [[ "$id" =~ ^[0-9a-f]{32}$ ]] || die "preflight: the zone $ZONE has no usable id. Nothing was deployed."
  echo "preflight ok: the token sees the zone $ZONE"
  # (the zone's Workers routes: what the deploy writes the wildcard route into)
  code=$(cfget "/zones/$id/workers/routes") || die "the Cloudflare API can't be reached"
  [ "$code" = 200 ] && [ "$(jq -r .success "$T/body")" = true ] || die "preflight: the token can't list the Workers routes of $ZONE (HTTP $code, $(cferrors)): it needs Zone / Workers Routes: Edit on $ZONE. Nothing was deployed."
  echo "preflight ok: the token lists the Workers routes of $ZONE ($(jq '.result | length' "$T/body") routes)"
  other=$(jq -r --arg p "$PATTERN" --arg w "$WORKER" '[.result[] | select(.pattern == $p and (.script // "") != $w) | (.script // "(none)")] | join(", ")' "$T/body")
  [ -z "$other" ] || die "preflight: the route $PATTERN on $ZONE is held by another Worker ($other), not $WORKER. Nothing was deployed."
  echo "preflight ok: the route $PATTERN is free or already $WORKER's"
}

deploy() {
  [ -f web/dist-cocalc/index.html ] || die "no web/dist-cocalc/index.html: the build's assets aren't here"
  [ -x "$DIR/node_modules/.bin/wrangler" ] || die "no wrangler in $DIR/node_modules (npm ci --ignore-scripts there first)"
  local log=$T/deploy.log rc=0
  (cd "$DIR" && ./node_modules/.bin/wrangler deploy "$ENV_ARG" --message "${DEPLOY_MESSAGE:-cloud-entry}" < /dev/null) > "$log" 2>&1 || rc=$?
  node web/cloud/deploy/scan-log.mjs "$log" || die "the deploy's log was withheld (it held the token)"
  tail -n 40 "$log"
  [ "$rc" = 0 ] || die "wrangler deploy of $WORKER failed (exit $rc)"
}

# smoke: every check passes in one round, or another round after a pause (the route's propagation), up to 12 rounds
K=smokecheckaaaaaaaaaaaaaaaa
ENTRY_META='<meta name="sagebrush-entry" content="cocalc">'
probe() { # <method> <url> <status> <text the body must contain> [<header line the answer must have, a regex>]
  local code
  code=$(curl -sS --max-time 20 -X "$1" -D "$T/h" -o "$T/b" -w '%{http_code}' "$2" 2>/dev/null) || code=000
  if [ "$code" = "$3" ] && grep -qF -- "$4" "$T/b" && { [ -z "${5:-}" ] || tr -d '\r' < "$T/h" | grep -qiE -- "$5"; }; then echo "smoke ok: $1 $2 $code"; return 0; fi
  echo "smoke not yet: $1 $2 answered $code, wanted $3 with \"$4\"${5:+ and a header $5}: $(head -c 120 "$T/b" | tr '\n' ' ')"
  return 1
}
smoke() {
  local good=https://p-$K.$ZONE/ i
  [[ "p-$K.$ZONE" =~ ^p-[a-z2-7]{26}\.sagebrushusercontent\.(com|dev)$ ]] || die "the smoke's project host isn't one worker.mjs serves"
  for i in $(seq 1 12); do
    # (a project origin: the entry's notebook page with the build's headers; any other name on the zone: the Worker's
    # own 404, no-store; a POST to a project origin: its 405)
    if probe GET "$good" 200 "$ENTRY_META" "^x-frame-options: *DENY *$" &&
      probe GET "https://p-check.$ZONE/" 404 "not found" "^cache-control: *no-store *$" &&
      probe POST "$good" 405 "method not allowed"; then
      echo "smoke passed: $WORKER on $ZONE (round $i)"; return 0
    fi
    sleep 10
  done
  die "smoke failed: $WORKER on $ZONE doesn't answer as worker.mjs does after 12 rounds"
}

case "$STEP" in
  preflight) preflight ;;
  deploy) deploy ;;
  smoke) smoke ;;
  *) die "usage: cocalc-entry.sh preflight|deploy|smoke dev|prod" ;;
esac
