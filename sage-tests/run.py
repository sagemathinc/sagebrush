"""Check sagebrush's Sage mode against Sage itself.

    python3 sage-tests/run.py               # every sage-tests/test_*.sage
    python3 sage-tests/run.py modsym -v     # those whose name contains "modsym", with diffs
    python3 sage-tests/run.py --shard 1/3   # the first of 3 parts (CI runs each on a machine of its own)
    python3 sage-tests/run.py --shard 1/3 --list         # the names of its files, one a line; nothing runs
    python3 sage-tests/run.py --weigh LOG...         # the files' seconds, from CI's job logs, as run.weights.json has them
    python3 sage-tests/run.py --regen       # rewrite the expected outputs with Sage

Each test_*.sage runs under `sagebrush --sage`; its stdout must equal
test_*.out, the output of the same program under Sage (committed, so that
the check needs no Sage).  Programs print results rather than assert.

A file that differs because its run ended badly (a nonzero exit status, a
signal, the time limit) or printed nothing also gets how it ended, how long
it ran and the last lines of its stderr, with or without -v.

Each file's line comes as it ends, with its seconds, and the 20 slowest files come once
more at the end (wall time, with several files running at once).

--shard K/N deals the files into N shards that take about as long as each other, by
the seconds in run.weights.json: the longest file first, each to the shard with the
least so far. A file that isn't in it counts as the median one, so a new file needs
no entry. Each file is in exactly one of the N shards. When one shard runs much
longer than the others, write run.weights.json again: --weigh takes the logs of
whole runs (all shards of each), and a file's seconds are the median of its times.
"""
import difflib, json, os, re, signal, statistics, subprocess, sys, time, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(os.path.dirname(HERE), "dist", "src", "cli.js")
given = sys.argv[1:]
WEIGHTS = os.path.join(HERE, "run.weights.json")


def deal(files, k, n):
    """Shard k of n (from 1) of the files, in their given order."""
    try:
        with open(WEIGHTS) as fh:
            weights = json.load(fh)
        middle = statistics.median(float(w + 0) for w in weights.values())
    except (OSError, ValueError, AttributeError, TypeError) as e:    # (the shards agree on who runs what only by the same weights)
        sys.exit("--shard can't read %s: %s" % (WEIGHTS, e))
    load, mine = [0] * n, set()
    for f in sorted(files, key=lambda f: (-weights.get(f, middle), f)):
        i = load.index(min(load))
        load[i] += weights.get(f, middle)
        if i == k - 1:
            mine.add(f)
    return [f for f in files if f in mine]


if given[:1] == ["--weigh"]:
    times = {}
    for log in given[1:]:
        with open(log, errors="replace") as fh:
            for f, seconds in re.findall(r"(?:^|\s)(test_\S+\.sage) +ok  \(\d+ lines\)  (\d+\.\d) s$", fh.read(), re.M):
                times.setdefault(f, []).append(float(seconds))
    if not times:
        sys.exit("--weigh takes job logs of this runner: no file's seconds are in %s" % (" ".join(given[1:]) or "none"))
    print(json.dumps({f: max(1, round(statistics.median(t))) for f, t in sorted(times.items()) if os.path.exists(os.path.join(HERE, f))}, indent=0))
    sys.exit(0)
shard = None
if "--shard" in given:
    at = given.index("--shard")
    m = re.fullmatch(r"([1-9][0-9]*)/([1-9][0-9]*)", (given[at + 1:at + 2] or [""])[0])
    if not m or int(m[1]) > int(m[2]) or "--regen" in given or any(a.startswith("--shard") for a in given[:at] + given[at + 2:]):
        sys.exit("--shard takes K/N, with K from 1 to N, once and without --regen")
    shard = int(m[1]), int(m[2])
    del given[at:at + 2]
elif any(a.startswith("--shard") for a in given):
    sys.exit("--shard takes K/N, as an argument of its own")
