# matplotlib's errorbar as matplotlib's (the Codex audit B1574, items 6 to 9 and 11, and the shapes of items 15 to 17 and
# 22): errorevery (N, (start, N), a slice, a mask; 0 and other values refused), one-sided bars (lolims, uplims, xlolims,
# xuplims: the bar from the data, a caret capline at its end, an inverted axis flipping it), the container's order (the x
# bars and caps before the y ones), each end in the values' own arithmetic (Python integers exactly, float32 as NumPy
# adds it), fmt 'none' in any case, the errors broadcast as NumPy broadcasts them, None, negative and unsigned errors
# refused, bars not finite left out, and rcParams['errorbar.capsize']. Each case prints the data line or None, the
# caplines (marker, x data, y data), each bar collection's segments and the limits.
# test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py), which
# test/mpl-errorbar.test.ts compares Sagebrush's with.
import warnings
warnings.simplefilter("ignore")
from fractions import Fraction
import numpy as np
import matplotlib.pyplot as plt
nan = float("nan")
def r(v):
    v = float(v)
    return 0.0 if v == 0 else (v if v != v or abs(v) > 1e15 else round(v, 9))
def line(l):
    return (str(l.get_marker()), [r(v) for v in np.ravel(l.get_xdata())], [r(v) for v in np.ravel(l.get_ydata())])
def show(label, f):
    fig, ax = plt.subplots()
    try:
        c = f(ax)
        data = None if c[0] is None else "line"
        caps = [line(l) for l in c[1]]
        bars = [[[(r(a), r(b)) for a, b in s.tolist()] for s in b.get_segments()] for b in c[2]]
        print(label, data, caps, bars, c.has_xerr, c.has_yerr, tuple(r(v) for v in ax.get_xlim()), tuple(r(v) for v in ax.get_ylim()))
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")
# errorevery (item 6)
show("errorevery 2", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery=2))
show("errorevery 3 of 7", lambda ax: ax.errorbar(range(7), range(7), yerr=1, errorevery=3, capsize=2))
show("errorevery tuple", lambda ax: ax.errorbar(range(6), range(6), yerr=1, errorevery=(1, 2)))
show("errorevery slice", lambda ax: ax.errorbar(range(6), range(6), xerr=1, errorevery=slice(2, None, 3)))
show("errorevery mask", lambda ax: ax.errorbar(range(4), range(4), yerr=1, errorevery=[True, False, False, True], capsize=1))
show("errorevery skips every plain point", lambda ax: ax.errorbar([0, 1, 2], [3, 4, 5], yerr=[[.25], [.75]], lolims=[True, False, True], errorevery=[2, 0, 2], capsize=2))
show("errorevery skips every plain x point", lambda ax: ax.errorbar([0, 1, 2], [3, 4, 5], xerr=[[.25], [.75]], xuplims=[True, False, True], errorevery=[0, 2], capsize=2))
show("errorevery empty", lambda ax: ax.errorbar([0, 1], [3, 4], yerr=1, errorevery=[], capsize=2))
show("errorevery skips plain, inverted", lambda ax: (ax.invert_yaxis(), ax.errorbar([0, 1, 2], [3, 4, 5], yerr=1, uplims=[True, False, True], errorevery=[0, 2], capsize=1))[1])
show("errorevery 0", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery=0))
show("errorevery bad tuple", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery=(1, 2, 3)))
show("errorevery string", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery="all"))
show("errorevery float", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery=1.5))
show("errorevery bad mask", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=1, errorevery=[True, False, True]))
# one-sided (item 7)
show("lolims", lambda ax: ax.errorbar([0], [1], yerr=1, lolims=True))
show("uplims", lambda ax: ax.errorbar([0], [1], yerr=1, uplims=True))
show("xlolims", lambda ax: ax.errorbar([0], [1], xerr=1, xlolims=True))
show("xuplims", lambda ax: ax.errorbar([0], [1], xerr=1, xuplims=True))
show("lolims capsize", lambda ax: ax.errorbar([0, 1, 2], [1, 2, 3], yerr=[0.5, 1, 1.5], lolims=[True, False, True], capsize=3))
show("both lims", lambda ax: ax.errorbar([0, 1], [1, 2], yerr=1, lolims=True, uplims=[False, True], capsize=2))
show("lims inverted", lambda ax: (ax.invert_yaxis(), ax.errorbar([0], [1], yerr=1, lolims=True))[1])
show("lims asym", lambda ax: ax.errorbar([0, 1], [5, 5], yerr=[[1, 2], [3, 4]], uplims=True, xerr=1, xlolims=[True, False], capsize=1))
# member order (item 8)
show("order", lambda ax: ax.errorbar([0], [1], xerr=1, yerr=2, capsize=2))
show("order no caps", lambda ax: ax.errorbar([0, 1], [1, 2], xerr=[1, 2], yerr=[3, 4]))
# precision (item 9)
show("big int", lambda ax: ax.errorbar([0], [2**53 + 1], yerr=2**53))
show("big int x", lambda ax: ax.errorbar([2**60 + 3], [0], xerr=2**60))
show("decimal cancel", lambda ax: ax.errorbar([0], [0.3], yerr=0.1))
show("float32", lambda ax: ax.errorbar(np.array([0], np.float32), np.array([0.1], np.float32), yerr=np.float32(0.3)))
show("float32 err array", lambda ax: ax.errorbar([0], [1.1], yerr=np.array([0.7], np.float32)))
show("fraction", lambda ax: ax.errorbar([0], [Fraction(1, 3)], yerr=Fraction(1, 3)))
show("int64 array", lambda ax: ax.errorbar(np.array([0]), np.array([2**40 + 1]), yerr=np.array([2**40])))
# fmt case (item 11)
for f in ("none", "NONE", "None", "nOnE"):
    show("fmt " + f, lambda ax: ax.errorbar([0, 1], [1, 2], yerr=1, fmt=f))
