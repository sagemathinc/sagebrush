"""The merge train controller (design: merge-train-step2.md). Runs on train-1 as the unprivileged `train` user, from
the release train-deploy unpacked (ci/train/ only; nothing else is imported or run).

This first version is SHADOW mode only (section 13, phase 2a): it never merges. Every poll it
  1. retries any train/* branch whose deletion failed earlier;
  2. if a candidate is in flight: on a timeout (6 h after its push) records it and cleans up, whatever the check API
     says; otherwise reads the `pretest` check run on exactly its tip posted by the pretest App, bound by its numeric id
     (config pretest_app_id; a same-name check from any other App, or on another head, never counts) and, once
     complete, records the outcome, the failed and missing jobs, and what GitHub's queue did with the same PRs, then
     deletes the branch;
  3. otherwise builds a candidate from master's tip and the first N entries of GitHub's merge queue (build.py) and
     pushes its tip to refs/heads/train/<id>, which the pretest service runs against the Train-Base trailer.
The candidate is saved as "pushing" before the push, so a restart between the push and the next save resumes it.
State: /var/lib/train-ctl/state.json (rewritten whole) and ledger.jsonl (one line per event). Landing (section 7) is a
later version, behind its own review; `mode` in config.json must be "shadow" here, anything else stops the controller.
"""
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build  # noqa: E402
import github  # noqa: E402

STATE_DIR = os.environ.get("TRAIN_STATE_DIR", "/var/lib/train-ctl")
REPO_DIR = os.path.join(STATE_DIR, "repo")
POLL = 60
N = 8
TIMEOUT = 6 * 3600


def load_config():
    with open(os.path.join(HERE, "config.json")) as f:
        c = json.load(f)
    if c.get("mode") != "shadow":
        raise SystemExit("config.json mode must be 'shadow' in this version: stopping")
    return c


