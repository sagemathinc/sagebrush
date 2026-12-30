"""Tests of lib/_matlab_spy.py."""
import numpy as np
from _matlab_spy import spy_plan, _MARKERS, _COLORS


def refuses(words, *a):
    try:
        spy_plan(*a)
    except ValueError as e:
        assert words in str(e), str(e)
    else:
        raise AssertionError(f"accepted: {a}")


# The page's example: a 60-by-60 matrix with 180 nonzeros (three per column, as in
# bucky; the places here are made up).
jj = np.repeat(np.arange(1, 61), 3)
ii = (jj + np.tile([1, 7, 30], 60) - 1) % 60 + 1
p = spy_plan(60, 60, ii, jj, [])
assert p["xlabel"] == "nz = 180" and p["xlim"] == p["ylim"] == (0, 61)
assert p["ydir"] == "reverse" and p["box"] is True and p["line_style"] == "none"
assert p["plot_box_aspect"] == (1, 1, 1)
assert (p["x"] == jj).all() and (p["y"] == ii).all()
assert p["marker"] == "." and p["color"] is None and p["rgb"] is None
assert 1 < p["marker_size"] < 240 / 61
q = spy_plan(60, 60, ii, jj, ["ro"])
assert (q["marker"], q["color"], q["rgb"], q["linespec"]) == ("o", "r", (1, 0, 0), "ro")
assert q["marker_size"] == p["marker_size"]
q = spy_plan(60, 60, ii, jj, ["ro", 2.0])
assert (q["marker"], q["color"], q["marker_size"]) == ("o", "r", 2)
q = spy_plan(60, 60, ii, jj, [3.0])                     # spy(A,3)
assert (q["marker"], q["color"], q["marker_size"]) == (".", None, 3)


def spec(s):
    r = spy_plan(2, 2, [1], [1], [s])
    return r["marker"], r["color"]


assert spec("r*") == spec("*r") == ("*", "r")           # any order
assert spec("or") == ("o", "r")
assert spec("x") == ("x", None) and spec("g") == (".", "g")
assert spec("gs") == ("square", "g") and spec("d") == ("diamond", None)
for a, ma in _MARKERS.items():
    for c, co in _COLORS.items():
        assert spec(a + c) == spec(c + a) == (ma, co), (a, c)

for s in ("--", "-r", "r:", "o-.", "--or"):
    refuses("line style", 2, 2, [1], [1], [s])
for s, w in (("rb", "more than one color"), ("ox", "more than one marker"),
             ("q", "cannot read"), ("R", "cannot read"), ("r o", "cannot read"),
             ("p", "cannot read"), ("h", "cannot read"), ("", "empty")):
    refuses(w, 2, 2, [1], [1], [s])
for z in (0.0, -1.0, -2.5, float("nan"), float("inf")):
    refuses("positive finite", 2, 2, [1], [1], [z])
for z in (0.5, 4.5, 3, np.float64(2.25)):              # fractions: ours
    assert spy_plan(2, 2, [1], [1], [z])["marker_size"] == z
    assert spy_plan(2, 2, [1], [1], ["r*", z])["marker_size"] == z
refuses("order", 2, 2, [1], [1], [5.0, "r"])            # only the documented order
refuses("order", 2, 2, [1], [1], ["r", "o"])
refuses("order", 2, 2, [1], [1], [1.0, 2.0])
refuses("too many", 2, 2, [1], [1], ["r", 2.0, 2.0])
for bad in (True, None, [1.0], 1j):
    refuses("after the matrix", 2, 2, [1], [1], [bad])
refuses("from 1 to 2", 2, 2, [3], [1], [])
refuses("from 1 to 2", 2, 2, [1], [0], [])
refuses("from 1 to 2", 2, 2, [1], [float("nan")], [])
refuses("as many", 2, 2, [1, 2], [1], [])
refuses("nonnegative", -1, 2, [], [], [])

# Empty and all-zero
for m, n in ((0, 0), (0, 5), (5, 0), (4, 4)):
    e = spy_plan(m, n, [], [], [])
    assert e["xlabel"] == "nz = 0" and len(e["x"]) == len(e["y"]) == 0
    assert e["xlim"] == (0, n + 1) and e["ylim"] == (0, m + 1)
    assert min(e["plot_box_aspect"]) == 1
assert spy_plan(0, 5, [], [], [])["plot_box_aspect"] == (5, 1, 1)

# Shapes: the box follows the matrix up to 1 to 10
for m, n, a in ((1, 5, (5, 1, 1)), (5, 1, (1, 5, 1)), (1, 10, (10, 1, 1)),
                (1, 1000, (10, 1, 1)), (1000, 1, (1, 10, 1)), (20, 30, (1.5, 1, 1))):
    r = spy_plan(m, n, [m], [n], [])
    assert r["plot_box_aspect"] == a and (r["x"][0], r["y"][0]) == (n, m)
one = spy_plan(1, 1, [1], [1], [])
assert one["xlabel"] == "nz = 1" and one["xlim"] == (0, 2) and one["marker_size"] == 12

# The default size: never grows with the matrix; neighbours stay apart until 1 point
last = 99
for n in (1, 5, 10, 20, 50, 100, 150, 200, 1000, 10**6, 10**12):
    s = spy_plan(n, n, [], [], [])["marker_size"]
    assert 1 <= s <= last and (s == 1 or s < 240 / (n + 1))
    last = s
assert last == 1

# A large one
k = np.arange(1, 10**6 + 1)
r = spy_plan(10**6, 10**6, k, k, [])
assert r["xlabel"] == "nz = 1000000" and r["ylim"] == (0, 10**6 + 1)
print("all passed")
