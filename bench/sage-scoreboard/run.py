"""Sage scoreboard: Sagebrush's Sage mode against Sage 10.10, row by row.

    python3 bench/sage-scoreboard/run.py                    # every area, writes results.md
    python3 bench/sage-scoreboard/run.py rings coercion     # some areas (results.md untouched)
    python3 bench/sage-scoreboard/run.py --record rings     # record expected/rings.out with Sage
    python3 bench/sage-scoreboard/run.py --list             # areas and row counts

Rows are in rows/<area>.sage.  A row is a block

    #@ <topic> <row-id>
    <setup statements, any number of lines>
    <one final expression, on one line>

The final expression's repr() (what the notebook shows) is the row's output; an exception gives
"!<exception type name>" (messages are not compared).  Every row runs in its
own function, so rows don't share names.  expected/<area>.out holds Sage's
outputs, one "<row-id>\\t<output>" line per row (newlines escaped as \\n).

Failures are grouped into clusters by (area, topic, kind), where kind is
"wrong" (a different value), "error X" (Sagebrush raised X, Sage didn't),
"error X for Y" (both raised, different types), "no error" (Sage raised,
Sagebrush didn't), or "timeout"/"crash" (no output for the row).
"""
import argparse, json, os, re, subprocess, sys, tempfile, time
import concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ROWS = os.path.join(HERE, "rows")
EXPECTED = os.path.join(HERE, "expected")
SAGE = os.environ.get("SAGE_ORACLE", "sage")
CLI = os.path.join(ROOT, "dist", "src", "cli.js")
AREAS = ["rings", "coercion", "polynomials", "linalg", "numtheory",
         "ellcurves", "symbolic", "calculus", "plotting"]
HEAD = re.compile(r"^#@\s+(\S+)\s+(\S+)\s*$")


def parse(area):
    """[(topic, id, setup lines, final expression)] of rows/<area>.sage."""
    rows, cur = [], None
    with open(os.path.join(ROWS, area + ".sage")) as f:
        for n, line in enumerate(f, 1):
            line = line.rstrip("\n")
            m = HEAD.match(line)
            if m:
                cur = [m.group(1), m.group(2), [], n]
                rows.append(cur)
            elif cur is not None and line.strip() and not line.lstrip().startswith("#"):
                cur[2].append(line)
            elif line.startswith("#@"):
                sys.exit("%s.sage:%d: bad row header" % (area, n))
    out, seen = [], set()
    for topic, rid, lines, n in rows:
        if not lines:
            sys.exit("%s.sage:%d: row %s has no expression" % (area, n, rid))
        if rid in seen:
            sys.exit("%s.sage:%d: duplicate row id %s" % (area, n, rid))
        if lines[-1][:1].isspace():
            sys.exit("%s.sage:%d: row %s: the last line must be an unindented expression" % (area, n, rid))
        seen.add(rid)
        out.append((topic, rid, lines[:-1], lines[-1]))
    return out


PRELUDE = '''import sys as _sb_sys
def _sb_emit(i, f):
    try:
        s = repr(f())
    except Exception as e:
        s = "!" + type(e).__name__
    _sb_sys.stdout.write("\\n@@" + i + "\\t" + s.replace("\\\\", "\\\\\\\\").replace("\\n", "\\\\n") + "\\n")
    _sb_sys.stdout.flush()
'''


def program(rows):
    """One Sage program printing an @@ line per row."""
    parts = [PRELUDE]
    for k, (topic, rid, setup, expr) in enumerate(rows):
        body = ["    " + s for s in setup] + ["    return (%s)" % expr]
        parts.append("def _sb_r%d():\n%s\n_sb_emit(%r, _sb_r%d)\n" % (k, "\n".join(body), rid, k))
    return "\n".join(parts)


