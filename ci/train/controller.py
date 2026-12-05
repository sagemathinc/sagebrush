"""The merge train controller (design: merge-train-step2.md). Runs on train-1 as the unprivileged `train` user, from
the release train-deploy unpacked (ci/train/ only; nothing else is imported or run).

This first version is SHADOW mode only (section 13, phase 2a): it never merges. Every poll it
  1. reads master's tip and the first N entries of GitHub's merge queue;
  2. if no candidate is in flight, builds one from them (build.py: squash chain, refused paths and conflicts left out)
     and pushes its tip to refs/heads/train/<id> for the pretest service, which runs the full tier against the
     Train-Base trailer and posts its line on a `pretest` check run;
  3. when that check completes, records the outcome next to what GitHub's queue did with the same PRs, and deletes the
     branch.
State: /var/lib/train-ctl/state.json (rewritten whole) and ledger.jsonl (one line per event). Landing (section 7) is a
later version, behind its own review; `mode` in config.json must be "shadow" here, anything else stops the controller.
"""
import json
import os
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
            return json.load(f)
    except FileNotFoundError:
        return {"inflight": None, "seq": 0}


def save_state(st):
    p = os.path.join(STATE_DIR, "state.json")
    with open(p + ".tmp", "w") as f:
        json.dump(st, f, indent=1)
    os.replace(p + ".tmp", p)


def fetch(repo_url, refspecs):
    if not os.path.isdir(os.path.join(REPO_DIR, ".git")) and not os.path.isfile(os.path.join(REPO_DIR, "HEAD")):
        subprocess.run(["git", "init", "-q", "--bare", REPO_DIR], check=True)
    # (anonymous https: a public repository; credentials only for the push. A full clone, about 1.2 GiB: a partial one
    #  could lack blobs the merge or the push needs)
    subprocess.run(["git", "-C", REPO_DIR, "fetch", "-q", repo_url, *refspecs], check=True)


def start_candidate(gh, cfg, st):
    entries = [(n, h) for n, h, state in gh.queue_entries(N) if state != "UNMERGEABLE"][:N]
    if not entries:
        return
    url = f"https://github.com/{cfg['repo']}"
    fetch(url, ["+refs/heads/master:refs/remotes/origin/master"] + [f"+refs/pull/{n}/head:refs/train-src/{n}" for n, _ in entries])
    base = build.git(REPO_DIR, "rev-parse", "refs/remotes/origin/master").stdout.strip()
    st["seq"] += 1
    cid = f"{time.strftime('%m%d%H%M', time.gmtime())}-{st['seq']}"
    cand = build.build(REPO_DIR, base, entries, gh.pr_files, cid)
    if not cand["steps"]:
        ledger("empty", id=cid, base=base, left_out=cand["left_out"])
        return
    subprocess.run(["git", "-C", REPO_DIR, "push", "-q", url, f"{cand['tip']}:refs/heads/train/{cid}"],
                   check=True, env=dict(os.environ, **gh.git_env()))
    cand["pushed_at"] = time.time()
    st["inflight"] = cand
    ledger("candidate", id=cid, base=base, prs=[s["pr"] for s in cand["steps"]], tip=cand["tip"],
           left_out=cand["left_out"])


def finish_candidate(gh, cfg, st):
    cand = st["inflight"]
    run = gh.check_run(cand["tip"])
    if not run or run.get("status") != "completed":
        if time.time() - cand["pushed_at"] > 6 * 3600:
            ledger("timeout", id=cand["id"], tip=cand["tip"])
            done(gh, cfg, st)
        return
    try:
        line = json.loads((run.get("output") or {}).get("text") or "{}")
    except ValueError:
        line = {}
    ledger("result", id=cand["id"], tip=cand["tip"], outcome=line.get("outcome"), jobs=line.get("jobs"),
           prs=[s["pr"] for s in cand["steps"]])
    done(gh, cfg, st)


def done(gh, cfg, st):
    cand = st["inflight"]
    url = f"https://github.com/{cfg['repo']}"
    subprocess.run(["git", "-C", REPO_DIR, "push", "-q", url, f":refs/heads/train/{cand['id']}"],
                   check=False, env=dict(os.environ, **gh.git_env()))
    st["inflight"] = None


def main():
    cfg = load_config()
    # (shadow mode pushes only train/* branches and reads pull requests: no pull_requests write until landing)
    gh = github.GitHub.for_app(cfg["repo"], cfg["app_id"], cfg["installation_id"], cfg["kms_key_version"],
                               {"contents": "write", "pull_requests": "read"})
    st = load_state()
    ledger("start", mode=cfg["mode"])
    while True:
        try:
            if st["inflight"]:
                finish_candidate(gh, cfg, st)
            else:
                start_candidate(gh, cfg, st)
            save_state(st)
        except (github.GitHubError, RuntimeError, subprocess.CalledProcessError) as e:
            ledger("error", what=str(e)[:200])
        except Exception as e:  # (anything else is logged by class only and the loop goes on: never exit on a blip)
            ledger("error", what=type(e).__name__)
        time.sleep(POLL)


if __name__ == "__main__":
    main()
