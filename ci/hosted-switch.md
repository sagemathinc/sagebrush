# The hosted-runner switch

Pull request CI runs on GitHub's hosted runners by default; they are free on our plan. It moves to our own spot pool only while hosted is down or stalled, and comes back when hosted is healthy again.

- Code: `scripts/hosted-switch.mjs`. Its decision, input parsing and App JWT are tested in `scripts/test-hosted-switch.mjs`.
- Units: `ci/hosted-switch.service` and `ci/hosted-switch.timer`.

## What it changes

One repository variable, `SB_CI_RUNNER_PR`, and only between two values:

| Value | Meaning |
|---|---|
| `ubuntu-24.04` | hosted (the default) |
| `sagebrush-spot-pr` | the spot PR pool |

Never written:
- `CI_RUNNER`;
- `SB_CI_RUNNER` (merge groups and master pushes) and `SB_CI_RUNNER_APP`, so master and push CI stay where they are configured;
- any other value. `setVariable` throws on anything but the two values.

Before deciding, each tick reads the variable:
- If it holds one of the two values, that is the current mode. One set by hand is adopted, and the adoption counts as a switch for the dwell.
- Anything else is a manual override. The switch writes nothing and raises an alert.

## When it switches

To spot on any one trigger:

- **status**: githubstatus.com reports the Actions component as anything but `operational`.
- **wait**: the median wait of our hosted jobs is over 30 min, continuously for 15 min. A job's wait is created to started, or created to now while it is still queued.
- **stall**: more than 60 of our hosted jobs are queued, and none started in the last 10 min.

Back to hosted after 60 min with no trigger. A trigger during those 60 min restarts the clock.

Brakes on every switch:
- **Dwell**: at least 30 min in a state before the next switch.
- **Daily cap**: at most 6 switches in any 24 h. A switch that is due past the cap is not made; it is an alert.

Input is untrusted:
- https only, a timeout (20 s), a size cap (512 KB for the status page, 2 MB per API response), redirects refused;
- a strict shape: exactly one `Actions` component with a known status, and every job with string labels and ISO times.

An unreachable or malformed read is no signal. The tick changes nothing, and neither starts nor ends a clean period.

While on spot, pull request jobs no longer queue on hosted. The wait and stall triggers then see only the jobs that always run hosted, which is the signal that hosted is back.

## Every write and every alert is recorded

Each tick appends one JSON line to `log.jsonl` in the state directory. It records:
- the time;
- the variable's value;
- the decision and its reason (the signals);
- for a write, `wrote: {variable, old, new}`;
- any alert or error.

If `HOSTED_SWITCH_ISSUE` names an issue, each write is posted there as a comment ("old -> new at time. reason."), and so is each alert, once per 6 h per alert text. The post uses the same App token, which then needs Issues: write. Pin that issue for the team.

## Auth: a dedicated GitHub App

There is no personal or long-lived token. Each tick:
1. signs a JWT (RS256, 9 min) with the App's private key;
2. mints a 1-h installation token for this repository only, asking for exactly `actions: read`, `variables: write` (and `issues: write` when an issue is configured);
3. drops the token at exit.

Neither the key nor a token is logged or written; error messages carry only paths and HTTP statuses.

**Creating the App is William's step** (an organisation admin). Nothing has been created yet.
1. Organisation settings → Developer settings → GitHub Apps → New GitHub App.
   - Name: e.g. `sagebrush-hosted-switch`.
   - Homepage: the repository URL.
   - Webhook: untick Active.
2. Repository permissions:
   - Actions: Read-only;
   - Variables: Read and write;
   - Issues: Read and write (only if alerts go to an issue);
   - everything else: No access.
   - Organisation and account permissions: none.
3. "Where can this GitHub App be installed": Only on this account. Create.
4. Note the App ID. Under Private keys, Generate a private key; a `.pem` downloads.
5. Install App → the organisation → Only select repositories → `sagebrush`. The installation ID is the number at the end of the installation's settings URL.
6. On the ops host, as root:
   ```
   install -d -m 0700 -o root -g root /etc/hosted-switch
   install -m 0400 -o root -g root <downloaded>.pem /etc/hosted-switch/app-key.pem
   ```
   Then delete the downloaded copy. Write `/etc/hosted-switch/env` (0644, no secret):
   ```
   HOSTED_SWITCH_APP_ID=<app id>
   HOSTED_SWITCH_INSTALLATION_ID=<installation id>
   HOSTED_SWITCH_ISSUE=<pinned issue number, optional>
   HOSTED_SWITCH_FLAGS=
   ```
7. Rotation: generate a new key in the App's settings, replace `app-key.pem`, then delete the old key there. Revocation: delete the key, or suspend or uninstall the App.

The variable write is the only repository-wide power the App has: "Variables: write" covers every repository variable. The one-variable, two-value limit is therefore the script's own check, plus the narrow App. That is why the key lives only on the ops host, behind `LoadCredential`.

## Where it runs: the ops host

The recommended setup is the ops host, from a systemd timer. A scheduled workflow is itself a GitHub Actions job: in a full Actions outage it wouldn't run at all, and in a degraded hour it would queue behind the backlog it is meant to detect. A workflow form is not provided.

