# matplotlib's fill_between as matplotlib's (the Codex audit B1574, items 1 to 5, and the size checks of item 14): the
# polygons (get_paths' vertices) and the limits for where (its runs of True, an isolated True a polygon of no area, a
# mask of the wrong size refused), interpolate (each polygon ending at the curves' crossing, a neighbour that isn't finite
# ending it at its own point), step 'pre', 'post' and 'mid', points not finite leaving gaps (a single point's pair
# dropped whole), single values broadcast against x, and arrays of unequal sizes or more than one dimension refused.
# test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py), which
# test/mpl-fill-between.test.ts compares Sagebrush's with.
import warnings
warnings.simplefilter("ignore")
import numpy as np
import matplotlib.pyplot as plt
nan = float("nan")
def r6(v):
    v = float(v)
    return 0.0 if v == 0 else round(v, 6)
def show(label, f):
    fig, ax = plt.subplots()
    try:
        c = f(ax)
        paths = [[(r6(a), r6(b)) for a, b in p.vertices.tolist()] for p in c.get_paths()]
        codes = sorted(set(tuple(p.codes.tolist()) for p in c.get_paths()), key=len)
        paths = (paths, codes)
        print(label, paths, tuple(r6(v) for v in ax.get_xlim()), tuple(r6(v) for v in ax.get_ylim()))
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")
show("plain", lambda ax: ax.fill_between([0, 1, 2], [1, 2, 1]))
show("where all false", lambda ax: ax.fill_between([0, 1], [1, 1], where=[False, False]))
show("where short", lambda ax: ax.fill_between([0, 1], [1, 1], where=[True]))
show("where gap", lambda ax: ax.fill_between([0, 1, 2, 3, 4], [1, 2, 3, 2, 1], where=[1, 1, 0, 1, 1]))
show("where isolated", lambda ax: ax.fill_between([0, 1, 2], [1, 1, 1], where=[0, 1, 0]))
show("interpolate", lambda ax: ax.fill_between([0, 2], [-1, 1], where=[False, True], interpolate=True))
show("interpolate off", lambda ax: ax.fill_between([0, 2], [-1, 1], where=[False, True]))
show("interpolate both ends", lambda ax: ax.fill_between([0, 1, 2, 3], [-1, 1, 1, -1], where=[0, 1, 1, 0], interpolate=True))
show("interpolate y2 array", lambda ax: ax.fill_between([0, 1, 2], [0, 2, 0], [1, 1, 1], where=np.array([0, 2, 0]) > 1, interpolate=True))
show("interpolate no where", lambda ax: ax.fill_between([0, 1, 2], [0, 2, 0], [1, 1, 1], interpolate=True))
show("interpolate nan neighbour", lambda ax: ax.fill_between([0, 1, 2], [nan, 1, 2], where=[1, 1, 1], interpolate=True))
show("interpolate nan after", lambda ax: ax.fill_between([0, 1, 2], [1, 2, nan], where=[1, 1, 1], interpolate=True))
for st in ("mid", "pre", "post"):
    show("step " + st, lambda ax: ax.fill_between([0, 2], [1, 3], step=st))
    show("step 3 " + st, lambda ax: ax.fill_between([0, 1, 3], [1, 3, 2], [0, -1, 0], step=st))