# shapes, broadcasting and checks
show("2xN", lambda ax: ax.errorbar([0, 1], [1, 2], yerr=[[0.5, 1], [1, 2]]))
show("2x1 broadcast", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=[[1], [2]]))
show("1xN broadcast", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=[[1, 2]]))
show("1x1 broadcast", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=[[1]]))
show("one of N", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=[1]))
show("bad shape", lambda ax: ax.errorbar([0, 1], [2, 3], yerr=[1, 2, 3]))
show("x y unequal", lambda ax: ax.errorbar([0, 1], [2], yerr=1))
show("negative", lambda ax: ax.errorbar([0], [1], yerr=-1))
show("both negative", lambda ax: ax.errorbar([0], [1], xerr=-1, yerr=-1))
show("nan err", lambda ax: ax.errorbar([0, 1], [1, 2], yerr=[nan, 1]))
show("none err", lambda ax: ax.errorbar([0], [1], yerr=[None]))
show("uint8 err", lambda ax: ax.errorbar([0], [1], yerr=np.array([1], np.uint8)))
show("uint8 zero", lambda ax: ax.errorbar([0], [1], yerr=np.array([0], np.uint8)))
show("empty", lambda ax: ax.errorbar([], [], yerr=1))
show("scalar xy", lambda ax: ax.errorbar(1, 2, yerr=0.5, xerr=0.25, capsize=1))
show("rc capsize", lambda ax: (plt.rcParams.update({"errorbar.capsize": 4}), ax.errorbar([0], [1], yerr=1))[1])
plt.rcParams.update({"errorbar.capsize": 0})
show("capsize -1", lambda ax: ax.errorbar([0], [1], yerr=1, capsize=-1))
show("no errors", lambda ax: ax.errorbar([0, 1], [1, 2]))
show("inf err and nan y", lambda ax: ax.errorbar([0, 1], [1, nan], yerr=[np.inf, 1], xerr=[nan, 1]))
show("nan x", lambda ax: ax.errorbar([nan, 1], [1, 2], yerr=1, capsize=1))
# (the Codex review of round 1: NumPy's arithmetic for numeric arrays with a list or a scalar error, unsigned and
# wrapping errors, an end not finite dropped alone, carets' marker size, caps left out when the y errors are refused,
# fancy selectors, error shapes deeper than 2, and the errors checked even with no data)
show("int8 data scalar error", lambda ax: ax.errorbar([0], np.array([127], dtype=np.int8), yerr=2, fmt="none"))
show("float32 data tiny error", lambda ax: ax.errorbar([0], np.array([1], dtype=np.float32), yerr=[1e-8], fmt="none"))
show("uint8 error 128", lambda ax: ax.errorbar([0], [1], yerr=np.array([128], dtype=np.uint8), fmt="none"))
show("uint8 error rows", lambda ax: ax.errorbar([0], [1], yerr=np.array([[128], [200]], dtype=np.uint8), fmt="none"))
show("int8 data int8 error", lambda ax: ax.errorbar([0], np.array([100], dtype=np.int8), yerr=np.array([100], dtype=np.int8)))
show("bool error array", lambda ax: ax.errorbar([0, 1], [1, 2], yerr=np.array([True, False])))
show("nan lower error", lambda ax: ax.errorbar([0], [1], yerr=[[nan], [2]]))
show("inf lower error capsize", lambda ax: ax.errorbar([0], [1], yerr=[[np.inf], [2]], capsize=1))
show("errorevery range", lambda ax: ax.errorbar([0, 1, 2], [1, 2, 3], yerr=1, errorevery=range(1, 3)))
show("errorevery array.array", lambda ax: ax.errorbar([0, 1, 2], [1, 2, 3], yerr=1, errorevery=__import__("array").array("q", [0, 2])))
show("errorevery memoryview", lambda ax: ax.errorbar([0, 1, 2], [1, 2, 3], yerr=1, errorevery=memoryview(__import__("array").array("q", [1]))))
show("3-D error", lambda ax: ax.errorbar([0, 1], [1, 2], yerr=[[[1], [2]], [[2], [3]]]))
show("empty data none error", lambda ax: ax.errorbar([], [], yerr=[None]))
show("empty data negative", lambda ax: ax.errorbar([], [], yerr=-1))
# (the Codex review of round 2: a list of NumPy arrays as the two rows, and column arrays as matplotlib broadcasts
# them)
show("uint8 rows as a list", lambda ax: ax.errorbar([0], [1], yerr=[np.array([128], np.uint8), np.array([128], np.uint8)], fmt="none"))
show("float32 rows as a list", lambda ax: ax.errorbar([0], np.array([1], np.float32), yerr=[np.array([1e-8], np.float32)] * 2, fmt="none"))
show("column arrays", lambda ax: ax.errorbar(np.array([[1], [2]]), np.array([[3], [4]]), yerr=1))
show("column arrays capsize", lambda ax: ax.errorbar(np.array([[1], [2]]), np.array([[3], [4]]), yerr=1, capsize=2))
show("column arrays x errors", lambda ax: ax.errorbar(np.array([[1], [2]]), np.array([[3], [4]]), xerr=[0.5, 1]))
# (positional arguments in matplotlib 3.11.1's order after fmt, with its deprecation warning naming ecolor; color and
# label keywords only; and column coordinates' ends in the values' own arithmetic, exact for Python integers)
def show_warn(label, f):
    fig, ax = plt.subplots()
    w = []
    def said():
        return [type(x.message).__name__ + ": " + str(x.message) for x in w if "errorbar" in str(x.message)]
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            c = f(ax)
        caps = [line(l) for l in c[1]]
        bars = [[[(r(a), r(b)) for a, b in s.tolist()] for s in b.get_segments()] for b in c[2]]
        print(label, caps, bars, said())
    except Exception as e:
        print(label, type(e).__name__, e, said())
    plt.close("all")