- `hosted-switch.timer` runs `hosted-switch.service` every 5 min.
- The service runs one tick as the unprivileged system user `hosted-switch`:
  ```
  useradd --system --no-create-home --shell /usr/sbin/nologin hosted-switch
  ```
- `LoadCredential` hands it a private read-only copy of the key; the 0400 root-owned original is readable by nothing else.
- It keeps its state in `StateDirectory=hosted-switch` (0700), and runs under `ProtectSystem=strict`, `ProtectHome`, no capabilities, and only IP and local sockets.
- It is a dry run unless the env file sets `HOSTED_SWITCH_FLAGS=--live`.
- It expects a checkout of this repository at `/opt/sagebrush` (adjust `WorkingDirectory` and `ExecStart` otherwise) and Node 22 or later.

```
cp ci/hosted-switch.service ci/hosted-switch.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now hosted-switch.timer
journalctl -u hosted-switch.service      # or /var/lib/hosted-switch/log.jsonl
```

If GitHub can't schedule any workflow, a runner label doesn't help either; that outage is pretest's (see the CI budget plan).

## Required ci.yml guard (separate PR)

Not part of this change: ci.yml is edited by another open PR, so this guard follows as its own PR after that one.

### How runs-on is computed today (origin/master at bca7cc3c)

Pull request workflows read the runner variables like this:

- **ci.yml, 27 jobs.** `runs-on` is the expression below. `SB_CI_RUNNER_PR` is read only for a same-repository pull request (`head.repo.full_name == github.repository`).
  ```
  github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_RUNNER != '' && (merge_group or push to master) && vars.SB_CI_RUNNER
  || github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_RUNNER_PR != '' && github.event_name == 'pull_request'
     && github.event.pull_request.head.repo.full_name == github.repository && vars.SB_CI_RUNNER_PR
  || vars.CI_RUNNER || 'ubuntu-24.04'
  ```
- **ci.yml, 8 jobs.** `records`, `checks`, `webkit`, `web-browser`, `engine-native`, `engine-cpython`, `export-controls` and `lookalike-controls` use `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}`.
- **ci.yml, the rest.** 8 jobs are fixed to `ubuntu-24.04`, plus one each on `macos-15` and `windows-latest`.
- **optional.yml** (`packages`, on `pull_request`) and **cloud-selfhost.yml** (`compare`, on `pull_request`) use `vars.CI_RUNNER || 'ubuntu-24.04'`.
- **app.yml**'s four jobs read `SB_CI_RUNNER_PR` only for same-repository pull requests, and fall back to `ubuntu-latest`. They never read `CI_RUNNER`.

What that means:
- **`SB_CI_RUNNER_PR`:** already only read for same-repository pull requests. This switch cannot put a fork's code on our runners.
- **`CI_RUNNER`:** in the 27 + 8 ci.yml jobs and the two other jobs above, a fork's pull request falls through to it. The guarantee that forks run hosted holds today only because `CI_RUNNER` is unset (it is: the repository has `SB_CI_RUNNER`, `SB_CI_RUNNER_APP` and `SB_CI_RUNNER_PR` only). Setting `CI_RUNNER` would put every fork pull request's jobs on that label.

### Proposed diff

Make "a fork's pull request always runs hosted" hold whatever the variables say. In every `runs-on` of a workflow triggered by `pull_request` (ci.yml, optional.yml, cloud-selfhost.yml), replace the `CI_RUNNER` fallback so it is never read for a fork's pull request:

```diff
-    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}
+    runs-on: ${{ (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) && vars.CI_RUNNER || 'ubuntu-24.04' }}
```

and in the 27 long expressions in ci.yml, the same at their tail:

```diff
-      ... && vars.SB_CI_RUNNER_PR || vars.CI_RUNNER || 'ubuntu-24.04' }}
+      ... && vars.SB_CI_RUNNER_PR || (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) && vars.CI_RUNNER || 'ubuntu-24.04' }}
```

`A && vars.CI_RUNNER || 'ubuntu-24.04'` is `'ubuntu-24.04'` whenever `A` is false or `CI_RUNNER` is empty, so a fork's pull request gets the hosted label in every case. Same-repository pull requests and every other event are unchanged.

A test should pin this: a script that parses each `pull_request` workflow's `runs-on` and fails if `vars.CI_RUNNER` appears without the fork condition in front of it. The `SB_CI_RUNNER_PR` reads already carry their same-repository condition.

## Turning it on

1. Merge the change that runs pull request jobs on hosted by default, and the ci.yml guard above.
2. Set `SB_CI_RUNNER_PR=ubuntu-24.04`.
3. William creates the App, then installs the key and the env file as described above.
4. Install the units, and run as a dry run (`HOSTED_SWITCH_FLAGS=` empty) for a day. Read `log.jsonl`.
5. Set `HOSTED_SWITCH_FLAGS=--live`.

To turn it off: `systemctl disable --now hosted-switch.timer`. The variable keeps its last value; set it by hand if needed (a value other than the two also makes a running switch stand down, with an alert).