def ledger(event, **kw):
    with open(os.path.join(STATE_DIR, "ledger.jsonl"), "a") as f:
        f.write(json.dumps({"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "event": event, **kw}) + "\n")


def load_state():
    try:
        with open(os.path.join(STATE_DIR, "state.json")) as f:
            st = json.load(f)
    except FileNotFoundError:
        st = {}
    st.setdefault("inflight", None)
    st.setdefault("seq", 0)
    st.setdefault("cleanup", [])
    return st


def save_state(st):
    p = os.path.join(STATE_DIR, "state.json")
    with open(p + ".tmp", "w") as f:
        json.dump(st, f, indent=1)
    os.replace(p + ".tmp", p)


def remote(cfg):
    return cfg.get("remote") or f"https://github.com/{cfg['repo']}"


def ensure_repo():
    if not os.path.isfile(os.path.join(REPO_DIR, "HEAD")):
        subprocess.run(["git", "init", "-q", "--bare", REPO_DIR], check=True)


def fetch(url, refspec):
    # (anonymous: a public repository; credentials only for pushes. A full clone, about 1.2 GiB: a partial one could
    #  lack blobs the merge or the push needs. One ref per call, so a missing pull ref can't block the others.)
    return subprocess.run(["git", "-C", REPO_DIR, "fetch", "-q", url, refspec], capture_output=True).returncode == 0


def push(gh, cfg, refspec):
    return subprocess.run(["git", "-C", REPO_DIR, "push", "-q", remote(cfg), refspec], capture_output=True,
                          env=dict(os.environ, **gh.git_env())).returncode == 0


def branch_exists(gh, cfg, cid):
    r = subprocess.run(["git", "-C", REPO_DIR, "ls-remote", remote(cfg), f"refs/heads/train/{cid}"],
                       capture_output=True, text=True)
    return r.returncode == 0 and bool(r.stdout.strip())


def start_candidate(gh, cfg, st):
    queued = gh.queue_entries(N)
    entries = [(n, h) for n, h, state in queued if state != "UNMERGEABLE"]
    skipped = [{"pr": n, "head": h, "why": "UNMERGEABLE in GitHub's queue"} for n, h, state in queued
               if state == "UNMERGEABLE"]
    if not entries:
        if skipped:
            ledger("empty", left_out=skipped)
        return
    ensure_repo()
    url = remote(cfg)
    if not fetch(url, "+refs/heads/master:refs/remotes/origin/master"):
        raise RuntimeError("fetch master failed")
    for n, _ in entries:
        subprocess.run(["git", "-C", REPO_DIR, "update-ref", "-d", f"refs/train-src/{n}"], capture_output=True)
        fetch(url, f"+refs/pull/{n}/head:refs/train-src/{n}")   # (a miss shows as "not fetched" in the build)
    base = build.git(REPO_DIR, "rev-parse", "refs/remotes/origin/master").stdout.strip()
    st["seq"] += 1
    cid = f"{time.strftime('%m%d%H%M', time.gmtime())}-{st['seq']}"
    cand = build.build(REPO_DIR, base, entries, cid)
    cand["left_out"] += skipped
    if not cand["steps"]:
        ledger("empty", id=cid, base=base, left_out=cand["left_out"])
        return
    cand["status"] = "pushing"
    st["inflight"] = cand
    save_state(st)                                  # (before the push: a restart then resumes this candidate)
    push_inflight(gh, cfg, st)


def push_inflight(gh, cfg, st):
    cand = st["inflight"]
    if branch_exists(gh, cfg, cand["id"]) or push(gh, cfg, f"{cand['tip']}:refs/heads/train/{cand['id']}"):
        cand["status"], cand["pushed_at"] = "pushed", time.time()
        ledger("candidate", id=cand["id"], base=cand["base"], prs=[s["pr"] for s in cand["steps"]], tip=cand["tip"],
               left_out=cand["left_out"])
    else:
        ledger("error", what=f"push of train/{cand['id']} failed; retried next poll")


SUMMARY_LINE = re.compile(r"^- (outcome|fail|missing): (.*)$")


def read_result(run):
    """The pretest line from a completed check run: output.text's JSON when it is an object, else what the summary
    states (outcome, and the fail and missing job lists). Anything unreadable gives outcome None, never an error."""
    out = run.get("output") or {}
    try:
        j = json.loads(out.get("text") or "null")
    except ValueError:
        j = None
    if isinstance(j, dict):
        return {"outcome": j.get("outcome"), "jobs": j.get("jobs"), "source": "text"}
    got = {"outcome": None, "fail": [], "missing": [], "source": "summary"}
    for line in (out.get("summary") or "").splitlines():
        m = SUMMARY_LINE.match(line.strip())
        if not m:
            continue
        k, v = m.groups()
        if k == "outcome":
            got["outcome"] = v.strip()
        else:
            got[k] = [x.strip() for x in re.sub(r" and \d+ more$", "", v).split(",") if x.strip()]
    return got


def queue_outcome(gh, prs):
    out = {}
    for n in prs:
        try:
            state, merged = gh.pr_state(n)
            out[str(n)] = "merged" if merged else state
        except github.GitHubError:
            out[str(n)] = "unknown"
    return out


def finish_candidate(gh, cfg, st):
    cand = st["inflight"]
    if cand.get("status") != "pushed":
        push_inflight(gh, cfg, st)
        return
    prs = [s["pr"] for s in cand["steps"]]
    if time.time() - cand["pushed_at"] > TIMEOUT:   # (first, so a failing check API can't hold a candidate forever)
        ledger("timeout", id=cand["id"], tip=cand["tip"], queue=queue_outcome(gh, prs))
        done(gh, cfg, st)
        return
    run = gh.check_run(cand["tip"], "pretest", cfg["pretest_app_id"])
    if not run or run.get("status") != "completed":
        return
    ledger("result", id=cand["id"], tip=cand["tip"], prs=prs, queue=queue_outcome(gh, prs), **read_result(run))
    done(gh, cfg, st)


def done(gh, cfg, st):
    st["cleanup"].append(st["inflight"]["id"])
    st["inflight"] = None
    retry_cleanup(gh, cfg, st)


def retry_cleanup(gh, cfg, st):
    left = []
    for cid in st["cleanup"]:
        if push(gh, cfg, f":refs/heads/train/{cid}") or not branch_exists(gh, cfg, cid):
            continue
        left.append(cid)
    if left:
        ledger("error", what=f"couldn't delete {len(left)} train branch(es); retried next poll")
    st["cleanup"] = left


def poll(gh, cfg, st):
    if st["cleanup"]:
        retry_cleanup(gh, cfg, st)
    if st["inflight"]:
        finish_candidate(gh, cfg, st)
    else:
        start_candidate(gh, cfg, st)


def main():
    cfg = load_config()
    # (shadow mode pushes only train/* branches and reads pull requests: no pull_requests write until landing)
    gh = github.GitHub.for_app(cfg["repo"], cfg["app_id"], cfg["installation_id"], cfg["kms_key_version"],
                               {"contents": "write", "pull_requests": "read"})
    st = load_state()
    ledger("start", mode=cfg["mode"])
    while True:
        try:
            poll(gh, cfg, st)
        except (github.GitHubError, RuntimeError, subprocess.CalledProcessError) as e:
            ledger("error", what=str(e)[:200])
        except Exception as e:  # (anything else is logged by class only and the loop goes on: never exit on a blip)
            ledger("error", what=type(e).__name__)
        save_state(st)
        time.sleep(POLL)


if __name__ == "__main__":
    main()
