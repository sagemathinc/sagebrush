# web/cloud/deploy: the hosted service's deploys

Three workflows use these scripts (each one's header says what its modes do):

- `.github/workflows/cloud-dev.yml`: the automatic DEV deploy of master's head.
- `.github/workflows/cloud-prod.yml`: William's PROD promotion of a commit DEV runs.
- `.github/workflows/cloud-selfhost.yml`: the self-hosted server's download.

The `dev-site` deployment records in this repository say what DEV is now: the newest **success** record is the
baseline.  A stop is recorded as a failure and never becomes a baseline.  `prod-site` records do the same for PROD.

## The release n (force reload)

- **A commit's own n.** Every master commit has its own release n: `release-id.mjs derive` gives
  64 + the number of commits on master's first-parent line after the anchor (e27cb731, master's first commit with
  the hosted service in it).  master moves only through the merge queue and is never rewritten, so n only grows,
  and DEV and PROD agree on it.
- **It fails closed.** derive refuses on a shallow clone (it would miscount), and on a commit whose first-parent
  line doesn't reach the anchor.
- **The registry.** `web/cloud/sync/releases.json` is frozen: the cloud repository's releases n1..n63, its sha256
  pinned (`check-releases.mjs`).  A build bundles the registry the sync server checks releases against (only the
  Worker's bundle; no file a browser downloads carries it), with `release-id.mjs registry`:
  - the frozen list, then {n, core} for every first-parent commit from the anchor to the commit built;
  - pruned below the compat floor C that DEV serves;
  - so every release a deploy ever served, from C on, stays registered.
- **Never back.** A deploy never goes back.  DEV (`gates.mjs`) and PROD (`prod.mjs order`) refuse an n below the
  last deployed one, and an equal n for another commit.  A rollback is a revert on master, deployed forward.

## A self-hosted download from a track

`cloud-selfhost.yml`, dispatched with `ref`, builds the download of a commit that has all of:

- **A release number.** As above, its first-parent line reaches the anchor.  A track begun before the anchor can't be
  repaired by merging master into it: that adds a second parent, never the missing first ones.
- **A release number that isn't too low:** below the compat floor C that DEV serves, the release build refuses
  ("is below the compat floor").
- **Current wasm pins**: `wasm/pins.json` records the build of that commit's own engine.  Otherwise the release build
  refuses ("this core's wasm pins are pending").  `node scripts/wasm-pins.mjs --state` in the commit says which.

A track gets current pins by merging master, whose CI alone commits them:

- **A change to the engine's source makes the pins pending**, until master's CI has built it and committed the new ones.
  A merge of master's newest commit may end in between.
- **So merge master up to a pin commit**, `git log -1 --format=%H origin/master -- wasm/pins.json`, and run `--state` on
  the result.  If the pins are still pending (that commit may be in the track already), the track has engine changes
  that the pins it has don't record: wait for a newer pin commit that has them.  (If the track put an earlier engine
  back, an earlier pin commit may record it: `git log --oneline -- engine wasm/pins.json` shows where.)  Land the merge as a merge commit, never squashed.
- **The run's page names the commit the workflow file came from**, not what it built.  What it built is the
  `assets.cloud` and `server.cloud` of the download's own `MANIFEST.json`.

## The rules (dev-auto-deploy r3)

- **One switch.** `web/cloud/deploy/auto-dev.config.json` at master's head: `{"enabled": true}` turns on the scheduled
  deploy.  Anything else is off.  The schedule is `cloud-dev-tick.yml`'s, on exactly when the switch is
  (`check-workflow.mjs` holds the two together): turning it on is one reviewed change of both.  Every 15 minutes the
  tick dispatches `cloud-dev.yml` (mode `deploy`, `tick` true, decided as a schedule event) only when no run of it is
  queued or running, so a tick never cancels a person's dispatch waiting for the lock.  Off, a person's dispatch
  (mode `deploy`) still deploys.
