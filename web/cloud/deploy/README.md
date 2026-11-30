# web/cloud/deploy: the automatic DEV deploy

The workflow `.github/workflows/auto-dev.yml` (its header says what each mode does) uses these scripts to build,
check and deploy DEV.  The `dev-site` deployment records in this repository say what DEV is now: the
newest **success** record is the baseline.  A stop is recorded as a failure and never becomes a baseline.

## The rules (dev-auto-deploy r3)

- **One switch.**  `scripts/auto-dev.config.json` at main: `{"enabled": true}` turns on the bump's automatic merge and
  the scheduled deploy.  Anything else is off.  Off, a bump that would merge waits for a person, and a schedule event
  deploys nothing; a person's dispatch (mode `deploy`) still deploys.
- **Every DEV deploy goes through this workflow.**  Its one concurrency group, `auto-dev`, never cancelling, is the
  lock: two DEV deploys never overlap.  The supervised script deploys PROD only.  A dispatch can be replaced by a
  newer one while it waits in the queue: look at the run that actually ran, never assume.
- **No engine is ever published here.**  The workflow holds no R2 credential.  Before deploying, it checks with no
  credential that the artifact's engine is already published (`engine-check.mjs --present`, through the DEV site's
  own routes).  If it isn't, the cycle stops (`auto-blocked:engine-unpublished`) until a person publishes it by the
  supervised path.
- **What DEV runs is written down first.**  `dev-state.mjs prior` reads the Worker's deployed version (the DEV token),
  the served n and the stamp, and refuses unless they are the baseline's: a version this workflow didn't make is never
  overwritten.
- **The outcome is read back, never assumed.**  After `cf deploy`, whatever it exited, `dev-state.mjs after` reads the
  deployed version again.  On any failure or cancellation, `dev-state.mjs recover`:
  - nothing deployed: nothing to do; the failure is recorded, and the next commit is tried as usual;
  - this run's own version live: rolled back to the prior version, then the restore is verified (the version id, the
    old served n and stamp, the smoke checks);
  - any other version live, or one that can't be read: left alone.
  Every outcome but "nothing deployed" **halts** the automation (a failure record with `halt: true`) until a person
  clears it.  A rollback restores the Worker's code and configuration only, never what the failed version wrote.
- **Clearing a halt.**  Read the open issue labelled `auto-dev` (the one place every stop, failure and halt is
  noted).  Look at DEV, then dispatch the workflow, mode `deploy`, with `resume` checked.  A job killed by its timeout
  records nothing: the next cycle's prior-state check then finds DEV isn't the baseline and stops.
- **A secret set by hand** (`cf workers secrets`, `wrangler secret put`) makes a new Worker version, so the next
  cycle's prior-state check stops the same way.  Record a new seed (below) at the baseline's commit before the next
  dispatch.
- **D1 stays manual.**  Any new, changed or removed migration file (by full path and sha256, both migration
  directories of core at core.lock) stops the cycle:
  - a new file: apply it to DEV by hand, then dispatch mode `deploy` with `migrations_applied` set to exactly those
    files, as JSON: `[{"name": "web/cloud/share/migrations/0017_x.sql", "sha256": "<hex>"}]`;
  - a changed or removed file: never acknowledged by that input.  Undo the change in core, or bring D1 to the intended
    state by hand and write a new seed (below).
- **Core's sync change.**  A change under core's `web/sync-protocol` or `web/workspace/paths.ts` since the baseline
  (Markdown there aside) stops the cycle for the DEV size probe and purge canary, which need a deployed version.  After
  reading the change, dispatch mode `deploy` with `ack_sync` set to exactly the files the stop listed (its decision's
  `sync`), as JSON: `["web/sync-protocol/protocol.ts"]`.  The deploy then runs `web/cloud/sync/dev-dbsize-probe.mjs` and
  `web/cloud/sync/dev-purge-canary.mjs` on the version it deployed and verified, with DEV's token, and keeps their records as
  the run's `sync-probe-<run>` artifact.  A failure of either is a failed post-deploy check: the version is rolled back
  and the automation halts.
