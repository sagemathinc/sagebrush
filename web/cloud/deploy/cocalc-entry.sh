#!/bin/bash
# The per-project entry Worker's deploy steps (web/cocalc-entry-worker: worker.mjs, wrangler.jsonc, its assets the
# build's web/dist-cocalc), run by .github/workflows/cloud-entry.yml from the repository's root, one target at a time:
#   dev:  sagebrush-cocalc-entry-dev, the .dev content root's wildcard route (wrangler --env=dev), the DEV Worker token;
#   prod: sagebrush-cocalc-entry, the .com content root's wildcard route (wrangler's top level), the PROD Worker token.
# The Worker's name and its route's zone id are wrangler.jsonc's, read by entry-config.mjs (which refuses a placeholder).
#   cocalc-entry.sh preflight <dev|prod>   the token sees the Worker (it must already exist: the DEV token is scoped to
#                                          named Workers) and the zone's Workers routes, and no other Worker holds the
#                                          route; reads only, per Worker and per zone (no account-wide list, no zone
#                                          lookup by name: the tokens have neither); nothing is changed
#   cocalc-entry.sh deploy <dev|prod>      wrangler deploy (from web/cocalc-entry-worker's lockfile), non-interactive,
#                                          its log scanned for the token before a line is printed
#   cocalc-entry.sh smoke <dev|prod>       the deployed Worker answers as worker.mjs does (no credential)
# What the deploy touches (wrangler 4.155.0, workers_dev and preview_urls false, routes by zone_id, the account given):
# only this Worker's own script endpoints (its service, deployments, assets upload session, versions, script, its
# workers.dev subdomain switch and its routes) and, when the script routes call is refused, the zone's Workers routes;
# the assets themselves go with the session's own upload token.  No Worker is created by the preflight, and no other
# Worker or account setting is read or written.
# The token is read from CLOUDFLARE_API_TOKEN (and the account from CLOUDFLARE_ACCOUNT_ID); it is never printed, and
# never on a command line: curl reads its Authorization header from standard input.
set -uo pipefail
die() { echo "::error::$*"; exit 1; }
STEP=${1:-}; TARGET=${2:-}
case "$TARGET" in
  dev) ENV_ARG=--env=dev; WHO=DEV; SECRET=CF_DEV_WORKER_TOKEN ;;
  prod) ENV_ARG=--env=; WHO=PROD; SECRET=CF_PROD_WORKER_TOKEN ;;
  *) die "usage: cocalc-entry.sh preflight|deploy|smoke dev|prod" ;;
esac
CONF=$(node web/cloud/deploy/entry-config.mjs "$TARGET") || { echo "$CONF"; exit 1; }
read -r WORKER ZONE_ID ZONE <<< "$CONF"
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
okbody() { [ "$1" = 200 ] && [ "$(jq -r .success "$T/body" 2>/dev/null)" = true ]; }

# What the owner does when the token can't see the Worker (the DEV token lists individual Workers)
missing_worker() {
  if [ "$TARGET" = dev ]; then
    echo "The DEV token can't see the Worker $WORKER. Create an empty placeholder Worker with exactly that name in the Cloudflare dashboard, then add it to the $SECRET token's Individual Workers Editor list (it lists only sagebrush-keys-dev and sagebrush-site-dev today). Nothing was deployed."
  else
    echo "The PROD token can't see the Worker $WORKER. Create an empty placeholder Worker with exactly that name in the Cloudflare dashboard, then give the $SECRET token Workers Scripts: Edit on it (if the token lists individual Workers, add it to that list). Nothing was deployed."
  fi
}

preflight() {
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] || die "no token in CLOUDFLARE_API_TOKEN (is the $SECRET secret set in the job's environment?)"
  [[ "${CLOUDFLARE_ACCOUNT_ID:-}" =~ ^[0-9a-f]{32}$ ]] || die "CLOUDFLARE_ACCOUNT_ID isn't an account id (the repository variable). Nothing was deployed."
  local code other
  # (the Worker itself, by name: the deploy updates it and creates nothing)
  code=$(cfget "/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/$WORKER/settings") || die "the Cloudflare API can't be reached. Nothing was deployed."
  okbody "$code" || die "$(missing_worker) (HTTP $code, $(cferrors))"
  echo "preflight ok: the token sees the Worker $WORKER"
  # (the zone's Workers routes, by the zone id in wrangler.jsonc: what the deploy writes the wildcard route into)
  code=$(cfget "/zones/$ZONE_ID/workers/routes") || die "the Cloudflare API can't be reached. Nothing was deployed."
  okbody "$code" || die "The $WHO token can't list the Workers routes of the zone $ZONE ($ZONE_ID): give the $SECRET token Zone / Workers Routes: Edit on $ZONE, and check that zone id in $DIR/wrangler.jsonc. Nothing was deployed. (HTTP $code, $(cferrors))"
  echo "preflight ok: the token lists the Workers routes of $ZONE ($(jq '.result | length' "$T/body") routes)"
  other=$(jq -r --arg p "$PATTERN" --arg w "$WORKER" '[.result[] | select(.pattern == $p and (.script // "") != $w) | (.script // "(none)")] | join(", ")' "$T/body")
  [ -z "$other" ] || die "The route $PATTERN on $ZONE is held by another Worker ($other), not $WORKER. Nothing was deployed."
  echo "preflight ok: the route $PATTERN is free or already $WORKER's"
}

deploy() {
  [ -f web/dist-cocalc/index.html ] || die "no web/dist-cocalc/index.html: the build's assets aren't here"
  [ -x "$DIR/node_modules/.bin/wrangler" ] || die "no wrangler in $DIR/node_modules (npm ci --ignore-scripts there first)"
  local log=$T/deploy.log rc=0
  (cd "$DIR" && CI=true ./node_modules/.bin/wrangler deploy "$ENV_ARG" --message "${DEPLOY_MESSAGE:-cloud-entry}" < /dev/null) > "$log" 2>&1 || rc=$?
  node web/cloud/deploy/scan-log.mjs "$log" || die "the deploy's log was withheld (it held the token)"
  tail -n 40 "$log"
  [ "$rc" = 0 ] || die "wrangler deploy of $WORKER failed (exit $rc)"
}

# smoke: every check passes in one round, or another round after a pause (the route's propagation), up to 12 rounds
# 10 s apart (SMOKE_ROUNDS and SMOKE_PAUSE: the test's, never the workflow's)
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
  for i in $(seq 1 "${SMOKE_ROUNDS:-12}"); do
    # (a project origin: the entry's notebook page with the build's headers; any other name on the zone: the Worker's
    # own 404, no-store; a POST to a project origin: its 405)
    if probe GET "$good" 200 "$ENTRY_META" "^x-frame-options: *DENY *$" &&
      probe GET "https://p-check.$ZONE/" 404 "not found" "^cache-control: *no-store *$" &&
      probe POST "$good" 405 "method not allowed"; then
      echo "smoke passed: $WORKER on $ZONE (round $i)"; return 0
    fi
    [ "$i" = "${SMOKE_ROUNDS:-12}" ] || sleep "${SMOKE_PAUSE:-10}"
  done
  die "smoke failed: $WORKER on $ZONE doesn't answer as worker.mjs does after ${SMOKE_ROUNDS:-12} rounds"
}

case "$STEP" in
  preflight) preflight ;;
  deploy) deploy ;;
  smoke) smoke ;;
  *) die "usage: cocalc-entry.sh preflight|deploy|smoke dev|prod" ;;
esac
