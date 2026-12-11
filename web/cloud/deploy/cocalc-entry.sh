#!/bin/bash
# The per-project entry Worker's deploy steps (web/cocalc-entry-worker: worker.mjs, wrangler.jsonc, its assets the
# build's web/dist-cocalc), run by .github/workflows/cloud-entry.yml from the repository's root, one target at a time:
#   dev:  sagebrush-cocalc-entry-dev, the .dev content root's wildcard route (wrangler --env=dev), the DEV Worker token;
#   prod: sagebrush-cocalc-entry, the .com content root's wildcard route (wrangler's top level), the PROD Worker token.
# The Worker's name and its route's zone id are wrangler.jsonc's, read by entry-config.mjs (which refuses a placeholder).
# For dev, both preflight and deploy first require SB_DEV_BAY_URL (the repository variable, passed to wrangler as
# --var SB_BAY_URL:<it>) to be an https origin unlike prod's.
# PROD is held, before any call, while entry-config.mjs's PROD_PATTERN_CHOSEN is false (the hosts pattern for the app
# page's connect-src is William's choice, B v4.7 delta D1r); and the built policies are checked (prod: exactly D1r's)
# before any call, in both the preflight and the deploy.
#   cocalc-entry.sh preflight <dev|prod>   the token sees the Worker (it must already exist: the DEV token is scoped to
#                                          named Workers) and its service, and the zone's Workers routes, and no route
#                                          but the Worker's own would serve its hosts, and no custom domain nor other
#                                          route is attached to the Worker; for a Worker last deployed from
#                                          the dashboard, every read wrangler makes to compare its dashboard config;
#                                          reads only, per Worker and per zone (no zone lookup by name: the tokens
#                                          can't), save that one listing of the account's custom domains for this
#                                          Worker, which wrangler itself makes; nothing is changed
#   cocalc-entry.sh deploy <dev|prod>      the built policies checked for the target (prod: exactly D1r's),
#                                          then wrangler deploy (from web/cocalc-entry-worker's lockfile), non-interactive,
#                                          its log scanned for the token before a line is printed; then the route must
#                                          be this Worker's (a read can't prove a route write in the preflight)
#   cocalc-entry.sh smoke <dev|prod>       the deployed Worker serves this run's build (version.json names GITHUB_SHA)
#                                          and answers as worker.mjs does (no credential): the page, the 404, the 405,
#                                          and /__sb/renew refused without its exact Origin and X-Sagebrush: 1
# What the deploy touches (wrangler 4.155.0, workers_dev and preview_urls false, routes by zone_id, the account given):
# only this Worker's own script endpoints (its service, deployments, assets upload session, versions, script, its
# workers.dev subdomain switch and its routes) and, when the script routes call is refused, the zone's Workers routes;
# the assets themselves go with the session's own upload token.  For a Worker last deployed from the dashboard,
# wrangler first reads that config to compare (its bindings, routes, subdomain, schedules, service environment, and
# the account's custom domains filtered to this Worker); a refusal of any of those stops wrangler before it uploads,
# so the preflight makes the same reads first.  No Worker is created by the preflight, and no other Worker or account
# setting is written.  The preflight requires the Worker to exist already: the DEV token is per-Worker and can't create
# one, and for PROD the owner creates sagebrush-cocalc-entry once as an empty placeholder, as for dev.  The deploy step
# doesn't promise update-only: a Worker deleted after the preflight would be recreated by wrangler itself where the
# token can create Workers (the PROD token's account-wide Workers Scripts: Edit can; the DEV token can't, and its
# wrangler fails).  That outcome is still this Worker's name serving this commit, which the route check and the smoke
# prove.
# When wrangler fails after its upload began, a new version may already be live (on a route that is already this
# Worker's), and the deploy step says so; a route list the deploy step can't read (429, 5xx, no answer) is reported as
# unverified, route ownership and serving status unknown, never as a missing scope.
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

# a refusal that isn't about scope (a rate limit, Cloudflare's own trouble): no owner's step, try again
transient() { [ "$1" = 429 ] || [ "${1:0:1}" = 5 ] || [ "$1" = 000 ]; }
# the zone's Workers routes, checked by entry-config.mjs (routeProblems); $1 is --deployed after the deploy
# exit 1: a route problem or a refused read (a scope); exit 2: no verdict (no answer, a rate limit, Cloudflare's trouble)
routes_check() {
  local code
  code=$(cfget "/zones/$ZONE_ID/workers/routes") || { echo "couldn't verify the route (HTTP 000: the Cloudflare API can't be reached)"; return 2; }
  ! transient "$code" || { echo "couldn't verify the route (HTTP $code, $(cferrors))"; return 2; }
  okbody "$code" || { echo "the $WHO token can't list the Workers routes of the zone $ZONE ($ZONE_ID) (HTTP $code, $(cferrors))"; return 1; }
  node web/cloud/deploy/entry-config.mjs routes "$TARGET" "$T/body" "$@"
}

