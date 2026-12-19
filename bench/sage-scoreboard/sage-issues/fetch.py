"""Fetch sagemath/sage's open issues labelled "t: bug" into a local cache (never into this repository).

    python3 fetch.py            # incremental: issues updated since the last pull (a full pull the first time)
    python3 fetch.py --full     # everything again

GraphQL through the `gh` CLI (its own rate limit, separate from the shared REST quota), 100 issues a call, at most
MAX_CALLS calls a run. Each issue is kept as cache/issues/<number>.json: number, title, labels, body, updatedAt, url.
Issues closed since the last pull are dropped from the cache on a full pull (an incremental pull only sees open
issues, so `--full` now and then keeps the cache honest).

Clean room: only the issue's own title, labels and body are fetched. No comments, no linked PRs, no timeline. Every
body is SANITIZED BEFORE IT IS STORED: traceback text (frames, source lines, markers) quotes Sage's source, so a
traceback is reduced to its exception type alone (`sanitize`). `--resanitize` rewrites an existing cache in place.
"""
import argparse, datetime, json, os, re, subprocess, sys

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


EXC_NAME = r"(\w+(?:Error|Exception|Warning|Interrupt)|StopIteration)"
# (a traceback starts at its header, an IPython separator, a frame line or a frame marker)
TB_START = re.compile(r"Traceback \(most recent|^\s*-{20,}\s*$|^\s*File \"|^\s*-+>\s*\d+|<ipython-input-|"
                      r"\.pyx?\b.* in \w+|\.pyx?:\d+")
TB_END = re.compile(r"^" + EXC_NAME + r"(:|\s*$)")


def sanitize(body):
    """The body with every traceback reduced to its exception type's name on a line of its own. Lines from a
    traceback's start to its exception line are dropped (they quote source); a traceback with no exception line is
    dropped whole. Nothing else changes."""
    out, inside = [], False
    for line in body.replace("\r\n", "\n").split("\n"):
        if inside:
            m = TB_END.match(line)
            if m:
                out.append(m.group(1))
                inside = False
            continue
        if TB_START.search(line):
            inside = True
            continue
        out.append(line)
    return "\n".join(out)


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
    ap.add_argument("--resanitize", action="store_true", help="sanitize every cached body in place, fetch nothing")
    a = ap.parse_args()
    idir = os.path.join(CACHE, "issues")
    os.makedirs(idir, exist_ok=True)
    if a.resanitize:
        n = 0
        for name in os.listdir(idir):
            p = os.path.join(idir, name)
            rec = json.load(open(p))
            clean = sanitize(rec["body"])
            if clean != rec["body"]:
                rec["body"] = clean
                with open(p, "w") as f:
                    json.dump(rec, f)
                n += 1
        print("resanitized %d of %d cached issues" % (n, len(os.listdir(idir))))
        return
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
                   "labels": [l["name"] for l in n["labels"]["nodes"]], "body": sanitize(n["body"] or "")}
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
