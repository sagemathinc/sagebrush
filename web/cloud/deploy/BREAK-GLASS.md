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
| Cloudflare tokens as repository secrets | A wrangler OAuth login (laptop) or a scoped token William creates (this project). Both are temporary, and nothing is stored |
| Records in the Deployments API, failures as issues | A local ledger line plus an R2 copy, reconciled into GitHub when it's back (see Records) |

## The command

`web/cloud/deploy/break-glass.sh --target dev|prod --commit <sha> [--migrations <files>] [--dry-run]`

1. Refuse a dirty tree, or a commit that isn't on master's first-parent line in the local clone.
2. Build with `build-release.sh` at that commit, and record the artifact's sha256.
3. Run the same checks as the workflows, in the same order. They are the same scripts, so nothing is re-implemented:
   - `check-artifact.mjs` (with a `--local` mode that accepts the `local:` run id);
   - the compat gate on the live floor;
   - `engine-check.mjs --present`;
   - `dev-state.mjs prior`;
   - D1 through `d1-migrate.mjs` plan, apply and after, applying only named files with matching sha256;
   - `cf deploy --prebuilt --message "break-glass <who> <commit> <utc>"`;
   - `dev-state.mjs after` and `verify` (n, the exact stamp, secret names);
   - `smoke-dev.sh` and `token-check.mjs`;
   - for PROD, `prod.mjs verify`.
   A failed check after the deploy runs `dev-state.mjs recover`, which only ever rolls back this run's own version, as
   today.
4. Worker secrets are left as they are (no `--secrets-file`). Rotating them is a separate, deliberate act.
5. `--dry-run` does steps 1-3 up to, but not including, D1 apply and `cf deploy`, and prints what it would do.

**Credentials.**
- On the laptop: `wrangler login`, which gives a short-lived OAuth session, then `wrangler logout` at the end.
- In this project: a token William creates per target, scoped to the site Worker (and D1 for PROD), with the shortest
  expiry Cloudflare allows. It's read from a prompt or a file descriptor, never written to disk, and never in a
  repository secret.
- PROD refuses to run unless the token verifies (`/user/tokens/verify`) as one of an allowlist of token ids that only
  William holds.

## Records, and the return of GitHub

Automation stops on any live version it didn't record: `prior` refuses to overwrite what it didn't make. A break-glass
deploy therefore has to leave evidence that automation can take over.

- **When it deploys:** it appends one JSON line (commit, artifact sha256, Worker version, n, stamp, who, utc, the
  checks' results) to `~/.sagebrush/break-glass.jsonl`. It also writes the same object to R2 under
  `deploy-records/<env>/<utc>-<commit>.json`, if the token allows it.
- **When GitHub is back (v1, no new code paths):**
  1. A person dispatches `cloud-dev.yml` with `ack_version` set to the break-glass Worker version. That mechanism
     already exists, in `dev-state.mjs` `prior`. The run that follows records a normal baseline.
  2. Add a comment on the auto-dev issue with the ledger line.
  3. Rebuild the same commit in CI and compare its artifact sha256 with the break-glass one. A mismatch is reported,
     not silently accepted.
- **For PROD:** the next `cloud-prod.yml` run's `prod.mjs order` needs the live n. That's the same ack step, done by
  William.

## Supply-chain risk: now, and the switch for customers

**Now** (William's scope, Dec 9: "before we actually have customers"): DEV and PROD may be deployed from this project
with a scoped token, as well as from William's laptop.

The risk this accepts is that a compromised agent or project deploys a build that never passed review. These limit it:
- the commit must be on master's first-parent line, which is reviewed code;
- the tree must be clean;
- the tokens are scoped to one Worker, and short-lived;
- every deploy is in the ledger;
- the CI rebuild comparison runs when GitHub returns.

**The switch, made by William when the first paying customer exists:**
1. PROD only from William's machine. The project's PROD token is revoked, and the allowlist holds only his token id.
2. Builds must be reproducible. A break-glass PROD deploy needs a second, independent build (a second machine, or CI
   when it's up) with the same artifact sha256 before `cf deploy`.
3. DEV from this project stays possible, but with the commit signed by William's key, and the token expiry at the
   minimum.

## The drill

Deploy DEV once through `break-glass.sh` from this project while GitHub is up, with GitHub access disabled in that
shell. Then do the `ack_version` reconcile, and confirm the next tick deploys normally. Repeat it after any change to
the deploy scripts.

## Out of scope for v1

- The keys Worker (ask fleet2/auth), and `cloud-entry`.
- An automatic backfill. v1's reconcile is the manual `ack_version` dispatch.
- Changing the Deployments API as the record store.

## Open questions for William

1. Is the `ack_version` reconcile acceptable for v1? The alternative is a new "break-glass" record kind that `gates.mjs`
   would accept from `williamstein` or `wstein-agents`.
2. Should the R2 record copy go in the existing `sagebrush-releases` bucket, or a new one with its own token?
3. What exactly triggers the switch: the first paid account, or a date?
