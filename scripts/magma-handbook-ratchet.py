#!/usr/bin/env python3
"""The Magma Handbook corpus ratchet: run every worked example of the Magma 2.18
Handbook through Sagebrush's Magma mode, compare each scored cell with Magma
2.18-5's own output, and compare the examples that match with the expected list.

  python3 scripts/magma-handbook-ratchet.py [--corpus DIR] [--cli dist/src/cli.js] [--jobs N]
      [--timeout S] [--only ID,ID] [--json OUT.json] [--write-expected]

The corpus is NOT in this repository: the Handbook's examples are copyright the
Computational Algebra Group (Sydney) and not redistributable.  It is a frozen
directory (cases.jsonl, MANIFEST.json; sha256 pinned below) kept privately: on
the hosts' VM image next to Magma, or given with --corpus or
$SAGEBRUSH_MAGMA_HANDBOOK.  Each case holds one example's program, with a
marker printed after each cell, and the output Magma 2.18-5 printed for each
cell (Magma run twice as a black box; a cell whose two runs differ is not
scored).  This script and test/magma-handbook-expected.txt hold no Handbook
text: example ids only.

Each case's program goes to `node CLI --magma` on standard input (a session:
an error is reported and the input goes on), in an empty directory of its
own, with a 60 s limit.  Its output is split at the markers, and each scored
cell is compared with Magma's after this normalisation only: trailing spaces
and tabs on each line, blank lines at a cell's start and end, and the
seconds of a `time` statement's line.  A cell is
  match    the same output;
  refused  Sagebrush says in words it doesn't have something yet;
  error    an error where Magma has none (or a Python exception);
  stale    output that differs after an earlier cell of the example was
           refused or failed (what it computed with wasn't assigned, as in
           Magma after a failing statement): not counted as wrong;
  wrong    output that differs with every earlier cell matching: a wrong
           value, or a printing difference ("layout only" when only spaces
           and line breaks differ);
  timeout  not reached in the time limit.
An example matches when it has a scored cell and all its scored cells
match (one with none, Magma's two runs differing in every cell, is
"unscored").  Its outcome is the
first of wrong, error, refused, timeout among its cells, else match.

Red (exit 1) when an example of test/magma-handbook-expected.txt doesn't
match (a regression), when that file names an id twice or one not in the
corpus, or when the corpus's sha256 isn't the pinned one.  An example that
matches but isn't in the file is reported (a new match, to add); that alone
stays green.  --write-expected rewrites the file from this run (after a
reviewed fix, never to hide a regression).
"""
import argparse, concurrent.futures as cf, datetime, difflib, hashlib, json, os, platform, re, shutil, subprocess, sys, tempfile, time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
EXPECTED = os.path.join(ROOT, "test", "magma-handbook-expected.txt")
CORPUS_SHA256 = "c8c10fdc896e18effea1f246df12db925c0f33618446248f7c9685d5b0a2737d"
DEFAULT_CORPUS = os.environ.get("SAGEBRUSH_MAGMA_HANDBOOK")
MARK = re.compile(r"@@CELL@@ (\d+)")
OUTCOMES = ["match", "refused", "stale", "wrong", "error", "timeout", "unscored"]

# Sagebrush saying it doesn't have something (lib/_magma.py, src/magma.ts);
# the words may be split over lines (messages wrap at 80 columns, as Magma's)
REFUSAL = re.compile(r"is\s+a\s+Magma\s+intrinsic\s+not\s+implemented\s+in\s+Sagebrush|\bnot\s+supported\s+yet\b|\bis\s+not\s+supported\b")
# a Python exception reaching the user: "Runtime error: TypeError: ..."
PY_EXC = re.compile(r"^(?:Runtime error(?: in [^:\n]*)?: )?(?:[A-Z][A-Za-z]*(?:Error|Exception)|Traceback \(most recent call last\)|KeyboardInterrupt)\b", re.M)
ERROR_LINE = re.compile(r"^(?:User error|Runtime error|Internal error|System error)\b.*$", re.M)
UNDECLARED = re.compile(r"^User error: Identifier '[^']*' has not been declared or assigned$")
TIME = re.compile(r"^Time: \d+\.\d+$")


