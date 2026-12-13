"""The master promoter: fast-forwards master to a snapshot of `next` that both full CI workflows passed (PROMOTE.md).
Runs on train-1 as the unprivileged `train` user, from the release train-deploy unpacked (ci/train/ only), with the
train App's installation token from github.py (a JWT signed by Cloud KMS via the VM's metadata server; no key file).

Each poll, in this order, and any doubt is "no promotion this poll":
  1. ci.yml: the newest completed workflow_dispatch run on branch next (cancelled runs skipped). Its head_sha is S;
     it must have concluded success.
  2. app.yml: the newest workflow_dispatch run on branch next with head_sha == S. None, or not completed: wait.
     Not success: no promotion of S.
  3. compare master...S must be "ahead" (master is an ancestor of S). "identical": nothing to do; "behind" or
     "diverged": refused, logged loudly. The master sha it compared is master_before.
  4. compare S...next must be "ahead" or "identical" (S is still on next).
  5. master's ref is read again right before the write; if it isn't master_before any more: abort this poll.
  6. live only: PATCH /repos/{repo}/git/refs/heads/master {"sha": S, "force": false}, and the response's object.sha
     must be S. That is the one write in this module: one constant ref, force always false (fast-forward only; GitHub
     itself rejects a non-fast-forward update then, and ruleset 28320357 blocks one whatever the request says).
With config "promote": {"live": false} (the default; anything but the JSON value true is not live) every step but the
write runs and the decision "would-promote" is logged. The controller's mode check doesn't apply here: this module
reads config.json's promote section only, plus repo, app_id, installation_id and kms_key_version.

TOKEN PERMISSIONS, for the reviewer to rule on: {"contents": "write", "actions": "read"}. contents:write is the ref
update. actions:read is a DEVIATION from "contents:write only": the workflow runs API (steps 1 and 2) needs it on a
token that names its permissions. The repository is public, so the same run data is readable anonymously; a
separate unauthenticated client would avoid the extra scope at the cost of a second code path and a 60/hour rate
limit. Kept on the one token here for simplicity.

State: /var/lib/train-ctl/promote-state.json (promoted shas, and attempts per S: at most MAX_ATTEMPTS writes of one
S, then a human looks) and promote.jsonl (one line per decision: ts, decision, S, master_before, run ids, a fixed
reason). Neither ever holds a token or a response body: only shas, run ids and known status words.
Usage: python3 -I promote.py [--once]
"""
import fcntl
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import github  # noqa: E402

STATE_DIR = os.environ.get("TRAIN_STATE_DIR", "/var/lib/train-ctl")
BRANCH = "next"
MASTER_REF = "refs/heads/master"          # (the only ref this module ever writes)
MAX_ATTEMPTS = 3
MIN_POLL = 60
SHA = re.compile(r"^[0-9a-f]{40}$")
COMPARE = {"ahead", "identical", "behind", "diverged"}
# a run whose conclusion isn't one of these is logged as "other", so an unexpected string never reaches the log
CONCLUSIONS = {"success", "failure", "cancelled", "skipped", "timed_out", "action_required", "neutral", "stale",
               "startup_failure", None}


def load_config():
    with open(os.path.join(HERE, "config.json")) as f:
        c = json.load(f)
    p = c.get("promote")
    if not isinstance(p, dict):
        raise SystemExit("config.json has no promote section: stopping")
    poll = p.get("poll", 300)
    if not isinstance(poll, int) or isinstance(poll, bool) or poll < MIN_POLL:
        raise SystemExit(f"config.json promote.poll must be an integer >= {MIN_POLL}: stopping")
    return c


def is_live(cfg):
    return cfg["promote"].get("live") is True       # (only the JSON value true; "true", 1, ... are shadow)


