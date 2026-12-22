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


EXC_NAME = r"(\w*(?:Error|Exception|Warning|Interrupt)|StopIteration)"
TB_HEADER = re.compile(r"Traceback \(most recent")
TB_SEPARATOR = re.compile(r"^\s*-{20,}\s*$")  # IPython's, only when the next line is a header
# a frame: 'File "x.py", line N', IPython 8's 'File x.py:N, in f', a "---->" marker, or an ipython-input frame
TB_FRAME = re.compile(r'^\s*File "[^"]*", line \d+|^\s*File \S+:\d+, in |^\s*-+>\s*\d+\s|<ipython-input-')
# a frame line outside a recognised traceback (a snipped one): a path ending .py/.pyx followed by "in <name>(",
# or a cythonized-source reference. Prose such as "I ran example.py in Sage 10.10." matches neither.
STRAY_FRAME = re.compile(r"\S\.pyx?\s+in\s+[\w.<>]+\(|\(build/cythonized/|\.pyx?:\d+\)?\s*$")
TB_END = re.compile(r"^\s*" + EXC_NAME + r"(:|\s*$)")
# a traceback never continues past a code fence or a new prompt (those always survive)
# (~~~ at any indent is a fence, unless the line is only ~ and ^ with a ^: a Python 3.11+ traceback marker)
TB_STOP = re.compile(r"^\s*(```|~~~(?![~^]*\^[~^]*\s*$)|\{\{\{|\}\}\}|sage:|>>>|In \[\d*\]:)")


STRAY_LOOKAHEAD = 30


def stray_end(lines, start):
    """The index of the exception line ending a snipped traceback whose frame line precedes start, or None."""
    for j in range(start, min(len(lines), start + STRAY_LOOKAHEAD)):
        if TB_END.match(lines[j]):
            return j
        if TB_STOP.match(lines[j]):
            return None
    return None


def sanitize(body):
    """The body with every traceback reduced to its exception type's name, and nothing else changed.

    A traceback starts at a "Traceback (most recent ...)" header, or an IPython separator line immediately followed
    by one. Its lines (they quote source) are dropped up to its exception line, which is kept as the type's name
    alone; it also stops, with nothing kept, at a code fence or a prompt (sage:, >>>, In [n]:), so it never swallows
    a following session.
    A frame line with no header ('File "x.py", line N', 'File x.py:N, in f', a "---->" marker, an ipython-input
    frame, or "x.py in f(": a snipped traceback) starts one only when an exception line follows within
    STRAY_LOOKAHEAD lines, before a fence or a prompt. Otherwise the frame line and the indented source lines under
    it are dropped, and the first unindented line after them is kept.
    Ordinary text, including a Markdown heading underlined with hyphens and prose that mentions a .py file, is kept
    as is."""
    lines = body.replace("\r\n", "\n").split("\n")
    out, inside, frame_indent = [], False, None
    for i, line in enumerate(lines):
        if inside:
            m = TB_END.match(line)
            if m:
                out.append(m.group(1))
                inside = False
            elif TB_STOP.match(line):
                out.append(line)
                inside = False
            continue
        if frame_indent is not None:
            # (the source lines under a frame with no exception line: indented deeper than the frame)
            if line.strip() and len(line) - len(line.lstrip()) > frame_indent and not TB_STOP.match(line):
                continue
            if not line.strip():
                # (a blank line inside the frame's source: the frame goes on if the next line is still under it)
                nxt_line = next((l for l in lines[i + 1:] if l.strip()), "")
                if len(nxt_line) - len(nxt_line.lstrip()) > frame_indent and not TB_STOP.match(nxt_line):
                    continue
            frame_indent = None
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        if TB_HEADER.search(line) or (TB_SEPARATOR.match(line) and TB_HEADER.search(nxt)):
            inside = True
            continue
        if TB_FRAME.search(line) or STRAY_FRAME.search(line):
            if stray_end(lines, i + 1) is not None:
                inside = True
            else:
                frame_indent = len(line) - len(line.lstrip())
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