# a time statement (`time S;`), whose seconds line is normalised only in a cell that has one
# a time statement (`time S;`) at a statement's start, after the cell's
# comments and string literals are taken out
TIMED = re.compile(r"(?:^|;)\s*time\b", re.M)
CODE_NOISE = re.compile(r'/\*.*?\*/|//[^\n]*|"(?:[^"\\]|\\.)*"', re.S)


def time_statements(lines):
    """How many time statements the cell's program lines hold."""
    return len(TIMED.findall(CODE_NOISE.sub(" ", "\n".join(lines))))


def norm(s, timed=0):
    lines = [l.rstrip(" \t") for l in s.replace("\r\n", "\n").split("\n")]
    # (the seconds of every Time: line in a cell with a time statement: one
    # in a loop prints one per pass; a Time: line such a cell prints itself
    # is normalised too, a known gap)
    for k, l in enumerate(lines):
        if timed and TIME.match(l):
            lines[k] = "Time: T"
    while lines and not lines[0]:
        lines.pop(0)
    while lines and not lines[-1]:
        lines.pop()
    return "\n".join(lines)


def split(out, n):
    """Per-cell output (None: never reached), and the output before the setup
    marker (the earlier examples a case continues: not scored)."""
    setup = ""
    if "\n@@SETUP@@\n" in "\n" + out:
        setup, out = ("\n" + out).split("\n@@SETUP@@\n", 1)
    res, cur = [None] * n, []
    for line in out.split("\n"):
        m = MARK.fullmatch(line)
        if m:
            j = int(m.group(1))
            if 0 <= j < n:
                res[j] = "\n".join(cur)
            cur = []
            continue
        cur.append(line)
    return res, setup


def cell_lines(program, n):
    """The program's lines (1-based) of each cell, after any setup."""
    lines = program.split("\n")
    start = next((i + 1 for i, l in enumerate(lines) if l == 'print "@@SETUP@@";'), 0)
    spans, a = [], start + 1
    for i in range(start, len(lines)):
        if re.fullmatch(r'print "@@CELL@@ (\d+)";', lines[i]):
            spans.append((a, i + 1))
            a = i + 2
    return spans[:n]


def diff(ref, got, limit=12):
    d = list(difflib.unified_diff(ref.split("\n"), got.split("\n"), "magma", "sagebrush", n=1, lineterm=""))[2:]
    out = [l[:160] for l in d[:limit]]
    if len(d) > limit:
        out.append("... (%d more lines)" % (len(d) - limit))
    return "\n".join(out)


def classify(ref, got, earlier, refused_syntax, timed=0):
    """One scored cell: (outcome, reason); earlier is the first failing
    (refused or error) cell's outcome before it, or None; timed, how many
    time statements the cell has (as many seconds lines normalised)."""
    r, g = norm(ref, timed), norm(got, timed)
    if r == g:
        return "match", None
    new = [e for e in ERROR_LINE.findall(g) if e not in set(ERROR_LINE.findall(r))]
    if not new:
        if earlier:
            # (what it printed was computed with values an earlier, failed
            # statement didn't assign: a consequence, not a wrong value)
            return "stale", "after an earlier cell's " + earlier
        return "wrong", "output differs" if re.sub(r"\s+", "", r) != re.sub(r"\s+", "", g) else "layout only (spaces, line breaks)"
    if REFUSAL.search(g) or (refused_syntax and any(e.startswith("User error: bad syntax") for e in new)):
        return "refused", "says not implemented"
    if PY_EXC.search(g):
        return "error", "Python exception"
    if earlier and all(UNDECLARED.match(e) for e in new):
        # a name an earlier failing cell would have assigned
        return earlier, "after an earlier cell's " + earlier
    if any(e.startswith("User error: bad syntax") for e in new):
        return "error", "bad syntax where Magma runs it"
    return "error", "an error where Magma has none"