def show_strict(label, f):
    # (warnings as errors: the deprecation warning raised before a count or a repeat is refused)
    fig, ax = plt.subplots()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            f(ax)
        print(label, "no error")
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")
show_warn("positional lims", lambda ax: ax.errorbar([0], [1], 1, None, '', None, None, 0, False, False, True))
show_warn("positional ecolor", lambda ax: ax.errorbar([0], [1], 1, None, 'o', 'r'))
show_warn("positional capsize", lambda ax: ax.errorbar([0], [1], 1, None, '', None, None, 3))
show_warn("positional errorevery", lambda ax: ax.errorbar([0, 1, 2], [1, 2, 3], 1, None, '', None, None, 0, False, False, False, False, False, 2))
show_warn("positional xlims", lambda ax: ax.errorbar([0], [1], None, 1, '', None, None, 2, False, False, False, True))
show_warn("too many positional", lambda ax: ax.errorbar([0], [1], 1, None, '', None, None, 0, False, False, False, False, False, 1, None, None, 99))
show_warn("fmt positional no warning", lambda ax: ax.errorbar([0], [1], 1, None, 'o'))
show_warn("color and label keywords", lambda ax: ax.errorbar([0], [1], 1, color='r', label='x'))
show_warn("column exact", lambda ax: ax.errorbar(np.array([[0]]), [2**53 + 1], yerr=2**53))
show_warn("column exact x", lambda ax: ax.errorbar([2**53 + 1], np.array([[0]]), xerr=2**53))
show_warn("column int list err", lambda ax: ax.errorbar(np.array([[1], [2]]), np.array([[3], [4]]), yerr=[1, 2], capsize=1))
show_warn("column three", lambda ax: ax.errorbar(np.array([[1], [2], [3]]), np.array([[3], [4], [5]]), yerr=1))
show_warn("column float32", lambda ax: ax.errorbar(np.array([[0]]), np.array([[1]], np.float32), yerr=np.float32(1e-8)))
def sizes(ax):
    c = ax.errorbar([0, 1], [1, 2], yerr=1, lolims=[True, False], capsize=12)
    d = ax.errorbar([0], [1], yerr=1, uplims=True)
    print("marker sizes", [l.get_markersize() for l in c[1]], [l.get_markersize() for l in d[1]])