show("step single mid", lambda ax: ax.fill_between([5], [1], step="mid"))
show("step where", lambda ax: ax.fill_between([0, 1, 2, 3], [1, 2, 3, 4], step="post", where=[1, 1, 0, 1]))
show("step bad", lambda ax: ax.fill_between([0, 1], [1, 2], step="side"))
show("nan gap", lambda ax: ax.fill_between([0, 1, 2, 3, 4], [1, 1, nan, 1, 1]))
show("nan pair", lambda ax: ax.fill_between([0, 1], [nan, 1], [-20, 0]))
show("inf x", lambda ax: ax.fill_between([0, np.inf, 2, 3], [1, 1, 1, 1]))
show("nan y2", lambda ax: ax.fill_between([0, 1, 2], [1, 1, 1], [0, nan, 0]))
show("all nan", lambda ax: ax.fill_between([nan], [1]))
show("scalar y1", lambda ax: ax.fill_between([0, 2], 1))
show("scalar both", lambda ax: ax.fill_between([0, 1, 2], 2, 1))
show("scalar x", lambda ax: ax.fill_between(1, [1, 2, 3]))
show("scalar nan y2", lambda ax: ax.fill_between([0, 1], [1, 1], nan))
show("one point", lambda ax: ax.fill_between([0], [1]))
show("empty", lambda ax: ax.fill_between([], []))
show("unequal", lambda ax: ax.fill_between([0, 1, 2], [1, 2]))
show("unequal y2", lambda ax: ax.fill_between([0, 1, 2], [1, 2, 3], [0, 1]))
show("2-D x", lambda ax: ax.fill_between([[0]], [1]))
show("2-D y1", lambda ax: ax.fill_between([0, 1], [[1, 2]]))
show("numpy arrays", lambda ax: ax.fill_between(np.arange(4.0), np.array([1, 3, 2, 4]), np.array([0, 1, 0, 1]), where=np.array([1, 2, 0, 3]) > 0))
show("ints", lambda ax: ax.fill_between(range(3), [1, 2, 3]))
show("reversed x", lambda ax: ax.fill_between([3, 2, 1], [1, 2, 1], where=[1, 1, 0], interpolate=True))
show("where list of ints", lambda ax: ax.fill_between([0, 1, 2], [1, 1, 1], where=[1, 0, 1]))
show("where 2-D same size", lambda ax: ax.fill_between([0, 1], [1, 1], where=[[True, True]]))
# (the Codex review of round 1: buffers and other sequences as coordinates and as where, the curves' difference
# and the steps' midpoints in the arrays' own types, a complex value not finite, and a log axis's limits)
import array, collections
show("array.array", lambda ax: ax.fill_between(array.array("h", [0, 1]), [1, 2]))
show("memoryview", lambda ax: ax.fill_between(memoryview(array.array("d", [0, 1, 2])), [1, 2, 3]))
show("bytearray", lambda ax: ax.fill_between(bytearray([0, 1]), [1, 2]))
show("deque", lambda ax: ax.fill_between([0, 1], collections.deque([1, 2])))
show("where memoryview", lambda ax: ax.fill_between([0, 1, 2], [1, 1, 1], where=memoryview(bytearray([1, 0, 1]))))
show("uint8 interpolate", lambda ax: ax.fill_between([0, 2], np.array([0, 2], dtype="uint8"), np.array([1, 1], dtype="uint8"), where=[0, 1], interpolate=True))
show("int8 interpolate", lambda ax: ax.fill_between([0, 2], np.array([-100, 100], dtype="int8"), np.array([100, -100], dtype="int8"), where=[0, 1], interpolate=True))
show("bool interpolate", lambda ax: ax.fill_between([0, 2], [False, True], [True, False], where=[0, 1], interpolate=True))
show("uint8 mid step", lambda ax: ax.fill_between(np.array([200, 220], dtype="uint8"), [1, 2], step="mid"))
show("bool mid step", lambda ax: ax.fill_between(np.array([True, True]), [1, 2], step="mid"))
show("complex inf", lambda ax: ax.fill_between([0, 1, 2], [1, complex(2, float("inf")), 3]))
show("complex inf x", lambda ax: ax.fill_between([0, complex(1, float("nan")), 2], [1, 2, 3]))
show("log x interpolate", lambda ax: (ax.set_xscale("log"), ax.fill_between([1, 10, 100], [-1, 1, 1], where=[0, 1, 1], interpolate=True))[1])
show("log y interpolate", lambda ax: (ax.set_yscale("log"), ax.fill_between([0, 1, 2], [1, 10, 100], [20, 5, 5], where=[0, 1, 1], interpolate=True))[1])
# (the Codex review of round 2: wide unsigned curves, typed buffers keeping their item type, an object array, and a
# crossing next to an x that isn't finite)
show("uint64 interpolate", lambda ax: ax.fill_between([0, 10], np.array([0, 2], dtype="uint64"), np.array([1, 2], dtype="uint64"), where=[1, 1], interpolate=True))
show("int64 interpolate", lambda ax: ax.fill_between([0, 10], np.array([0, 2], dtype="int64"), np.array([1, 1], dtype="int64"), where=[0, 1], interpolate=True))
show("array B mid step", lambda ax: ax.fill_between(array.array("B", [200, 220]), [1, 2], step="mid"))
show("memoryview B mid step", lambda ax: ax.fill_between(memoryview(array.array("B", [200, 220])), [1, 2], step="mid"))
show("bytearray mid step", lambda ax: ax.fill_between(bytearray([200, 220]), [1, 2], step="mid"))
show("array B interpolate", lambda ax: ax.fill_between([0, 10], array.array("B", [0, 2]), array.array("B", [1, 1]), where=[0, 1], interpolate=True))
show("object array", lambda ax: ax.fill_between([0, 1], np.array([1, 2], dtype=object)))
show("x not finite interpolate", lambda ax: ax.fill_between([1, float("-inf")], [-1, 2], interpolate=True))
show("x nan interpolate", lambda ax: ax.fill_between([0, nan, 2], [-1, 1, 2], where=[0, 1, 1], interpolate=True))
