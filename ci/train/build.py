"""Build a train candidate (design: merge-train-step2.md, section 5).

Given master's tip M0 and an ordered list of PRs (number, exact head sha), apply each PR as the squash commit it
would become, on top of the previous one: the tree is git's three-way merge of the PR head into the previous commit,
with their merge base, which is what GitHub's squash merge computes. A conflict, or a PR that touches a path the
train never lands (REFUSED), leaves that PR out and the build goes on. The result records M0, each step's head, tree
and commit (T1..Tk), and the PRs left out with why. The last commit carries the trailer `Train-Base: M0`.
"""
import os
import subprocess

# Paths the train never lands: they go by an admin merge at a train boundary, after a coordinator ruling posted on the
# PR (workflows: no Workflows permission; ci/train: the controller's own code, deployed only by William's tree pin).
REFUSED = (".github/workflows/", "ci/train/")
IDENTITY = {"GIT_AUTHOR_NAME": "sagebrush-train", "GIT_AUTHOR_EMAIL": "sagebrush-train@users.noreply.github.com",
            "GIT_COMMITTER_NAME": "sagebrush-train", "GIT_COMMITTER_EMAIL": "sagebrush-train@users.noreply.github.com"}


def git(repo, *args, env=None, check=True):
    e = dict(os.environ, **(env or {}))
    r = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, env=e)
    if check and r.returncode != 0:
        raise RuntimeError(f"git {args[0]}: exit {r.returncode}")
    return r


def refused(files):
    return sorted(f for f in files if f.startswith(REFUSED))


def guarded_trees(repo, tree):
    """The tree hashes of the refused paths in `tree` ('' for one that's absent): a step whose values differ from the
    previous step's changed a refused path, whatever the pull request's file list says (it caps at 3000 files)."""
    out = []
    for path in REFUSED:
        r = git(repo, "rev-parse", "-q", "--verify", f"{tree}:{path.rstrip('/')}", check=False)
        out.append(r.stdout.strip())
    return out


def build(repo, base, prs, files_of, cid, now="2000-01-01T00:00:00Z"):
    """prs: [(number, head)], already fetched into repo (refs/train-src/<n>); files_of(n) -> the PR's file list."""
    prev, steps, out = base, [], []
    env = dict(IDENTITY, GIT_AUTHOR_DATE=now, GIT_COMMITTER_DATE=now)
    for n, head in prs:
        got = git(repo, "rev-parse", "--verify", "-q", f"refs/train-src/{n}", check=False).stdout.strip()
        if got != head:
            out.append({"pr": n, "head": head, "why": "head moved" if got else "not fetched"})
            continue
        bad = refused(files_of(n))
        if bad:
            out.append({"pr": n, "head": head, "why": "touches a path the train never lands", "files": bad[:10]})
            continue
        r = git(repo, "merge-tree", "--write-tree", "--name-only", prev, head, check=False)
        if r.returncode != 0:
            names = [x for x in r.stdout.splitlines()[1:] if x and not x.startswith(("Auto-merging", "CONFLICT"))]
            out.append({"pr": n, "head": head, "why": "conflicts with master + the PRs ahead of it", "files": names[:10]})
            continue
        tree = r.stdout.splitlines()[0]
        if guarded_trees(repo, tree) != guarded_trees(repo, prev):
            out.append({"pr": n, "head": head, "why": "its merge changes a path the train never lands"})
            continue
        prev = git(repo, "commit-tree", tree, "-p", prev, "-m", f"train {cid}: #{n} at {head}", env=env).stdout.strip()
        steps.append({"pr": n, "head": head, "tree": tree, "commit": prev})
    tip = prev
    if steps:
        # (the last step again, with the trailer the pretest service reads: same tree and parent, so every prefix tree
        #  is unchanged)
        last = steps[-1]
        parent = steps[-2]["commit"] if len(steps) > 1 else base
        tip = git(repo, "commit-tree", last["tree"], "-p", parent,
                  "-m", f"train {cid}: #{last['pr']} at {last['head']}\n\nTrain-Base: {base}", env=env).stdout.strip()
        last["commit"] = tip
    return {"id": cid, "base": base, "steps": steps, "left_out": out, "tip": tip}