- **The candidate.** Master's head M, once its push run of `ci` is green on its first attempt, with the hosted
  jobs and the lti jobs among them (`plan.mjs`, read from the API, never from an event's payload), and its wasm pins
  its own build.
- **Every DEV deploy goes through cloud-dev.yml.** Its one concurrency group, `cloud-dev`, never cancelling, is the
  lock.
- **Secrets and code.** The build job holds no secret and has no environment.  The deploy job (Environment `dev`) runs
  only these scripts on the built artifact, and installs the cf CLI from the site's lockfile with `--ignore-scripts`.
- **No engine is ever published here.** The workflows hold no R2 credential.  Before deploying, a check with no
  credential confirms the artifact's engine is already published (`engine-check.mjs --present`).
- **Never a test build.** A site whose version.json says `testHooks` anything but false (web/build.ts:
  SAGEBRUSH_TEST_HOOKS=1, the browser tests' seams built in) or has no version.json is refused by
  `refuse-test-build.mjs`: in `build-release.sh` after the build, in `check-artifact.mjs` (DEV's and PROD's assets)
  before anything in the artifact is used, and in `cocalc-entry.sh` before wrangler deploys the entry.
- **What DEV runs is written down first.** `dev-state.mjs prior` reads the Worker's deployed version, the served n and
  the stamp, and refuses unless they are the baseline's: a version this workflow didn't make is never overwritten.
- **What the site serves is read until it settles.** Cloudflare's servers can answer with the old version for a while after
  a deploy or a rollback.  So the engine that `latest.json` names after a deploy, and the version, release n and stamp
  after a rollback, are read every 5 s until two reads in a row are right (`dev-state.mjs`, `settle`). 90 s is the limit
  for all of it: a read gets the time that is left, and one that ends later doesn't count. Not settled by then is a failure.
  The smoke checks read a static file that is wrong again every 5 s too, until 90 s after they start, and ask the Worker
  itself once.  They have a limit after a rollback (15 s a request, 2 minutes in all), so the outcome is always written.
- **The outcome is read back, never assumed.** On any failure or cancellation after `cf deploy`, `dev-state.mjs
  recover` rolls back only this run's own version, verifies the restore, and halts the automation until a person
  clears it (dispatch mode `deploy` with `resume`, after reading the open issue labelled `auto-dev`).
- **Adopting a failed rollback.** When this workflow's own deploy landed and its rollback failed, DEV serves that run's
  version and every later prior-state check stops.  After reading the issue, a person dispatches mode `deploy` with
  `resume` and `adopt_run` set to that run's id.  This changes only the prior-state identity check.  Every gate (the
  candidate, drift, sync with its probe and canary, D1, history, the order) is still measured from the real baseline.
  One addition: D1's inventory is the baseline's plus the files the adopted run acknowledged as applied, since DEV's
  D1 has them.  They are the migration files at the adopted run's commit: its deploy passed the D1 gate against the
  same baseline with exactly those.  That commit is pinned first to the one DEV serves.  The run's attempt and failure
  records must name the same commit, as both cloud and core.  It must be on master's first-parent line, where each n
  names one commit, and be the run's own commit or a first-parent ancestor of it.  A migration file of that inventory
  removed or changed since is `gone` and stops.  One still there needs no acknowledgment again, and the success
  record's `migrations_applied` holds it.  The deploy also never goes
  below the adopted run's n, which DEV serves.  The adopted run is identified only from the workflow bot's own records
  (`gates.mjs`, `adoptionOf`).  Its attempt must be the newest after the baseline.  A failure record of the run after
  that attempt must say deployed true, outcome `rollback failed` or `restore check failed`.  Its n is derived from its
  commit.  The version it deployed always comes from the run itself (`plan.mjs`, `runVersion`).  The run must be this
  repository's `cloud-dev.yml` on master: a dispatch or the schedule, at a commit on master's first-parent line.  A
  ref named `master` alone isn't enough, since a tag can have that name.  The run must have exactly one deploy job.
  That job's log must hold exactly one `after: ... deployed true` line, and cf's one Current Version ID must be the
  same version.  The record's `deployed_version`,
  when present, must also be that version.  The record alone is never enough, since every workflow here writes
  records as the same bot.  `dev-state.mjs prior` then requires the live version to be exactly that version, serving
  that n and a stamp with that core.  A deployment carrying the run's message must be the same version.  Otherwise it
  refuses, as always.  The deploy's success record notes `adopted_run` (read by nothing) and is the next baseline as
  any other.  The schedule never adopts.  Known limits, each a person's call: a retry after a newer attempt that
  failed before uploading (the adopted run is then not the newest attempt, and is refused), and an upload that is
  visible only during recovery (no `after:` line names it, so it isn't identified).
- **Adopting an unknown outcome that landed later.** When recover finds the prior version still live but this run's
  own version exists, the outcome is `unknown`, deployed true, and the request that timed out may yet land (run
  48350159035, Dec 9 2026, did).  That failure record names the run's version as `deployed_version`, and such a record
  is adoptable the same way once that version is live.  An `unknown` record without `deployed_version` never is.  The
  version still comes from the run itself: its one `after:` line may say `deployed unknown`, since its version wasn't
  live yet when `after` ran, but it must name that version as ours.  cf's one Current Version ID must be the same, and
  so must the record's `deployed_version`, which is required here.  `dev-state.mjs prior` then requires the live
  version to be exactly that one, as above: liveness is checked when adopting, never taken from the log.  Every other
  rule above is unchanged.  A rollback-failed record still needs its `after: ... deployed true` line.
- **The files Worker's key, every deploy.** After the smoke checks, `token-check.mjs --files-only` signs a URL for a
  random object with DEV's `SYNC_URL_KEY`. The files Worker must answer "not found" (the signature was accepted) and
  must refuse the same URL with a broken signature. The `token-check` dispatch runs the same check.
- **D1, a person's OK per file.** A new migration file stops the cycle.  Dispatch mode `deploy` with
  `migrations_applied` set to exactly those files: `[{"name": "<full path>", "sha256": "<hex>"}]`.  The deploy job
  then applies them (`d1-migrate.mjs --mode dev`, after the attempt record and before cf deploy, with the DEV Worker
  token): each sha256 must be the file's own at M; every file DEV's pending list holds must be named (one applied by
  hand already isn't pending), or the step stops before applying anything; apply runs on a dir holding only the
  named files (cf can't apply anything else); after the apply the pending list must be `[]`.  With nothing named (a scheduled deploy, or `migrations_applied` empty or `[]`) the step does nothing: no cf
  call and no token use, since plan's D1 gate already stops a deploy when new migration files arrived unnamed.  The
  databases come from `web/cloud/site/cloudflare.config.ts`: the share database (web/share's and web/cloud/share's
  migrations, merged into one flat dir) and the fleet database once its id is set.  A changed or removed file is
  never acknowledged.
- **Drift.** A change since the baseline to what shapes a deploy stops the cycle for a person: the deploy machinery,
  the workflows, CODEOWNERS, any cloudflare.config.ts, migrations or lockfile, the keys Worker (`web/cloud/keys`) and
  the site side of the signer (`web/cloud/site/src/{index,prod,dev}.ts`, `web/cloud/share/signer.ts`) (`gates.mjs`,
  `DRIFT`).  After review,
  dispatch mode `deploy` with `ack_drift` set to exactly the files the stop listed, and `resume`.
- **The sync protocol.** A change under `web/sync-protocol` or to `web/workspace/paths.ts` since the baseline's core
  (Markdown aside) stops the cycle for the DEV size probe and purge canary.  After reading it, dispatch mode
  `deploy` with `ack_sync` set to exactly the files the stop listed.
- **History.** The baseline must be on M's first-parent line, and still derive its recorded n.  Otherwise master's
  history changed, and the cycle stops for a person.
- **A secret set by hand** (`cf workers secrets`, `wrangler secret put`) makes a new Worker version, so the next
  cycle's prior-state check stops: don't.  The workflow writes DEV's four secrets on every deploy.
- **PROD.** cloud-prod.yml promotes the very artifact DEV's deploy built and verified.  `dev-evidence.mjs` checks it
  from GitHub itself, never from a payload.  DEV may have moved on since: the commit needs a cloud-dev run that deployed
  it and succeeded, not to be the one DEV runs now.  GitHub marks a record "inactive" once a newer deploy succeeds, and
  that counts only over that same record's own success; a deploy that failed, was rolled back or halted is refused.
  The commit may be behind the run's own, on its first-parent line, and the run's decision and MANIFEST must both name
  it.  The run's `deploy` job must have succeeded: a build-only run deployed nothing.  **A commit found bad after its deploy
  isn't refused**: not when master reverted it, nor when a person rolled DEV back by hand (cloud-dev-rollback.yml writes
  no record).  The run's summary names what DEV deployed since and master's commits since with "revert" in the subject;
  read it before approving.  Then come the order rule, the compat gate against PROD's floors, and the
  engine already published for PROD.  It deploys in Environment `prod` (William the required reviewer) and checks that
  PROD serves the artifact's n and stamp.  There is no automatic rollback: a failure is recorded and noted, and
  William decides.
- **PROD holds shares back.** While approval of shares is on, or a share is refused or taken down (`GET
  /api/share/held` says `{"held": true}`), `prod.mjs order` refuses a release whose site or files Worker doesn't know
  the states of shares, a revert of them too.  It always refuses a site that knows them and hasn't that address.
  Nothing checks a version put in place by hand in Cloudflare's dashboard: look at that address first, and while it says
  true take only a version that knows the states.
- **PROD closes private links.** Once that address also says `"links_close": true`, PROD's private links close for others
  some time after their owner's plan ends, and `order` refuses a release whose site or files Worker doesn't know that
  rule.  It refuses such a release too when the address doesn't answer, or not in this form.  By hand, take only a
  version that knows the rule.
- **Past cf's refusal, once.** cf refuses a deploy after something was saved in Cloudflare's dashboard.  When
  `PAST_STRICT_ONCE` in cloud-prod.yml names the very commit deployed, `prod-settings.mjs` reads the Workers'
  settings and compares them with the artifact's, first before the D1 migrations (`look`, which writes nothing) and
  again right before the deploy (`before`); only when all is equal does cf, in the runner's own copy, go on, and
  `after` compares again, once each Worker has another live version than before; after a failed
  deploy it still compares what went out.  Otherwise nothing is deployed.  It says names and kinds, never a value.  Empty: never.
- **A Worker that only the site can reach** (`inner` in `prod-settings.mjs` WORKERS; now one, for payments).  It has no domain, no
  route, no workers.dev name and no preview address, and `check-artifact.mjs` refuses an
  artifact in which it has one or static files, or in which its output and the commit's folder aren't both there.  A
  commit that has its folder builds it (`build-inner.sh`) and cloud-prod.yml deploys it first, since the site's binding needs it;
  for a commit without the folder nothing changes.  Its folder has a package-lock.json with the site's version of `cf`.
  When its build fails, the MANIFEST says so (`inner`), DEV's site is deployed without it, and PROD refuses that release.
  When it builds and PROD's output of it isn't right (an address, static files), the artifact is refused, and DEV's site isn't
  deployed either.
  Its first deploy makes it at Cloudflare, without secrets, and can't be one named in `PAST_STRICT_ONCE`.
  **On DEV** it is `sagebrush-pay-dev`, built from the same folder into `pay-dev/output` and deployed by the `pay-dev` job
  (`pay-dev.mjs`) as the keys Worker is: only after the site's deploy job succeeded, fail-safe, with a token of its own
  (`CF_DEV_PAY_TOKEN`, environment `dev`) and no secret of the Worker's, then read back.  That token may edit this one
  Worker and can't make it: a person makes it once, empty, in Cloudflare's dashboard, and then the token.  Without the
  token the job says "not deployed", and that is no failure.  Its settings must have DEV's name, no address, no static
  files, no declared secret and nothing of PROD's (`pay-dev.mjs` lists the fields and the kinds of binding it knows, each
  to a resource of DEV's; another one is added there first), or it isn't deployed, which is reported.  Since the site goes
  first there, a commit that adds the folder reaches DEV before the one in which the site binds the Worker.
- **A new secret on PROD**, in this order:
  1. A commit names it in `MAY` (`prod-settings.mjs`), with the Workers that know it, and is on master.  The deploy reads
     that list from its workflow's own commit: start a new run after it, not an old one again, which keeps the old list.
  2. William sets it himself in Cloudflare's dashboard, on that Worker, as type Secret: never with wrangler, cf or
     Cloudflare's API, and its value never goes into a chat, a file here or a log.  Several can be set in one sitting.
  3. After each such sitting, the very next PROD deploy, whatever it is for, is named in `PAST_STRICT_ONCE` and changes
     no setting.  Afterwards `PAST_STRICT_ONCE` is emptied.
  4. Only a later deploy changes a setting, the one that makes use of the secret too.

  Whether a secret in `MAY` is there is looked at only in a deploy that `PAST_STRICT_ONCE` names; an ordinary one doesn't
  look.  A changed value, or a secret taken away, is a sitting like the first.  Take one away only when the release that
  goes out next no longer declares it in cloudflare.config.ts: a declared one that isn't there stops the deploy.
- **PROD's D1.** Before the Workers, the deploy job applies PROD's D1 migrations (`d1-migrate.mjs --mode prod`, the
  same script DEV's deploy runs), with its own secret `CF_PROD_D1_TOKEN`: D1 edit (account-scoped: Cloudflare can't
  narrow D1 tokens per database); used only by this step, for PROD's ids read from cloudflare.config.ts, and scanned
  for in cf's stdout and stderr before either is printed.  The dispatch input `migrations` names the
  files: `[{"name": "<full path>", "sha256": "<hex>"}]`; William's approval of the run is his OK of each.  Empty (`""`
  or `[]`): the step does nothing, no cf call and no use of the token, and PROD's D1 isn't checked at all (decided in
  the shell before any node call, so a commit from before `d1-migrate.mjs` still promotes; with files named such a
  commit is refused).  Every database's pending list is checked before any is applied.  Whenever
  files are named the pending-set check runs and fails closed: each sha256 must be the file's own at the commit;
  PROD's pending list must be exactly the named files, or nothing is applied and nothing deployed; apply runs on a
  dir holding only the named files of that database (cf can't apply anything else), and not at all on a database
  with none named; after the apply the list must be `[]`.  The list is read from cf's stdout only, and only when
  exactly one JSON list is in it (cf's `d1 migrations list` has no JSON output flag).  The fleet database is migrated once `FLEET_DB_ID.prod` is set; until then a named fleet file is
  refused.

## The keys Worker

When the commit has `web/cloud/keys`, the deploy also ships the keys Worker, the signer origin, to DEV:
`sagebrush-keys-dev`.  PROD's `sagebrush-keys` stays a person's job, by hand.

- **Built** by `build-keys.sh` (from `build-release.sh`, after the site's builds) from the committed
  `web/cloud/keys`, installed from web/cloud/site's lockfile (its dependencies must be exactly the site's), into the
  artifact's `keys-dev/output`, with its `domains` stripped like the site's: a second recorded transform,
  `stripKeysDomains`.  The MANIFEST says `keys`: `built`, `absent` (not in this commit: nothing to do), or
  `build failed` (no `keys-dev/`; the site's artifact is exactly as without it).
- **Deployed** by the `keys-dev` job (`keys-dev.mjs`), only after the site's deploy job succeeded: its control data
  exactly one of the two reviewed forms in `keys-dev-output.expected.json` (one text binding, its own origin; or that
  plus exactly one service binding, `SITE`, to `sagebrush-site-dev`'s `SignerGate` entrypoint; `workersDev` and
  `previewUrls` false in both, never stripped; no assets, no secret), then `cf deploy --prebuilt --mode dev` with the
  DEV Worker token and no secrets file, then a read-back that the live version is the one this run's cf deploy
  reported (dev-state.mjs's `after`, read-only), then `GET https://keys-dev.sagebrush.space/healthz`, which must
  answer exactly `sagebrush-keys ok\n`.
- **Fail-safe.**  A keys failure (build, check, deploy, read-back, health) never blocks the site's deploy, never
  rolls anything back, never halts the automation and never touches a `dev-site` record, so it never stops a future
  cycle.  It is reported only: the run's summary, a warning, and a line on the open `auto-dev` issue (it never opens
  one).  The workflow lint holds the job to this.
- **The token.**  It is the site's DEV Worker token: it must be allowed to edit `sagebrush-keys-dev` too (and,
  for its first deploy, to create it).  Until it is, the keys deploy fails, and is reported, as above.
- **Its domain**, `keys-dev.sagebrush.space`, is attached to `sagebrush-keys-dev` by hand, once, after its first
  deploy (the automatic deploy never manages domains).  Until then the health check reports "keys domain not attached
  yet", which is expected, not a failure.
- A change to `web/cloud/keys` reaches DEV only through a person: it is a drift path (`gates.mjs`, `DRIFT`).  A
  change to its control data needs a reviewed change to `keys-dev-output.expected.json`; until then the keys Worker
  isn't deployed.

## The seed (once)

sagebrush's first `dev-site` record says what DEV runs when its deploy moves here from the cloud repository.
`seed.mjs` writes it once.  It refuses if any `dev-site` record exists.  Before writing, it checks mechanically:

- the named commit is on master's first-parent line;
- its web/cloud/{sync,files,site,fund} is the cloud repository's tree at `MOVED` (check-move with the move's recorded
  arguments).  The move copied e6d5c00c, and the cloud repository's later site changes were ported after it, so
  `MOVED` is 41bfded and `<cloud-sha>` is the merge of that port;
- the cloud repository changed nothing after `MOVED` but its bump and its deploy's files-key check (`CLOUD_TAIL`);
- DEV serves that repository's last release.

The record's `cloud` (the drift baseline) is that sagebrush commit.  Its `core` (the sync gate's baseline) is the
core commit DEV really runs, so the first cycle sees every sync change since.

```sh
# first: the cloud repository's auto-dev switched off, its queued and running cycles cancelled, DEV's state confirmed
git checkout --detach origin/master        # a full clone of sagebrush, at master: its tools check <cloud-sha>'s tree
                                           # in a temporary worktree of its own (the seed commit predates them)
REPO=sagemathinc/sagebrush GH_CLI=1 MOVE_SCRUB=<the moves' scrub rules> \
  node web/cloud/deploy/seed.mjs <cloud-sha> <core-sha> <cloud-repository-clone> "<who decided, and why>"
# read the record it prints, then the same command with --write
```

Then a plan-only dispatch shows the seed as the baseline and the switch off; the supervised first deploy follows.