def run_program(cmd, rows, timeout):
    """{row id: output} from one process (missing ids: no output)."""
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "rows.sage")
        with open(path, "w") as f:
            f.write(program(rows))
        try:
            p = subprocess.run(cmd + [path], cwd=d, capture_output=True, timeout=timeout)
            out = p.stdout.decode(errors="replace")
            status = "crash" if p.returncode else "no output"
        except subprocess.TimeoutExpired as e:
            out, status = (e.stdout or b"").decode(errors="replace"), "timeout"
    got = {}
    for line in out.splitlines():
        if line.startswith("@@") and "\t" in line:
            i, v = line[2:].split("\t", 1)
            got[i] = v
    return got, status


def run_area(cmd, area, rows, timeout, row_timeout):
    """Every row's output; a row lost to a crash or timeout of the whole
    program is rerun alone, so that one bad row costs only itself."""
    got, status = run_program(cmd, rows, timeout)
    for r in rows:
        if r[1] not in got:
            one, st = run_program(cmd, [r], row_timeout)
            got[r[1]] = one.get(r[1], "?" + st)
    return got


def load_expected(area):
    path = os.path.join(EXPECTED, area + ".out")
    if not os.path.exists(path):
        return None
    exp = {}
    with open(path) as f:
        for line in f:
            i, v = line.rstrip("\n").split("\t", 1)
            exp[i] = v
    return exp


def kind(want, got):
    if want == got:
        return None
    if got.startswith("?"):
        return got[1:]
    if got.startswith("!") and want.startswith("!"):
        return "error %s for %s" % (got[1:], want[1:])
    if got.startswith("!"):
        return "error " + got[1:]
    if want.startswith("!"):
        return "no error"
    return "wrong"


def record(areas, timeout):
    os.makedirs(EXPECTED, exist_ok=True)
    for area in areas:
        rows = parse(area)
        t = time.time()
        got = run_area([SAGE], area, rows, timeout, 120)
        bad = [r[1] for r in rows if got[r[1]].startswith("?")]
        if bad:
            sys.exit("Sage gave no output for %s: %s" % (area, ", ".join(bad)))
        with open(os.path.join(EXPECTED, area + ".out"), "w") as f:
            for r in rows:
                f.write("%s\t%s\n" % (r[1], got[r[1]]))
        print("%-12s %4d rows recorded (%.0f s)" % (area, len(rows), time.time() - t))


def score(areas, jobs, timeout, write):
    cmd = ["node", CLI, "--sage"]
    todo = []
    for area in areas:
        exp = load_expected(area)
        if exp is None:
            print("%-12s no expected/%s.out yet (run --record %s)" % (area, area, area))
            continue
        rows = parse(area)
        ids = [r[1] for r in rows]
        if set(ids) != set(exp):
            sys.exit("%s: rows and expected/%s.out differ (re-record it): only in rows: %s; only recorded: %s"
                     % (area, area, ", ".join(sorted(set(ids) - set(exp))) or "-",
                        ", ".join(sorted(set(exp) - set(ids))) or "-"))
        todo.append((area, rows, exp))
    results = {}
    with cf.ThreadPoolExecutor(jobs) as ex:
        futs = {ex.submit(run_area, cmd, a, rows, timeout, 60): (a, rows, exp) for a, rows, exp in todo}
        for fut in cf.as_completed(futs):
            area, rows, exp = futs[fut]
            got = fut.result()
            res = []
            for topic, rid, _, _ in rows:
                k = kind(exp[rid], got[rid])
                res.append({"topic": topic, "id": rid, "kind": k, "sage": exp[rid], "sagebrush": got[rid]})
            results[area] = res
            n, ok = len(res), sum(1 for r in res if r["kind"] is None)
            print("%-12s %4d/%-4d pass (%5.1f%%)" % (area, ok, n, 100.0 * ok / max(n, 1)))
    if write:
        report(results)
    return results


def commit():
    try:
        return subprocess.run(["git", "rev-parse", "--short=10", "HEAD"], cwd=ROOT,
                              capture_output=True, text=True).stdout.strip() or "unknown"
    except OSError:
        return "unknown"


