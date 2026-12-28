"""Check `sagebrush.sage` (the Sage layer under plain CPython) against Sage.

    python sage-tests/run_cpython.py           # needs `pip install sagebrush` (or a dev build)
    python sage-tests/run_cpython.py -v        # with diffs
    python sage-tests/run_cpython.py --regen   # re-preparse; needs a Python with Sage
    python sage-tests/run_cpython.py --own     # preparse with sagebrush.preparse instead
    python sage-tests/run_cpython.py --numpy   # only the tests that need NumPy (a plain run skips them without it)

Each test_*.sage is turned into plain Python by Sage's own preparser
(sage-tests/preparsed/test_*.py, committed: Integer(...) literals, ** for
^), the dialect a CPython user writes.  Run after `from sagebrush.sage
import *`, its stdout must equal test_*.out, the output of the .sage file
under Sage.
"""
import difflib, importlib.util, os, subprocess, sys, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
PRE = os.path.join(HERE, "preparsed")
verbose = "-v" in sys.argv

if "--regen" in sys.argv:
    from sage.repl.preparse import preparse_file

    os.makedirs(PRE, exist_ok=True)
    for f in sorted(os.listdir(HERE)):
        if f.startswith("test_") and f.endswith(".sage"):
            py = preparse_file(open(os.path.join(HERE, f)).read())
            open(os.path.join(PRE, f[:-5] + ".py"), "w").write("# Generated from ../%s by Sage's preparser (run_cpython.py --regen).\n%s" % (f, py))
            print(f)
    sys.exit(0)

files = sorted(f for f in os.listdir(PRE) if f.startswith("test_") and f.endswith(".py"))
own = "--own" in sys.argv
# These call histogram, pass arrays or numbers of NumPy's or are about NumPy, as in Sage. The other files run without it: the Sage layer itself
# must not depend on it.
NUMPY = {"test_arithmetic_functions_numpy.py", "test_cusps_no_numbers.py", "test_hecke_operator_constants.py", "test_integer_names_numpy.py", "test_integers_numpy.py", "test_integer_types.py", "test_integers_numpy_raw.py", "test_matrix_numpy_numbers.py", "test_plot_extras.py", "test_plot_pdf.py", "test_symbolic_index.py"}
have_numpy = importlib.util.find_spec("numpy") is not None
if "--numpy" in sys.argv:
    if not have_numpy or not NUMPY <= set(files):
        sys.exit("run_cpython: --numpy needs NumPy and " + ", ".join(sorted(NUMPY)))
    files = sorted(NUMPY)
elif not have_numpy:
    print("SKIPPED without NumPy: " + ", ".join(f for f in files if f in NUMPY))
    files = [f for f in files if f not in NUMPY]
workers = min(4, max(1, int(os.environ.get("SAGEBRUSH_CPUS", "4"))))


def one(f):
    # (the file is read by a short driver: Windows limits command lines)
    path = os.path.join(PRE, f)
    code = "from sagebrush.sage import *\nexec(compile(open(%r, encoding='utf-8').read(), %r, 'exec'))" % (path, path)
    if own:
        # the .sage file itself, through Sagebrush's own preparser
        path = os.path.join(HERE, f[:-3] + ".sage")
        code = ("from sagebrush.sage import *\nfrom sagebrush.preparse import preparse as _pp\n"
                "exec(compile(_pp(open(%r, encoding='utf-8').read()), %r, 'exec'))" % (path, path))
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    p = subprocess.run([sys.executable, "-c", code], cwd=HERE, capture_output=True, timeout=900, env=env)
    out = p.stdout.decode("utf-8", errors="replace").replace("\r\n", "\n")
    ref = open(os.path.join(HERE, f[:-3] + ".out"), encoding="utf-8").read()
    return f, ref, p.returncode, out, p.stderr.decode("utf-8", errors="replace")


bad = 0
with cf.ThreadPoolExecutor(workers) as ex:
    for f, ref, code, out, err in ex.map(one, files):
        ok = code == 0 and out == ref
        print("%-24s %s  (%d lines)" % (f, "ok" if ok else "DIFF", ref.count("\n")))
        if not ok:
            bad += 1
            if verbose:
                if code:
                    print("  " + err.strip().replace("\n", "\n  ")[-1500:])
                for line in list(difflib.unified_diff(ref.splitlines(), out.splitlines(), "sage", "sagebrush.sage", lineterm="", n=0))[:60]:
                    print("  " + line[:300])
print("%d/%d identical" % (len(files) - bad, len(files)))
sys.exit(1 if bad else 0)