def log(decision, **kw):
    with open(os.path.join(STATE_DIR, "promote.jsonl"), "a") as f:
        f.write(json.dumps({"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "decision": decision, **kw})
                + "\n")


def load_state():
    try:
        with open(os.path.join(STATE_DIR, "promote-state.json")) as f:
            st = json.load(f)
    except FileNotFoundError:
        st = {}
    st.setdefault("promoted", [])
    st.setdefault("attempts", {})
    return st


def save_state(st):
    st["promoted"] = st["promoted"][-50:]
    p = os.path.join(STATE_DIR, "promote-state.json")
    with open(p + ".tmp", "w") as f:
        json.dump(st, f, indent=1)
    os.replace(p + ".tmp", p)


def sha(x):
    return x if isinstance(x, str) and SHA.match(x) else None


def word(x, known):
    return x if x in known else "other"


def runs(gh, repo, workflow, **params):
    """The workflow_dispatch runs of `workflow` on branch next, filtered again here on what was asked server-side."""
    rs = gh.get(f"/repos/{repo}/actions/workflows/{workflow}/runs", branch=BRANCH, event="workflow_dispatch",
                per_page=10, **params).get("workflow_runs") or []
    return [r for r in rs if isinstance(r, dict) and r.get("head_branch") == BRANCH
            and r.get("event") == "workflow_dispatch" and sha(r.get("head_sha")) and isinstance(r.get("id"), int)]


def newest(rs):
    return max(rs, key=lambda r: str(r.get("created_at") or "")) if rs else None


def compare(gh, repo, base, head):
    """(status, base sha) of compare base...head; a status outside the four known words is "other"."""
    j = gh.get(f"/repos/{repo}/compare/{base}...{head}", per_page=1)
    st = word(j.get("status"), COMPARE)
    if st == "ahead" and j.get("behind_by") != 0:      # (ahead means behind_by 0; anything else is not trusted)
        st = "other"
    return st, sha((j.get("base_commit") or {}).get("sha"))


def poll(gh, cfg, st):
    """One pass of steps 1-6; returns the decision it logged."""
    repo = cfg["repo"]
    out = {}

    def decide(decision, why, **kw):
        out.update(kw)
        log(decision, why=why, **out)
        return decision

    # 1. ci.yml
    ci = newest([r for r in runs(gh, repo, "ci.yml", status="completed")
                 if r.get("status") == "completed" and r.get("conclusion") != "cancelled"])
    if not ci:
        return decide("wait", "no completed ci.yml run on next")
    S = ci["head_sha"]
    out.update(S=S, ci_run=ci["id"])
    if ci.get("conclusion") != "success":
        return decide("no", "ci.yml not green", ci=word(ci.get("conclusion"), CONCLUSIONS))
    if S in st["promoted"]:
        return decide("done", "S already promoted")
    if st["attempts"].get(S, 0) >= MAX_ATTEMPTS:
        return decide("gave-up", f"{MAX_ATTEMPTS} failed writes of S: a human looks")

    # 2. app.yml at exactly S
    app = newest([r for r in runs(gh, repo, "app.yml", head_sha=S)
                  if r["head_sha"] == S and r.get("conclusion") != "cancelled"])
    if not app:
        return decide("wait", "no app.yml run at S")
    out["app_run"] = app["id"]
    if app.get("status") != "completed":
        return decide("wait", "app.yml at S not completed")
    if app.get("conclusion") != "success":
        return decide("no", "app.yml not green at S", app=word(app.get("conclusion"), CONCLUSIONS))

    # 3. master is an ancestor of S
    status, master_before = compare(gh, repo, "master", S)
    out["master_before"] = master_before
    if status == "identical":
        return decide("none", "master is already S")
    if status != "ahead" or not master_before:
        return decide("REFUSE", "master is not an ancestor of S", compare=status)

    # 4. S is still on next
    status, base = compare(gh, repo, S, BRANCH)
    if status not in ("ahead", "identical") or base != S:
        return decide("REFUSE", "S is not on next", compare=status)

    # 5. master unchanged since step 3
    ref = gh.get(f"/repos/{repo}/git/ref/heads/master")
    if ref.get("ref") != MASTER_REF or sha((ref.get("object") or {}).get("sha")) != master_before:
        return decide("abort", "master moved since the check")

    if not is_live(cfg):
        return decide("would-promote", "shadow: promote.live is not true")

    # 6. the write
    st["attempts"][S] = st["attempts"].get(S, 0) + 1
    save_state(st)                                      # (before the write: a crash still counts as an attempt)
    try:
        got = fast_forward_master(gh, repo, S)
    except github.GitHubError as e:
        return decide("ERROR", "the ref update failed", error=str(e)[:200])
    if got != S:
        return decide("ERROR", "the ref update answered another sha", got=got)
    st["promoted"].append(S)
    st["attempts"].pop(S, None)
    return decide("PROMOTED", "master fast-forwarded to S")


def fast_forward_master(gh, repo, S):
    """The one write: refs/heads/master to S, never forced. Returns the sha GitHub says the ref is at now."""
    if not sha(S):
        raise github.GitHubError("not a sha")
    j = gh.patch(f"/repos/{repo}/git/{MASTER_REF}", {"sha": S, "force": False})
    if j.get("ref") != MASTER_REF:
        return None
    return sha((j.get("object") or {}).get("sha"))


def main(argv):
    once = argv[1:] == ["--once"]
    if argv[1:] and not once:
        raise SystemExit("usage: promote.py [--once]")
    cfg = load_config()
    lock = open(os.path.join(STATE_DIR, "promote.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)   # (one promoter at a time)
    except OSError:
        raise SystemExit("another promote.py holds the lock: stopping") from None
    gh = github.GitHub.for_app(cfg["repo"], cfg["app_id"], cfg["installation_id"], cfg["kms_key_version"],
                               {"contents": "write", "actions": "read"})
    st = load_state()
    log("start", live=is_live(cfg))
    while True:
        try:
            poll(gh, cfg, st)
        except github.GitHubError as e:
            log("ERROR", why=str(e)[:200])
        except Exception as e:  # (anything else by class only, and the loop goes on)
            log("ERROR", why=type(e).__name__)
        save_state(st)
        if once:
            return
        time.sleep(cfg["promote"]["poll"])


if __name__ == "__main__":
    main(sys.argv)
