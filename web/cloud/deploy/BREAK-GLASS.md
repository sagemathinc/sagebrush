# Break-glass deploys: DEV and PROD without GitHub

Status: design, not built. Review: the SEC lane.

## Why

Today every DEV and PROD deploy of the site depends on GitHub. Actions decides, builds, holds the artifact and the
Cloudflare tokens, keeps the deploy records (the Deployments API) and files the failure issues. If GitHub is down,
Sagebrush can't be updated, even to fix an outage. William (Dec 9 2026): deploying must not be blocked by GitHub, and
a deploy from a trusted machine (his laptop, and for now this project with a token made for it) must always be possible.

## What already works without GitHub

- **Code:** any full clone of the repository. The release n comes from master's first-parent line (`release-id.mjs`).
- **Wasm modules:** `get.sagebrush.space/wasm/sha256/<sha>.wasm`, in R2, each checked against `wasm/pins.json`
  (`scripts/wasm-fetch.mjs`).
- **Engine:** the R2 bucket `sagebrush-releases` (`engine-check.mjs`).
- **npm packages:** the public registry. Nothing comes from GitHub Packages.
- **Live state:** the Cloudflare API and the site's own public endpoints (`/api/client-floor`, the stamp, `/healthz`).

## What GitHub alone provides today, and the break-glass replacement

| Today (GitHub) | Break-glass |
|---|---|
| The tick and dispatch (Actions) | One command on a trusted machine |
| plan.mjs reading master, CI runs and records | The operator names the commit. It must be on master's first-parent line in the local clone. CI at that commit can't be checked, and the ledger records that |
| build in Actions, uploaded as `release-<run>` | `build-release.sh` locally. The MANIFEST run id is `local:<host>:<utc>` |
| Cloudflare tokens as repository secrets | A scoped API token William issues per deploy (laptop or this project): IP-filtered, minimum TTL, revoked right after. See Credentials for what it can still reach |
| Records in the Deployments API, failures as issues | A local ledger line plus an R2 copy, reconciled into GitHub when it's back (see Records) |

## The command

`web/cloud/deploy/break-glass.sh --target dev|prod --commit <sha> [--migrations <files>] [--dry-run]`

1. Refuse a dirty tree, or a commit that isn't on master's first-parent line in the local clone. On William's laptop
   this check means something. In this project it proves nothing, because any agent here controls the clone. There, the
   commit must also carry William's signature: required for PROD now, and for DEV after the switch.
2. Build with `build-release.sh` at that commit, and record the artifact's sha256.
3. Run the same checks as the workflows, in the same order. They are the same scripts, so nothing is re-implemented:
   - `check-artifact.mjs` (with a `--local` mode that accepts the `local:` run id);
   - the compat gate on the live floor;
   - `engine-check.mjs --present`;
   - `dev-state.mjs prior`;
   - D1 through `d1-migrate.mjs` plan, apply and after, applying only named files with matching sha256. A PROD D1
     apply runs only after William has seen and confirmed `--dry-run`'s migration plan for that exact commit, since a
     PROD migration is the data-loss path;
   - `cf deploy --prebuilt --message "break-glass <who> <commit> <utc>"`;
   - `dev-state.mjs after` and `verify` (n, the exact stamp, secret names);
   - `smoke-dev.sh` and `token-check.mjs`;
   - for PROD, `prod.mjs verify`.
   A failed check after the deploy runs `dev-state.mjs recover`, which only ever rolls back this run's own version, as
   today.
4. Worker secrets are left as they are (no `--secrets-file`). Rotating them is a separate, deliberate act.
5. `--dry-run` does steps 1-3 up to, but not including, D1 apply and `cf deploy`, and prints what it would do,
   including the D1 plan.

## Credentials, stated plainly

- **Both paths use a scoped Cloudflare API token, not `wrangler login`.** `wrangler login` writes an OAuth access token
  and a refresh token, with broad account-wide scopes, to its config directory, so it is not "nothing stored". If a
  laptop deploy ever does use it, the script runs `wrangler logout` in an exit trap and checks the stored token is gone.
- **The token's reach is account-wide.** Cloudflare's Workers Scripts and D1 permissions cover every Worker and every
  database in the account, not one script (to be confirmed in the token UI before building). So a break-glass token can
  also redeploy the keys and auth Workers. The controls that do exist, all required:
  - client-IP filtering to the deploying machine's egress;
  - the shortest TTL Cloudflare allows;
  - revoking the token right after the deploy, not waiting for it to expire.