def report(results):
    order = [a for a in AREAS if a in results]
    tot = sum(len(results[a]) for a in order)
    ok = sum(1 for a in order for r in results[a] if r["kind"] is None)
    lines = ["# Sage scoreboard", "",
             "Sagebrush's Sage mode (`sagebrush --sage`) against SageMath 10.10, one row at a time. "
             "Rows and the runner: see README.md. Regenerate with `python3 bench/sage-scoreboard/run.py`.", "",
             "Scored %s at commit %s." % (time.strftime("%Y-%m-%d", time.gmtime()), commit()), "",
             "**Overall: %d / %d rows pass (%.1f%%).**" % (ok, tot, 100.0 * ok / max(tot, 1)), "",
             "| area | rows | pass | wrong value | error | other | pass rate |",
             "|---|---:|---:|---:|---:|---:|---:|"]
    for a in order:
        res = results[a]
        c = lambda f: sum(1 for r in res if f(r["kind"]))
        p = c(lambda k: k is None)
        lines.append("| %s | %d | %d | %d | %d | %d | %.1f%% |" % (
            a, len(res), p, c(lambda k: k == "wrong"),
            c(lambda k: k is not None and k.startswith("error")),
            c(lambda k: k in ("no error", "timeout", "crash", "no output")),
            100.0 * p / max(len(res), 1)))
    clusters = {}
    for a in order:
        for r in results[a]:
            if r["kind"] is not None:
                clusters.setdefault((a, r["topic"], r["kind"]), []).append(r["id"])
    kinds = {}
    for a in order:
        for r in results[a]:
            if r["kind"] is not None:
                kinds.setdefault(r["kind"], {}).setdefault(a, 0)
                kinds[r["kind"]][a] += 1
    lines += ["", "## Failures by kind, across areas", "",
              "A missing global gives NameError and a missing method AttributeError.", "",
              "| rows | kind | areas |", "|---:|---|---|"]
    for k, per in sorted(kinds.items(), key=lambda kv: (-sum(kv[1].values()), kv[0])):
        lines.append("| %d | %s | %s |" % (sum(per.values()), k.replace("|", "\\|"),
                     ", ".join("%s %d" % (a, n) for a, n in sorted(per.items(), key=lambda x: -x[1]))))
    lines += ["", "## Failure clusters, largest first", "",
              "| rows | area | topic | kind | row ids |", "|---:|---|---|---|---|"]
    for (a, t, k), ids in sorted(clusters.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        shown = ", ".join(ids[:6]) + (", ..." if len(ids) > 6 else "")
        lines.append("| %d | %s | %s | %s | %s |" % (len(ids), a, t, k.replace("|", "\\|"), shown))
    with open(os.path.join(HERE, "results.md"), "w") as f:
        f.write("\n".join(lines) + "\n")
    with open(os.path.join(HERE, "results.json"), "w") as f:
        json.dump({a: results[a] for a in order}, f, indent=1, sort_keys=True)
        f.write("\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("areas", nargs="*")
    ap.add_argument("--record", action="store_true", help="record expected outputs with Sage")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--jobs", type=int, default=1, help="areas run in parallel")
    ap.add_argument("--timeout", type=int, default=900, help="seconds per area program")
    a = ap.parse_args()
    areas = a.areas or [x for x in AREAS if os.path.exists(os.path.join(ROWS, x + ".sage"))]
    for x in areas:
        if x not in AREAS:
            sys.exit("unknown area %s (areas: %s)" % (x, ", ".join(AREAS)))
    if a.list:
        for x in areas:
            exp = load_expected(x)
            print("%-12s %4d rows, %s" % (x, len(parse(x)), "recorded" if exp else "not recorded"))
    elif a.record:
        record(areas, a.timeout)
    else:
        score(areas, a.jobs, a.timeout, write=not a.areas)


if __name__ == "__main__":
    main()
