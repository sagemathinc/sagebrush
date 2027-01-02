"""Check sagebrush's MATLAB front end (src/matlab.ts, lib/_matlab.py) against GNU Octave.

    python3 matlab-tests/run.py              # every matlab-tests/test_*.m
    python3 matlab-tests/run.py index -v     # those whose name contains "index", with diffs
    python3 matlab-tests/run.py --regen      # rewrite the expected outputs with Octave
                                             # (OCTAVE=/path/to/octave-cli; see design/matlab.md)

Each test_*.m runs under `sagebrush --matlab`; its stdout must equal the
expected output, which is committed (so that the check needs no Octave):

- test_NAME.out: the output of the same program under Octave.  These tests
  print values with show.m (class, size, mat2str(x, 17)) or fprintf, whose
  output MATLAB and Octave agree on, since their displays (x = 5) differ.
- data/: .mat files, written by Octave (make_octave_mat.m, run by hand) and
  by Sagebrush (make_sagebrush_mat.m, run by --regen).
- test_NAME.matlab.out: MATLAB's own output, written by hand from MATLAB's
  documented behaviour (its display format, and the places where Octave
  differs from MATLAB).  --regen never touches these.
- KNOWN below: single lines where Sagebrush is known to differ from the MATLAB
  output.  The file keeps MATLAB's line; each is printed with its reason.
"""
import difflib, os, subprocess, sys, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(os.path.dirname(HERE), "dist", "src", "cli.js")
args = [a for a in sys.argv[1:] if not a.startswith("-")]
verbose = "-v" in sys.argv
files = sorted(f for f in os.listdir(HERE) if f.startswith("test_") and f.endswith(".m") and (not args or any(a in f for a in args)))
OCTAVE = os.environ.get("OCTAVE", "/scratch/octave-root/octave-cli")
workers = min(4, max(1, int(os.environ.get("SAGEBRUSH_CPUS", "4"))))


def run(cmd):
    p = subprocess.run(cmd, cwd=HERE, capture_output=True, timeout=600)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def expected(f):
    base = f[:-2]
    m = os.path.join(HERE, base + ".matlab.out")
    if os.path.exists(m):
        return "matlab", m
    return "octave", os.path.join(HERE, base + ".out")


def octave_copy(f):
    """f as Octave runs it: MATLAB puts a script's functions at its end,
    Octave needs them defined before they are called (and a script that
    does not start with `function`, hence the `1;`)"""
    lines = open(os.path.join(HERE, f)).read().split("\n")
    k = next((i for i, l in enumerate(lines) if l.startswith("function ")), len(lines))
    name = "octave_" + f
    open(os.path.join(HERE, name), "w").write("\n".join(["1;"] + lines[k:] + lines[:k]) + "\n")
    return name


if "--regen" in sys.argv:
    # (data/sagebrush.mat is Sagebrush's: Octave's reading of it is test_matfile_sagebrush's output)
    code, out, err = run(["node", CLI, "--matlab", "make_sagebrush_mat.m"])
    if code:
        sys.exit("sagebrush failed on make_sagebrush_mat.m:\n%s" % err[-2000:])
    for f in files:
        kind, path = expected(f)
        if kind == "matlab":
            print("%-28s (MATLAB's output, kept)" % f)
            continue
        code, out, err = run([OCTAVE, "--norc", "--quiet", "--no-history", "--no-window-system", octave_copy(f)])
        os.unlink(os.path.join(HERE, octave_copy(f)))
        if code:
            sys.exit("octave failed on %s:\n%s" % (f, err[-2000:]))
        open(path, "w").write(out)
        print("%-28s %d lines" % (f, out.count("\n")))
    sys.exit(0)


def one(f):
    kind, path = expected(f)
    return f, kind, open(path).read(), run(["node", CLI, "--matlab", f])


# test: [(line, MATLAB's line, Sagebrush's, why)]
KNOWN = {
    "test_display_formats.m": [
        (1974, "   3fd3333333333333", "   3fd3333333333334",
         "element 4 of 0:0.1:0.5 is 0.3 in MATLAB's output and 0 + 3*0.1 here (lib/_matlab_colon.py: Sagebrush's own rule)")],
    "test_funfun.m": [
        (21, "char 1x6 ['single']", "char 1x6 ['double']",
         "fzero from double starting points with a function that returns single: Octave gives a single zero, and here the zero has the class of x0")],
    "test_plot_limits.m": [
        (6, "double 1x4 [0.5 3.5 0 10]", "double 1x4 [0.45999999999999996 3.54 0 10]",
         "bar's limits along the locations: the pages give none, and Sagebrush's own rule is 1/20 of the bars' extent on each side (bar_limits, lib/_matlab_shapes.py)"),
        (33, "double 1x3 [0.47960000000000003 0.01583 0.01055]", "double 1x3 [0.18995000000000001 0.071760000000000004 0.23216999999999999]",
         "turbo(1): Octave gives the table's last color, and Sagebrush's own rule is the first (_turbo, lib/_matlab_colormaps.py)")],
}


def with_known(f, ref, out):
    """ref with Sagebrush's line in place of MATLAB's where a known difference stands as KNOWN has it"""
    want, have, notes = ref.split("\n"), out.split("\n"), []
    for line, theirs, ours, why in KNOWN.get(f, []):
        if len(have) >= line and want[line - 1] == theirs and have[line - 1] == ours:
            want[line - 1] = ours
            notes.append("line %d, known difference: %s" % (line, why))
        else:
            notes.append("line %d is no longer the known difference listed in KNOWN: %s" % (line, why))
            want.append("(KNOWN is out of date)")
    return "\n".join(want), notes


bad = 0
total = 0
with cf.ThreadPoolExecutor(workers) as ex:
    for f, kind, ref, got in ex.map(one, files):
        ref, notes = with_known(f, ref, got[1])
        ok = got[0] == 0 and ref == got[1]
        n = ref.count("\n")
        total += n
        print("%-28s %s  (%d lines, %s)" % (f, "ok" if ok else "DIFF", n, kind))
        for note in notes:
            print("  " + note)
        if not ok:
            bad += 1
            if verbose or len(files) == 1:
                if got[0]:
                    print("  " + got[2].strip().replace("\n", "\n  ")[-1500:])
                for line in list(difflib.unified_diff(ref.splitlines(), got[1].splitlines(), kind, "sagebrush", lineterm="", n=0))[:80]:
                    print("  " + line[:300])
print("%d/%d identical (%d lines)" % (len(files) - bad, len(files), total))
sys.exit(1 if bad else 0)