- **In this project, the token is readable by every agent while it lives.** All agents run as one Linux user, so the
  process environment and `/proc` are open to any of them, or to anything a prompt-injected agent runs. A token handed
  over through chat is also stored in the transcript. "Never written to disk" doesn't change that. The real controls are
  scope, IP filter, TTL and revoke-after.
- **PROD:** the script checks the token (`/user/tokens/verify`) against an allowlist of token ids William issued. That
  is a guard against mistakes, not against attackers: anyone holding a PROD-capable token can call the API directly.
  The actual boundary is that this project holds a PROD-capable token only when William issues one for a specific
  deploy, and it's revoked afterwards.

## Records, and the return of GitHub

Automation stops on any live version it didn't record: `prior` refuses to overwrite what it didn't make. A break-glass
deploy therefore has to leave evidence that automation can take over.

- **When it deploys:** it appends one JSON line (commit, artifact sha256, Worker version, n, stamp, who, utc, the
  checks' results) to `~/.sagebrush/break-glass.jsonl`. It also writes the same object to a separate R2 bucket for
  deploy records, through its own write-only token, so the deploy token never needs write access to the releases
  bucket.
- **When GitHub is back (v1, no new code paths), in this order:**
  1. Rebuild the same commit in CI.
  2. Compare that build with the bytes actually deployed: fetch the live Worker version's script through the Cloudflare
     API and hash it. Don't trust the ledger's sha256, which the deployer itself wrote.
  3. Only on a match, a person dispatches `cloud-dev.yml` with `ack_version` set to the break-glass Worker version.
     That mechanism already exists, in `dev-state.mjs` `prior`, and the run that follows records a normal baseline.
     On a mismatch, nothing is acked: the live version is treated as untrusted, and DEV (or PROD) is redeployed from CI.
  4. Add a comment on the auto-dev issue with the ledger line and the comparison.
- **For PROD:** the next `cloud-prod.yml` run's `prod.mjs order` needs the live n. That's the same compare-then-ack
  step, done by William.

## Reproducible builds come first

The comparison above only works if two independent builds of one commit give the same sha256. That isn't known today,
and until it holds, every comparison would mismatch and people would learn to ignore it. So it's a prerequisite, not
part of the customer switch: before break-glass ships, two independent builds of the same commit (this project and CI,
or two machines) must produce identical artifacts, and the drill shows it.

## Supply-chain risk: now, and the switch for customers

**Now** (William's scope, Dec 9: "before we actually have customers"): DEV and PROD may be deployed from this project
with a scoped token, as well as from William's laptop.

The risk this accepts is that a compromised agent or project deploys a build that never passed review, or uses the
account-wide token on other Workers while it lives. These limit it:
- PROD from this project needs William's signature on the commit and a token he issues for that one deploy;
- the token is IP-filtered, short-lived and revoked right after;
- every deploy is in the ledger and the records bucket;
- the bytes actually deployed are compared with an independent build before automation adopts them.

**The switch, made by William** (recommended trigger: the first account holding real user data on PROD, rather than
the first payment):
1. PROD only from William's machine. The project never holds a PROD-capable token again.
2. A break-glass PROD deploy needs a second, independent build with the same artifact sha256 before `cf deploy`.
3. DEV from this project stays possible, but with the commit signed by William's key, and the token's TTL at the
   minimum.

## The drill

From this project, while GitHub is up but with GitHub access disabled in that shell:
1. Build the same commit twice, independently, and show the two artifacts' sha256 match.
2. Deploy DEV once through `break-glass.sh`.
3. Do the compare-then-ack reconcile, hashing the deployed bytes.
4. Confirm the next tick deploys normally.

Repeat the drill after any change to the deploy scripts.

## Out of scope for v1

- The keys Worker (its owners decide), and `cloud-entry`.
- An automatic backfill. v1's reconcile is the manual compare-then-ack.
- Changing the Deployments API as the record store.

## Open questions for William

1. Is the compare-then-`ack_version` reconcile acceptable for v1? The alternative is a new "break-glass" record kind
   that `gates.mjs` would accept from `williamstein` or `wstein-agents`.
2. The deploy records' R2 bucket: a new bucket with its own write-only token, as the security review recommends?
3. What triggers the switch? The recommendation is the first account holding real user data on PROD.