- **PROD promotion** reads DEV's evidence from GitHub itself, never from a payload: `dev-evidence.mjs <cloud> <core>
  [<downloaded artifact>]`.

## The seed

The first baseline, or a fresh one after D1 was fixed by hand: `seed.mjs` writes a `dev-site` success record of what
DEV provably serves now (cloud on main, its core.lock, the served n and stamp of that release), with every migration
file at that core as applied.  Writing it states that D1 on DEV holds exactly those.

```sh
git fetch origin main && git checkout --detach origin/main     # a clone of this repository
REPO=sagemathinc/sagebrush-cloud-private GH_CLI=1 \
  node web/cloud/deploy/seed.mjs <cloud-sha> <core-clone> "<who decided, and why>"
# read the record it prints, then the same command with --write
```

## Re-baseline after a machinery-only merge

The deploy's drift gate (`gates.mjs`, `DRIFT`) stops on any change to the auto-dev machinery since the baseline:
the workflow, `web/cloud/deploy/` and `web/cloud/auto-dev/`.  The command also accepts the two lint scripts
(`scripts/{check,test-check}-auto-dev-workflow.mjs`) and the switch (`scripts/auto-dev.config.json`).  They aren't in
`DRIFT`, because they never run in a deploy: a change to them alone doesn't stop the gate, but it may come with one
that does.  The switch decides whether the schedule deploys, never what is deployed, so the PR that turns the automatic
deploy on (the switch, the schedule's line in the workflow, its test) is re-baselined, not deployed.  After a reviewed, merged change to
the machinery **only**, DEV's deployed content is still the new main's.  A person may record that as a re-baseline.
The workflow never does it.  It is the person's call, and it is recorded with their note.

```sh
git fetch origin main && git checkout --detach origin/main     # a clone of this repository holding both commits
REPO=sagemathinc/sagebrush-cloud-private GH_CLI=1 \
  node web/cloud/deploy/rebaseline.mjs <target-sha> "<who decided, and why: e.g. the coordinator: #65 is machinery only>"
# read the record it prints, then the same command with --write
```

- **Without `--write`** it only prints the record it would write.
- **With `--write`** it writes one `dev-site` record at the target, state `success`, with the payload:
  - `seed: true`, `run_id: "rebaseline"`;
  - the baseline's `core`, `n`, `engine`, `worker_version`, `stamp` and `migrations_applied`;
  - `from` (the old baseline's commit), `drift` (the files that changed) and `note`;
  - `next_deploy`: the changed files that shape what the next deploy builds, checks, publishes or holds.  The dry run
    lists these separately.  DEV doesn't run them yet: they take effect only at the next real deploy, so that deploy
    is their first use and is supervised as such.
- **It refuses** (and writes nothing) when:
  - the target isn't on main, or doesn't descend from the baseline;
  - there is no success record, or the target already is the baseline;
  - the baseline record has no engine;
  - the note is under 10 characters;
  - core.lock differs from the baseline's (that needs a deploy);
  - the migrations differ (that needs D1 by hand, then a deploy);
  - any changed file is outside the machinery (that needs a deploy);
  - nothing changed.
- **The token** is the person's own (`deployments: write` on this repository), used through their own `gh` (`GH_CLI=1`, `gh-cli.mjs`), so no token is ever in the environment.  The workflow's App token can't
  read or write records, and never needs to.
- **The migrations and the drift** are computed with the same git reads the plan's gates use (`gitOps` in
  `web/cloud/auto-dev/bump-plan.mjs`).  Rename detection is off, so a file moved out of web/ counts as its removal there
  (and also as its arrival).

The next deploy cycle then measures drift from the target, so the stop for that machinery change is gone.  A
target that is already handled (the newest record) is skipped.
