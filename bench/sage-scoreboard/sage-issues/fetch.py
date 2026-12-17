"""Fetch sagemath/sage's open issues labelled "t: bug" into a local cache (never into this repository).

    python3 fetch.py            # incremental: issues updated since the last pull (a full pull the first time)
    python3 fetch.py --full     # everything again

GraphQL through the `gh` CLI (its own rate limit, separate from the shared REST quota), 100 issues a call, at most
MAX_CALLS calls a run. Each issue is kept as cache/issues/<number>.json: number, title, labels, body, updatedAt, url.
Issues closed since the last pull are dropped from the cache on a full pull (an incremental pull only sees open
issues, so `--full` now and then keeps the cache honest).

Clean room: only the issue's own title, labels and body are fetched. No comments, no linked PRs, no timeline.
"""
import argparse, datetime, json, os, subprocess, sys

CACHE = os.environ.get("SAGE_ISSUES_CACHE", os.path.expanduser("~/.cache/sagebrush-sage-issues"))
LABEL = "t: bug"
MAX_CALLS = 40

QUERY = """
query($after: String, $since: DateTime) {
  rateLimit { remaining }
  repository(owner: "sagemath", name: "sage") {
    issues(states: OPEN, labels: ["%s"], first: 100, after: $after,
           orderBy: {field: UPDATED_AT, direction: ASC}, filterBy: {since: $since}) {
      pageInfo { hasNextPage endCursor }
      nodes { number title url updatedAt body labels(first: 30) { nodes { name } } }
    }
  }
}""" % LABEL


def gql(after, since):
    cmd = ["gh", "api", "graphql", "-f", "query=" + QUERY]
    if after:
        cmd += ["-f", "after=" + after]
    if since:
        cmd += ["-f", "since=" + since]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("gh api graphql failed: " + r.stderr.strip()[:300])
    return json.loads(r.stdout)["data"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true")
    a = ap.parse_args()
    idir = os.path.join(CACHE, "issues")
    os.makedirs(idir, exist_ok=True)
    state_path = os.path.join(CACHE, "state.json")
    state = json.load(open(state_path)) if os.path.exists(state_path) and not a.full else {}
    since = state.get("last_pull")
    started = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    after, calls, seen = None, 0, set()
    while True:
        if calls >= MAX_CALLS:
            sys.exit("stopped at %d calls (MAX_CALLS); rerun to continue" % calls)
        d = gql(after, since)
        calls += 1
        page = d["repository"]["issues"]
        for n in page["nodes"]:
            rec = {"number": n["number"], "title": n["title"], "url": n["url"], "updatedAt": n["updatedAt"],
                   "labels": [l["name"] for l in n["labels"]["nodes"]], "body": n["body"] or ""}
            with open(os.path.join(idir, "%d.json" % n["number"]), "w") as f:
                json.dump(rec, f)
            seen.add(n["number"])
        if not page["pageInfo"]["hasNextPage"]:
            break
        after = page["pageInfo"]["endCursor"]
    if a.full or not since:
        # (a full pull saw every open bug: drop cached issues that are closed or relabelled now)
        for name in os.listdir(idir):
            if name.endswith(".json") and int(name[:-5]) not in seen:
                os.remove(os.path.join(idir, name))
    json.dump({"last_pull": started, "full": bool(a.full or not since)}, open(state_path, "w"))
    print("%d issues fetched in %d calls (rate limit left: %s); cache has %d"
          % (len(seen), calls, d["rateLimit"]["remaining"], len(os.listdir(idir))))


if __name__ == "__main__":
    main()
