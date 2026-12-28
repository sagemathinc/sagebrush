# Every public function of numpy, numpy.linalg, numpy.fft and scipy.linalg, every ufunc method and every method of
# np.matrix, called with matrix operands: a call that returns gives a matrix where NumPy gives one and a plain array
# where NumPy gives one (a refused call is fine).  NumPy's result types are recorded in matrix_walk.txt, a line for
# each function and result type: python3 test_matrix_walk.py --write, with the reference NumPy and SciPy (--check
# compares the record with them, which takes half a minute).
import os
import sys
import warnings
import numpy as np
import scipy.linalg

warnings.simplefilter("ignore")
np.seterr(all="ignore")
RECORD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "matrix_walk.txt")
REAL = hasattr(np, "_core")

ARGS = ["S", "I", "Z", "R", "r", "S,S", "I,I", "S,a", "a,S", "S,1", "I,1", "1,S", "S,0", "S,-1", "a,c", "S,v", "v,S",
        "r,c", "c,r", "R,1", "R,R.T", "[S,S]", "[S,a]", "[a,S]", "S,(4,1)", "S,i", "S,[0,1]", "a,I", "S,0,1", "S,1,0",
        "S,0,S", "S,a,a", "a,S,a", "S,a,1", "a,I,1", "S>1,S,S", "S>1,a,S", "a>1,S,a", "S,S,1", "S,S,True", "f,0,S",
        "f,S", "S,[S>1],[f]", "S,0,3", "0,S,1", "(a,i),c", "S,S,O", "a,a,O", "S,S,o", "S,'fro'", "'ij,jk',S,S"]
# (chains with a vector at an end: with one at both, NumPy's result is a scalar, so these record scalars too)
ENDS = ["[v,S,v]", "[v,S,S,v]", "[v,a,S,v]", "[v,S]", "[S,v]", "[v,S,S]", "[S,S,v]", "[r,S,v]", "[v,S,c]", "[r,S,c]"]
WORDS = ["axis=0", "axis=1", "axis=(0,1)", "keepdims=True", "axis=1,keepdims=True", "out=O", "out=o", "where=B",
         "subok=True", "dtype=float"]
WITH_WORDS = ("S", "S,S", "S,1", "[S,S]")
# (files, settings, in-place functions and memory queries; and those giving uninitialized or 1-D sequences' matrices)
SKIP = set("""info save savez savetxt load fromfile source show_config test get_include savez_compressed loadtxt
    genfromtxt show_runtime lookfor set_printoptions seterr seterrcall printoptions errstate setbufsize getbufsize memmap
    fromstring fromregex copyto put place putmask fill_diagonal put_along_axis hilbert invhilbert pascal invpascal
    hadamard helmert dft bmat may_share_memory shares_memory tofile dump dumps setflags resize data ctypes getfield
    setfield base device""".split())
# The ones design/python-deviations.md lists: NumPy's type comes with a wrong value.
DEVIATIONS = ("np.append", "np.ediff1d", "np.median", "np.nanmedian", "np.nanpercentile", "np.nanquantile",
              "np.percentile", "np.quantile", "np.vdot", "np.linalg.vector_norm")


def kinds(r, depth=0):
    if isinstance(r, np.matrix):
        return "matrix"
    if isinstance(r, np.ndarray):
        return "array" if r.ndim else "scalar"
    if isinstance(r, (tuple, list)) and depth < 3:
        return "(" + " ".join(kinds(x, depth + 1) for x in r) + ")"
    return "scalar" if isinstance(r, (bool, int, float, complex, np.generic)) else "other"


def names():
    return dict(S=np.matrix([[2., 1], [1, 3]]), I=np.matrix([[0, 1], [1, 0]]), Z=np.matrix([[1 + 1j, 2], [0, 1j]]),
                R=np.matrix([[1., 2, 3], [4, 5, 7]]), r=np.matrix([[1., 2]]), c=np.matrix([[1.], [2]]),
                B=np.matrix([[True, False], [True, True]]), a=np.array([[2., 1], [1, 3]]), v=np.array([1., 2]),
                i=np.array([0, 1]), o=np.zeros((2, 2)), O=np.matrix(np.zeros((2, 2))), f=lambda *x: x[0])


def member(n):
    def f(x, *args, **kw):
        m = getattr(x, n)
        return m(*args, **kw) if callable(m) else m
    return f


def functions():
    for n in sorted(dir(np.matrix)):
        if n not in SKIP and not n.startswith("_"):
            yield "m." + n, member(n)
    for module, prefix in ((np, "np."), (np.linalg, "np.linalg."), (np.fft, "np.fft."), (scipy.linalg, "scipy.linalg.")):
        for n in sorted(dir(module)):
            f = getattr(module, n, None)
            if n.startswith("_") or n in SKIP or not callable(f) or isinstance(f, type):
                continue
            yield prefix + n, f
            if isinstance(f, np.ufunc):
                for m in ("reduce", "accumulate", "outer"):
                    yield prefix + n + "." + m, getattr(f, m)


def call(f, args):
    env = names()
    env["F"] = f
    try:
        return kinds(eval("F(%s)" % args, env))
    except Exception:
        return None


def calls():
    for a in ARGS + ENDS:
        yield a
        if a in WITH_WORDS:
            for w in WORDS:
                yield a + "," + w


def record():
    # (each function in its own process: NumPy crashes on some calls, as np.stack of a matrix, and those are left out)
    lines = []
    for name, f in functions():
        types = {}
        read, write = os.pipe()
        if os.fork() == 0:
            for a in calls():
                os.write(write, ("%s\t%s\n" % (a, call(f, a))).encode())
            os._exit(0)
        os.close(write)
        with os.fdopen(read) as answers:
            for line in answers:
                a, t = line.rstrip("\n").split("\t")
                if "matrix" in t or "array" in t or a in ENDS and "scalar" in t:
                    types.setdefault(t, []).append(a)
        os.wait()
        for t in sorted(types):
            lines.append("%s\t%s\t%s\n" % (name, t, "; ".join(types[t])))
    return lines


if REAL:
    if "--write" in sys.argv:
        with open(RECORD, "w") as out:
            out.writelines(record())
    elif "--check" in sys.argv:
        with open(RECORD) as was:
            if was.readlines() != record():
                print("STALE matrix_walk.txt")
else:
    have = dict(functions())
    with open(RECORD) as was:
        for line in was:
            name, want, args = line.rstrip("\n").split("\t")
            if name not in have:
                continue
            for a in args.split("; "):
                got = call(have[name], a)
                if got is None or got == want or name in DEVIATIONS and got != "array":
                    continue
                print("DIFFERENT %s(%s): numpy %s, sagebrush %s" % (name, a, want, got))
print("walked")