args = [a for a in given if not a.startswith("-")]
verbose = "-v" in given
files = sorted(f for f in os.listdir(HERE) if f.startswith("test_") and f.endswith(".sage") and (not args or any(a in f for a in args)))
if shard:
    total = len(files)
    files = deal(files, *shard)
if "--list" in given:
    print("\n".join(files))
    sys.exit(0)
if shard:
    print("shard %d/%d: %d of %d files" % (*shard, len(files), total))
workers = min(4, max(1, int(os.environ.get("SAGEBRUSH_CPUS", "4"))))
TIMEOUT = float(os.environ.get("SAGEBRUSH_SAGE_TEST_TIMEOUT", "600"))  # seconds per file


def run(cmd):
    """(status, stdout, stderr, seconds); the status is None when the time limit ended the run."""
    start = time.monotonic()
    try:
        p = subprocess.run(cmd, cwd=HERE, capture_output=True, timeout=TIMEOUT)
        code, out, err = p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        code, out, err = None, e.stdout, e.stderr
    text = lambda b: (b or b"").decode(errors="replace")
    return code, text(out), text(err), time.monotonic() - start


def signal_name(number):
    try:
        return signal.Signals(number).name
    except ValueError:
        return "signal %d" % number


def how_it_ended(code):
    if code is None:
        return "no exit status: stopped at the %g s time limit" % TIMEOUT
    if code < 0:
        return "killed by %s (signal %d)" % (signal_name(-code), -code)
    if 128 < code < 160:  # how a shell, or a wrapper, passes on a child's signal
        return "exit code %d (128 + %s)" % (code, signal_name(code - 128))
    return "exit code %d" % code


def report_death(code, out, err, seconds):
    print("  %s; run time %.1f s; %s" % (how_it_ended(code), seconds, "stdout empty" if not out else "%d lines of stdout" % len(out.splitlines())))
    tail = err.rstrip().splitlines()[-20:]
    print("  stderr, last %d lines:" % len(tail) if tail else "  stderr: empty")
    for line in tail:
        print("  | " + line[-500:])


if "--regen" in given:
    for f in files:
        code, out, err, _ = run(["sage", f])
        if code != 0:
            sys.exit("sage failed on %s:\n%s" % (f, err[-2000:]))
        open(os.path.join(HERE, f[:-5] + ".out"), "w").write(out)
        print("%-24s %d lines" % (f, out.count("\n")))
    sys.exit(0)


def one(f):
    return f, open(os.path.join(HERE, f[:-5] + ".out")).read(), run(["node", CLI, "--sage", f])


bad, took = 0, []
with cf.ThreadPoolExecutor(workers) as ex:
    try:
        for done in cf.as_completed([ex.submit(one, f) for f in files]):    # (each as it ends, not behind a slow one)
            f, ref, got = done.result()
            ok = got[0] == 0 and ref == got[1]
            took.append((got[3], f))
            # (flushed: a run that CI cuts off shows how far it got)
            print("%-24s %s  (%d lines)  %.1f s" % (f, "ok" if ok else "DIFF", ref.count("\n"), got[3]), flush=True)
            if not ok:
                bad += 1
                if got[0] != 0 or not got[1]:
                    report_death(*got)
                if verbose or len(files) == 1:
                    for line in list(difflib.unified_diff(ref.splitlines(), got[1].splitlines(), "sage", "sagebrush", lineterm="", n=0))[:80]:
                        print("  " + line[:300])
    except BaseException:    # (Ctrl+C, a missing .out: the files still waiting don't start)
        ex.shutdown(wait=False, cancel_futures=True)
        raise
if len(took) > 1:
    slowest = sorted(took, reverse=True)[:20]
    print("  the %d slowest, %.0f of %.0f s in all:" % (len(slowest), sum(s for s, _ in slowest), sum(s for s, _ in took)))
    for seconds, f in slowest:
        print("  %7.1f s  %s" % (seconds, f))
print("%d/%d identical" % (len(files) - bad, len(files)))
sys.exit(1 if bad else 0)