def run_case(case, cli, timeout):
    work = tempfile.mkdtemp(prefix="sbhb-")
    t = time.time()
    try:
        p = subprocess.run(["node", cli, "--magma"], input=case["program"].encode(), cwd=work, capture_output=True, timeout=timeout)
        out, err, code = p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace"), p.returncode
    except subprocess.TimeoutExpired as e:
        out, err, code = (e.stdout or b"").decode(errors="replace"), (e.stderr or b"").decode(errors="replace"), "timeout"
    finally:
        shutil.rmtree(work, ignore_errors=True)
    n = len(case["cells"])
    got, setup = split(out, n)
    spans = cell_lines(case["program"], n)
    prog = case["program"].split("\n")
    # syntax Sagebrush refuses in words, on stderr with its line
    refused_lines = {int(m.group(1)) for m in re.finditer(r"^sagebrush: bad syntax: .*not supported.*\(<stdin>, line (\d+)\)$", err, re.M)}
    rec = {"id": case["id"], "chapter": case["chapter"], "secs": round(time.time() - t, 2), "cells": {k: 0 for k in OUTCOMES}, "cell_outcomes": []}
    # (the earlier examples a case continues: their refusal or crash is the
    # cause of what follows)
    earlier = "refused" if REFUSAL.search(setup) else "error" if PY_EXC.search(setup) else None
    from_setup = earlier
    firsts = {}
    for k, c in enumerate(case["cells"]):
        if c["ref"] is None:
            rec["cell_outcomes"].append(None)
            continue
        if got[k] is None:
            o, why = ("timeout", "time limit") if code == "timeout" else ("error", "stopped before this cell (exit %s)" % code)
        else:
            a, b = spans[k] if k < len(spans) else (0, 0)
            timed = time_statements(prog[a - 1:b]) if a else 0
            o, why = classify(c["ref"], got[k], earlier, any(a <= l <= b for l in refused_lines), timed)
        rec["cells"][o] += 1
        rec["cell_outcomes"].append(o)
        if o in ("refused", "error", "timeout") and earlier is None:
            earlier = o
        if o != "match":
            firsts.setdefault(o, (k, why, c["ref"], got[k]))
    cs = rec["cells"]
    rec["outcome"] = "timeout" if code == "timeout" else next((o for o in ("wrong", "error", "refused", "timeout") if cs[o]), "match")
    if rec["outcome"] == "match" and cs["stale"]:
        rec["outcome"] = from_setup or "error"  # (the earlier examples' failure is the cause)
    if rec["outcome"] == "match" and not sum(cs.values()):
        rec["outcome"] = "unscored"  # (no cell to compare: never a match, it could never regress)
    if rec["outcome"] in firsts:
        k, why, ref, g = firsts[rec["outcome"]]
        rec["first"] = {"cell": k, "why": why}
        if rec["outcome"] in ("wrong", "error"):
            rec["diff"] = diff(norm(ref), norm(g if g is not None else ""))
    if code not in (0, "timeout") and rec["outcome"] == "error":
        rec["stderr"] = err.strip().split("\n")[-1][:300]
    return rec


def table(recs, title):
    n = len(recs)
    by = {o: sum(r["outcome"] == o for r in recs) for o in OUTCOMES}
    cells = {o: sum(r["cells"][o] for r in recs) for o in OUTCOMES}
    nc = sum(cells.values())
    lines = [title, "", "| | examples | % | cells | % |", "|---|---:|---:|---:|---:|"]
    for o in OUTCOMES:
        lines.append("| %s | %d | %.1f | %d | %.1f |" % (o, by[o], 100 * by[o] / max(n, 1), cells[o], 100 * cells[o] / max(nc, 1)))
    lines.append("| total | %d | | %d | |" % (n, nc))
    return "\n".join(lines)