sizes(plt.subplots()[1])
def partial(ax):
    try:
        ax.errorbar([0], [1], xerr=2, yerr=-1)
    except ValueError as e:
        print("partial", e, tuple(r(v) for v in ax.get_xlim()), tuple(r(v) for v in ax.get_ylim()))
partial(plt.subplots()[1])
# (a parameter given both positionally and by keyword, the default value too: matplotlib's TypeError after the warning)
show_warn("positional and keyword ecolor", lambda ax: ax.errorbar([0], [1], 1, None, '', 'r', ecolor='b'))
show_warn("positional and keyword default", lambda ax: ax.errorbar([0], [1], 1, None, '', None, None, None, False, False, False, False, False, 1, uplims=False))
show_warn("positional and keyword elinestyle", lambda ax: ax.errorbar([0], [1], 1, None, '', *([None] * 11), elinestyle=None))
show_warn("pyplot repeat", lambda ax: plt.errorbar([0], [1], 1, None, '', 'r', ecolor='b'))
show_warn("pyplot too many", lambda ax: plt.errorbar([0], [1], 1, None, '', *([None] * 12)))
show_strict("strict too many", lambda ax: ax.errorbar([0], [1], 1, None, '', *([None] * 12)))
show_strict("strict repeat", lambda ax: ax.errorbar([0], [1], 1, None, '', 'r', ecolor='b'))
# (x or y of more than two dimensions: matplotlib's ValueError, with fmt 'none' too; the size checked first)
show_warn("3-D y", lambda ax: ax.errorbar([0], np.array([[[1]]]), yerr=1))
show_warn("3-D x", lambda ax: ax.errorbar(np.array([[[0]]]), [1], yerr=1))
show_warn("3-D y fmt none", lambda ax: ax.errorbar([0], np.array([[[1, 2]]]), yerr=1, fmt="none"))
show_warn("3-D y no errors", lambda ax: ax.errorbar([0], [[[1]]]))
show_warn("3-D y size", lambda ax: ax.errorbar([0, 1], np.array([[[1]]]), yerr=1))
# (the 3-D Axes' errorbar takes matplotlib's 3-D signature: a fourth positional argument is zerr, not the 2-D xerr)
import inspect
from mpl_toolkits.mplot3d import Axes3D
print("3-D signature", inspect.signature(Axes3D.errorbar))
print("3-D binding", dict(inspect.signature(Axes3D.errorbar).bind(None, [1], [2], [3], 0.5, 0.25).arguments))
