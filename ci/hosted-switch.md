# The hosted-runner switch

Pull request CI runs on GitHub's hosted runners by default; they are free on our plan. It moves to our own spot pool only while hosted is down or stalled, and comes back when hosted is healthy again. The code is `scripts/hosted-switch.mjs`; its decision is tested in `scripts/test-hosted-switch.mjs`.

## What it changes

One repository variable, `SB_CI_RUNNER_PR`, and only between two values:

| Value | Meaning |
|---|---|
| `ubuntu-24.04` | hosted (the default) |
| `sagebrush-spot-pr` | the spot PR pool |

`ci.yml` and `app.yml` read `SB_CI_RUNNER_PR` only for the repository's own pull requests (`head.repo.full_name == github.repository`). A fork's pull request never reads it and always runs on hosted.

Out of scope, never written:
- `CI_RUNNER`: every job falls back to it, a fork's pull request included, so a fork's code would run on our machines.
- `SB_CI_RUNNER` (merge groups and master pushes) and `SB_CI_RUNNER_APP`: master and push CI stay where they are configured. Moving them is a separate decision.

The script refuses to write any other value. If the variable holds a value set by hand that is neither of the two, it is left alone. If one of the two is set by hand, the switch adopts it as its current mode.

## When it switches

To spot on any one trigger:

- **status**: githubstatus.com reports the Actions component as anything but `operational`.
- **wait**: the median wait of our hosted jobs is over 30 min, continuously for 15 min. A job's wait is created to started, or created to now while it is still queued.
- **stall**: more than 60 of our hosted jobs are queued, and none started in the last 10 min.

Back to hosted after 60 min with no trigger. A trigger during those 60 min restarts the clock, so a flickering status page switches once and stays on spot until it has been quiet for an hour.

A tick that can't read the status page or our jobs changes nothing. It neither starts nor ends a clean period.

While on spot, pull request jobs no longer queue on hosted. The wait and stall triggers then see only the jobs that always run hosted (forks', and the always-hosted jobs), which is the signal that hosted is back.

## Where it runs

One tick per run. Run it every 5 min with `node scripts/hosted-switch.mjs --live`. Without `--live` it is a dry run: it logs the decision and writes nothing.

State is kept in `$XDG_STATE_HOME/hosted-switch/state.json` (default `~/.local/state/…`), and every tick appends a JSON line to `log.jsonl` beside it. Both can be overridden with `--state` and `--log`.

- **Recommended: the ops host**, from a timer, as a long-running loop beside the runner manager. The switch exists for the hour when GitHub Actions isn't scheduling jobs, and a scheduled workflow is itself a GitHub Actions job: in a full Actions outage it wouldn't run at all, and in a degraded hour it would queue behind the backlog it is meant to detect.
- **Optional: a scheduled workflow** for the wait and stall triggers in partial slowdowns. It needs the same token as a secret, and adds nothing in a full outage.

If GitHub can't schedule any workflow, a runner label doesn't help either; that outage is pretest's (see the CI budget plan).

## The token

Reading jobs needs `actions: read`. Reading and writing the variable needs the repository permission **Variables: read and write**, which on a fine-grained token is repository-wide.

The token is passed as `GH_TOKEN`. The proposal, for security review: a fine-grained token, or a GitHub App installation token, limited to this one repository, with exactly Actions read and Variables read/write. It should be held only on the ops host and never in a workflow that pull request code can reach.

"Variables: write" covers every repository variable, so the one-variable limit is the script's own check, not the token's. Review whether that is acceptable, or whether the write should go through a narrower path.

## Turning it on

1. Merge the change that runs pull request jobs on hosted by default.
2. Set `SB_CI_RUNNER_PR=ubuntu-24.04`.
3. Run the switch as a dry run for a day and read its log.
4. Then run it with `--live`.

To turn it off, stop the timer. The variable keeps its last value; set it by hand if needed.