# dev's bay: the repository variable SB_DEV_BAY_URL (in the job's env), an https origin unlike prod's (entry-config.mjs
# devBayProblem; never in wrangler.jsonc); prod's is wrangler.jsonc's reviewed constant
dev_bay() { [ "$TARGET" != dev ] || node web/cloud/deploy/entry-config.mjs dev-bay || exit 1; }

# the PROD gate (entry-config.mjs PROD_PATTERN_CHOSEN): held, prod stops here, before any call
d1_gate() { node web/cloud/deploy/entry-config.mjs gate "$TARGET" || exit 1; }

# the built policies (web/dist-cocalc/_headers, the job's artifact) for the target, before any Cloudflare API call: PROD's
# app page exactly entry-config.mjs's PROD_CONNECT_PATTERNS, every other rule within them (B v4.7 delta D1r §1 D1.2 (4))
csp_guard() { node web/cloud/deploy/entry-config.mjs csp "$TARGET" web/dist-cocalc/_headers || exit 1; }

preflight() {
  d1_gate
  csp_guard
  dev_bay
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] || die "no token in CLOUDFLARE_API_TOKEN (is the $SECRET secret set in the job's environment?)"
  [[ "${CLOUDFLARE_ACCOUNT_ID:-}" =~ ^[0-9a-f]{32}$ ]] || die "CLOUDFLARE_ACCOUNT_ID isn't an account id (the repository variable). Nothing was deployed."
  local code why env from u A=/accounts/$CLOUDFLARE_ACCOUNT_ID/workers
  # (the Worker itself, by name: it must already exist; the preflight creates nothing)
  code=$(cfget "$A/scripts/$WORKER/settings") || die "the Cloudflare API can't be reached. Nothing was deployed."
  ! transient "$code" || die "Cloudflare answered HTTP $code reading the Worker $WORKER (a rate limit or Cloudflare's own trouble, not a scope): try again later. Nothing was deployed. ($(cferrors))"
  okbody "$code" || die "$(missing_worker) (HTTP $code, $(cferrors))"
  echo "preflight ok: the token sees the Worker $WORKER"
  # (the Worker's service, as wrangler 4.155.0 reads it before an upload. A Worker last deployed from the dashboard (the
  # placeholder) makes wrangler read its dashboard config to compare (download-worker-config.ts, fetchWorkerConfig):
  # six reads, one of them the account's custom-domain list for this Worker, and any refusal there stops wrangler
  # before it uploads. The same six reads here, so a scope gap stops the run before anything is deployed)
  code=$(cfget "$A/services/$WORKER") || die "the Cloudflare API can't be reached. Nothing was deployed."
  okbody "$code" || die "The $WHO token can't read the Worker $WORKER's service ($A/services/$WORKER), which wrangler reads before every upload. Nothing was deployed. (HTTP $code, $(cferrors))"
  env=$(jq -r '.result.default_environment.environment // "production"' "$T/body")
  from=$(jq -r '.result.default_environment.script.last_deployed_from // ""' "$T/body")
  # (the account's Workers custom domains for this Worker, as wrangler reads them for a dashboard-deployed Worker
  # (download-worker-config.ts), read here for every target: a custom domain would serve this Worker on a host the
  # route doesn't name, so any one stops the run; the owner removes it in the dashboard)
  # (each list read fails closed: an answer whose result isn't a list of objects with the fields needed is refused)
  local domains="$A/domains/records?page=0&per_page=5&service=$WORKER&environment=$env" attached
  code=$(cfget "$domains") || die "the Cloudflare API can't be reached. Nothing was deployed."
  okbody "$code" || die "The $WHO token is refused the account's list of Workers custom domains for $WORKER ($domains: HTTP $code, $(cferrors)), which the preflight reads to make sure none is attached. Give the $SECRET token that read (Workers Scripts: Read on the account covers it). Nothing was deployed."
  attached=$(jq -er 'if (.result | type) != "array" then "?" else [.result[] | if type == "object" then (.hostname // .id // "?") else "?" end] | join(", ") end' "$T/body") || attached="?"
  [ "$attached" != "?" ] || die "The account's list of Workers custom domains for $WORKER came back in a form the preflight doesn't know ($domains), so it can't show that none is attached. Nothing was deployed."
  [ -z "$attached" ] || die "The Worker $WORKER has a Workers custom domain attached ($attached): remove it in the Cloudflare dashboard (Workers & Pages, $WORKER, Settings, Domains & Routes). Only the route $PATTERN may serve it. Nothing was deployed."
  echo "preflight ok: no custom domain is attached to $WORKER"
  # (this Worker's own routes, in every zone, as wrangler reads them for a dashboard-deployed Worker: read here for
  # every Worker; none but exactly the configured pattern on the configured zone, each route naming its pattern and
  # its zone)
  local routes="$A/services/$WORKER/environments/$env/routes?show_zonename=true"
  code=$(cfget "$routes") || die "the Cloudflare API can't be reached. Nothing was deployed."
  okbody "$code" || die "The $WHO token is refused the Worker $WORKER's own routes ($routes: HTTP $code, $(cferrors)), which the preflight reads to make sure no other route is attached. Give the $SECRET token that read (Workers Scripts: Read covers it). Nothing was deployed."
  attached=$(jq -er --arg p "$PATTERN" --arg z "$ZONE" --arg id "$ZONE_ID" 'if (.result | type) != "array" or any(.result[]; type != "object" or (.pattern | type) != "string" or (((.zone_name | type) != "string") and ((.zone_id | type) != "string"))) then "?" else [.result[] | select(.pattern != $p or ((.zone_name // $z) != $z) or ((.zone_id // $id) != $id)) | "\(.pattern) (\(.zone_name // .zone_id))"] | join(", ") end' "$T/body") || attached="?"
  [ "$attached" != "?" ] || die "The Worker $WORKER's own routes came back in a form the preflight doesn't know ($routes: not a list of routes each with its pattern and zone), so it can't show that no other route is attached. Nothing was deployed."
  [ -z "$attached" ] || die "The Worker $WORKER has a route attached other than $PATTERN on $ZONE: $attached. Remove it in the Cloudflare dashboard (Workers & Pages, $WORKER, Settings, Domains & Routes). Nothing was deployed."
  echo "preflight ok: no route but $PATTERN is attached to $WORKER"
  if [ "$from" = dash ]; then
    for u in "$A/services/$WORKER/environments/$env/bindings" "$A/services/$WORKER/environments/$env/subdomain" \
      "$A/services/$WORKER/environments/$env" "$A/scripts/$WORKER/schedules"; do
      code=$(cfget "$u") || die "the Cloudflare API can't be reached. Nothing was deployed."
      okbody "$code" || die "The Worker $WORKER was last deployed from the dashboard (the placeholder), so wrangler reads its dashboard config before uploading, and the $WHO token is refused $u (HTTP $code, $(cferrors)). Give the $SECRET token that read (Workers Scripts: Read on the account covers it), or deploy the Worker once from a person's machine with wrangler (it is then no longer last deployed from the dashboard). Nothing was deployed."
    done
    echo "preflight ok: the Worker was last deployed from the dashboard, and the token reads everything wrangler compares it with"
  fi
  # (the workers.dev subdomain the dashboard's template turns on needs no step of the owner's: on every deploy, the
  # first included, wrangler 4.155.0's triggersDeploy calls subdomainDeploy, which POSTs the Worker's /subdomain with
  # enabled = workers_dev and previews_enabled = preview_urls, both false in wrangler.jsonc, so the deploy turns both off)
  # (the zone's Workers routes, by the zone id in wrangler.jsonc: what the deploy writes the wildcard route into. A read
  # can't prove the token may WRITE a route; the deploy step checks the route after wrangler and fails loudly if it
  # isn't this Worker's)
  why=$(routes_check) && echo "preflight ok: the route $PATTERN is free or already $WORKER's, and no other route on $ZONE would serve its hosts" && return 0
  case "$why" in
    *"can't list"*) die "The $WHO token can't list the Workers routes of the zone $ZONE ($ZONE_ID): give the $SECRET token Zone / Workers Routes: Edit on $ZONE, and check that zone id in $DIR/wrangler.jsonc. Nothing was deployed. ($why)" ;;
    *) die "$why. Nothing was deployed." ;;
  esac
}

