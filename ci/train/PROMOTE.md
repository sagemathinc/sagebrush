# The master promoter (ci/train/promote.py): notes for the security review

The model: reviewed trains land on `next`. Every hour ci.yml and app.yml run on `next` (workflow_dispatch). When
both are green at one sha S, the promoter fast-forwards `master` to S. William authorised this for the train App
(app_id 6066122, installation 189191657) until 2027. The steps and their order are in promote.py's docstring.

## What the token can do

The promoter mints an installation token for `sagemathinc/sagebrush` only, with
`{"contents": "write", "actions": "read"}`. The JWT is signed by Cloud KMS through train-1's metadata-server
credential, so no key file exists anywhere.

- `contents: write` lets the token write any branch or tag, create commits through the API and edit files. Rulesets
  limit what it can do to protected refs: without a bypass it can't update `master`. The promoter's code uses this
  scope for exactly one request: `PATCH /repos/sagemathinc/sagebrush/git/refs/heads/master` with
  `{"sha": S, "force": false}`. The ref is a constant and `force` is the literal `False`. A test reads the source to
  check both, and other tests check the request body.
- `actions: read` lets the token list workflow runs, which steps 1 and 2 need. **This departs from "contents:write
  only", and SEC should rule on it.** It only reads, and the repository is public. The alternative is an
  unauthenticated client for the run lists, which means a second HTTP path and a limit of 60 requests an hour.
- The controller already mints tokens from the same App with contents:write. So promote.py adds no new capability to
  the App or to train-1. The only new power comes from the ruleset bypass below.

Anyone who can run code as `train` on train-1, or as its service account `train-lander`, can already mint this
token. Once the bypass exists, they could also fast-forward master to any descendant of master that is reachable
in the repository. They could not rewrite master's history (see below).

## Why fast-forward only

A fast-forward can only add commits that already passed review on `next`. It can never drop or rewrite anything
already on master. The promoter enforces this three ways, and any one of them is enough:

1. It checks before writing. `compare master...S` must be `ahead` with `behind_by == 0`. `compare S...next` must be
   `ahead` or `identical`. Master's ref is read again right before the write and must not have changed.
2. It sends `force: false`. GitHub then rejects any update that isn't a fast-forward (HTTP 422).
3. The ruleset `protect-master-history` (id 28320357) has the `non_fast_forward` rule, and the promoter gets no bypass
   for it.

## The ruleset bypass (added at go-live, by William, not in this change)

Proposed entry on ruleset 26814039 `protect`:

```json
{"actor_id": 6066122, "actor_type": "Integration", "bypass_mode": "always"}
```

This lets the train App update `master` without the checks `protect` requires, such as a pull request and status
checks. That is the point: the gate becomes "ci.yml and app.yml green at S on next" instead. Ruleset
`protect-master-history` (28320357) keeps its `non_fast_forward` rule and gets **no** bypass entry. So even with this
bypass the App can't force-push, delete master or rewrite its history. The worst a stolen token could do is
fast-forward master to some commit that descends from it.

Before go-live, SEC should check:
- that 28320357 still holds `non_fast_forward` (and `deletion`, if it has it now) with an empty bypass list;
- that `bypass_mode` should be `always` rather than `pull_request`. The promoter doesn't open pull requests, so
  `pull_request` would not work.

## Running it on train-1 (example, as the `train` user)

Shadow first: `"promote": {"live": false, "poll": 300}` in config.json, which is how it ships. Every decision lands
in `/var/lib/train-ctl/promote.jsonl`, and `would-promote` lines show what live mode would have done. To go live,
deploy a reviewed release with `"live": true`, after the bypass above is in place.

```ini
# /etc/systemd/system/train-promote.service
[Unit]
Description=sagebrush master promoter (fast-forward master to a green next)
After=network-online.target
Wants=network-online.target

[Service]
User=train
Group=train
WorkingDirectory=/opt/train-deploy/ci/train
ExecStart=/usr/bin/python3 -I /opt/train-deploy/ci/train/promote.py
Restart=on-failure
RestartSec=60
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=/var/lib/train-ctl

[Install]
WantedBy=multi-user.target
```

For a single check by hand, run `sudo -u train python3 -I /opt/train-deploy/ci/train/promote.py --once`. An
exclusive lock on `/var/lib/train-ctl/promote.lock` stops two promoters from running at once. Adjust
`/opt/train-deploy` to wherever train-deploy is unpacked for the controller.