def read_expected():
    ids = [l.strip() for l in open(EXPECTED) if l.strip() and not l.startswith("#")] if os.path.exists(EXPECTED) else []
    return ids


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--corpus", default=DEFAULT_CORPUS, required=DEFAULT_CORPUS is None)
    ap.add_argument("--cli", default=os.path.join(ROOT, "dist", "src", "cli.js"))
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) - 2))
    ap.add_argument("--timeout", type=float, default=60)
    ap.add_argument("--only")
    ap.add_argument("--json")
    ap.add_argument("--write-expected", action="store_true")
    a = ap.parse_args()
    # (the CLI runs in each case's own directory: a relative path is the caller's)
    a.cli = os.path.abspath(a.cli)
    if a.only is not None and a.write_expected:
        # (a rewrite from some examples would drop the others' ids)
        sys.exit("magma-handbook-ratchet: --write-expected rewrites the whole list: run it without --only")
    path = os.path.join(a.corpus, "cases.jsonl")
    if not os.path.exists(path):
        sys.exit("magma-handbook-ratchet: no corpus at %s (it is private: --corpus or $SAGEBRUSH_MAGMA_HANDBOOK)" % a.corpus)
    raw = open(path, "rb").read()
    sha = hashlib.sha256(raw).hexdigest()
    if sha != CORPUS_SHA256:
        sys.exit("magma-handbook-ratchet: the corpus's sha256 is %s, not the pinned %s" % (sha, CORPUS_SHA256))
    cases = [json.loads(l) for l in raw.decode().split("\n") if l.strip()]
    known = {c["id"] for c in cases}
    if a.only is not None:
        ids = set(i for i in a.only.split(",") if i)
        if not ids:
            sys.exit("magma-handbook-ratchet: --only names no ids")
        if ids - known:
            sys.exit("magma-handbook-ratchet: --only names ids not in the corpus: %s" % " ".join(sorted(ids - known)))
        cases = [c for c in cases if c["id"] in ids]
    t0 = time.time()
    recs = []
    with cf.ThreadPoolExecutor(a.jobs) as pool:
        for i, r in enumerate(pool.map(lambda c: run_case(c, a.cli, a.timeout), cases), 1):
            recs.append(r)
            if i % 200 == 0:
                print("%5d/%d %5.0fs" % (i, len(cases), time.time() - t0), file=sys.stderr, flush=True)
    # (the commit of the CLI's own checkout: dist/src/cli.js sits three levels down)
    repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(a.cli))))
    head = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() or "unknown"
    if a.json:
        meta = {"corpus_sha256": sha, "sagebrush": head, "cli": a.cli, "timeout": a.timeout, "jobs": a.jobs, "only": a.only,
                "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "host": platform.node(),
                "secs": round(time.time() - t0)}
        json.dump({"meta": meta, "cases": recs}, open(a.json, "w"), indent=0)
    print(table(recs, "Magma 2.18 Handbook corpus at %s (%d examples)" % (head[:12], len(recs))))
    matched = sorted((r["id"] for r in recs if r["outcome"] == "match"), key=lambda i: [int(x) for x in re.findall(r"\d+", i)])
    wrong = [r["id"] for r in recs if r["outcome"] == "wrong"]
    if wrong:
        print("\nwrong (%d): %s" % (len(wrong), " ".join(wrong)))
    if a.write_expected:
        with open(EXPECTED, "w") as f:
            f.write("# Magma 2.18 Handbook examples Sagebrush's Magma mode matches exactly (ids only; the corpus is private):\n")
            f.write("# scripts/magma-handbook-ratchet.py.  Rewritten with --write-expected after a reviewed fix.\n")
            f.write("\n".join(matched) + "\n")
        print("\nwrote %d ids to %s" % (len(matched), os.path.relpath(EXPECTED, ROOT)))
        return 0
    expected = read_expected()
    bad = False
    dup = sorted({i for i in expected if expected.count(i) > 1})
    unknown = sorted(set(expected) - known)
    if dup or unknown:
        bad = True
        print("\nexpected file: %s%s" % ("twice: " + " ".join(dup) + " " if dup else "", "not in the corpus: " + " ".join(unknown) if unknown else ""))
    ran = {r["id"]: r for r in recs}
    lost = [i for i in expected if i in ran and ran[i]["outcome"] != "match"]
    if lost:
        bad = True
        print("\nREGRESSION (%d): %s" % (len(lost), " ".join("%s (%s)" % (i, ran[i]["outcome"]) for i in lost)))
    new = [i for i in matched if i not in set(expected)]
    if new:
        print("\nNEW MATCH (%d, to add): %s" % (len(new), " ".join(new)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