deploy() {
  [ -f web/dist-cocalc/index.html ] || die "no web/dist-cocalc/index.html: the build's assets aren't here"
  [ -x "$DIR/node_modules/.bin/wrangler" ] || die "no wrangler in $DIR/node_modules (npm ci --ignore-scripts there first)"
  d1_gate
  csp_guard
  dev_bay
  local log=$T/deploy.log rc=0 why vars=()
  [ "$TARGET" != dev ] || vars=(--var "SB_BAY_URL:$SB_DEV_BAY_URL")
  (cd "$DIR" && CI=true ./node_modules/.bin/wrangler deploy "$ENV_ARG" "${vars[@]}" --message "${DEPLOY_MESSAGE:-cloud-entry}" < /dev/null) > "$log" 2>&1 || rc=$?
  node web/cloud/deploy/scan-log.mjs "$log" || die "the deploy's log was withheld (it held the token)"
  tail -n 40 "$log"
  # (wrangler activates the new version before it writes the route: once its upload began, a failure may leave that
  # version live, serving on a route that is already this Worker's, or served nowhere (workers_dev and preview_urls are
  # off) until the route is its. Said here, loudly; a route list that can't be read is no verdict, not a scope gap)
  why=$(routes_check --deployed); rv=$?
  local live="a new version of $WORKER may already be live, serving on any route that is already $WORKER's (wrangler activates it before it writes the route)"
  local unknown="couldn't verify the route; route ownership and serving status are unknown: re-run or check the dashboard"
  local scope="give the $SECRET token Zone / Workers Routes: Edit on $ZONE and dispatch again"
  if [ "$rc" != 0 ]; then
    local what="wrangler's own failure (its log above)"
    grep -qiE 'route' "$log" && what="wrangler's log above shows a route error ($scope)"
    case "$rv" in
      0) why="the route check after it finds the route $PATTERN is $WORKER's" ;;
      2) why="$why; $unknown" ;;
      *) why="the route check after it: $why ($scope)" ;;
    esac
    die "wrangler deploy of $WORKER failed (exit $rc): if its upload began, $live. It was $what; $why."
  fi
  [ "$rv" != 2 ] || die "after wrangler (exit 0): $why; $unknown. $live."
  [ "$rv" = 0 ] || die "after wrangler (exit 0): $why. The Worker's new version is uploaded and active, but it serves no host until the route is its: $scope."
  echo "deploy ok: the route $PATTERN is $WORKER's"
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
# a POST to the renewal route without the exact Origin and X-Sagebrush: 1 is refused (403) before anything is
# forwarded; the smoke sends no cookie and no credential, only the headers named (curl -H)
refused() { # <url> [curl -H arguments]
  local url=$1 code; shift
  code=$(curl -sS --max-time 20 -X POST "$@" -H 'content-type: application/json' --data '{}' -o "$T/b" -w '%{http_code}' "$url" 2>/dev/null) || code=000
  if [ "$code" = 403 ]; then echo "smoke ok: POST $url refused ($code) with ${*:-no headers}"; return 0; fi
  echo "smoke not yet: POST $url with ${*:-no headers} answered $code, wanted 403: $(head -c 120 "$T/b" | tr '\n' ' ')"
  return 1
}
# the served build's /version.json names this run's commit (web/build.ts writes it, never cached; the entry keeps it)
served_commit() {
  local code
  code=$(curl -sS --max-time 20 -o "$T/v" -w '%{http_code}' "$1" 2>/dev/null) || code=000
  if [ "$code" = 200 ] && jq -e --arg s "$GITHUB_SHA" '.core == $s' "$T/v" > /dev/null 2>&1; then echo "smoke ok: $1 is $GITHUB_SHA"; return 0; fi
  echo "smoke not yet: $1 answered $code, wanted this run's commit $GITHUB_SHA: $(head -c 120 "$T/v" | tr '\n' ' ')"
  return 1
}
smoke() {
  local good=https://p-$K.$ZONE/ i
  [[ "p-$K.$ZONE" =~ ^p-[a-z2-7]{26}\.sagebrushusercontent\.(com|dev)$ ]] || die "the smoke's project host isn't one worker.mjs serves"
  [[ "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || die "no commit in GITHUB_SHA: the smoke can't tell this run's build from an earlier one"
  for i in $(seq 1 "${SMOKE_ROUNDS:-12}"); do
    # (the served build is this run's commit; a project origin: the entry's notebook page with the build's headers; any
    # other name on the zone: the Worker's own 404, no-store; a POST to a project origin: its 405; a POST to the renewal
    # route without its own Origin, without X-Sagebrush, or from another project's origin: 403)
    if served_commit "${good}version.json" &&
      probe GET "$good" 200 "$ENTRY_META" "^x-frame-options: *DENY *$" &&
      probe GET "https://p-check.$ZONE/" 404 "not found" "^cache-control: *no-store *$" &&
      probe POST "$good" 405 "method not allowed" &&
      refused "${good}__sb/renew" &&
      refused "${good}__sb/renew" -H "Origin: https://p-$K.$ZONE" &&
      refused "${good}__sb/renew" -H "Origin: https://p-${K/s/t}.$ZONE" -H "X-Sagebrush: 1"; then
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
