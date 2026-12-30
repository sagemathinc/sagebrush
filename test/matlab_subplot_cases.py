"""Tests of lib/_matlab_subplot.py."""
import math

import _matlab_subplot as sp

position, AREA = sp.position, sp.DEFAULT_AREA


def near(a, b):
    return math.isclose(a, b, rel_tol=0, abs_tol=1e-12)


def check_grid(m, n, area):
    L, B, W, H = area
    cells = [[position(m, n, r * n + c + 1, area) for c in range(n)]
             for r in range(m)]
    w, h = cells[0][0][2:]
    assert w > 0 and h > 0
    for r in range(m):
        for c in range(n):
            x, y, cw, ch = cells[r][c]
            assert (cw, ch) == (w, h)
            assert x == cells[0][c][0] and y == cells[r][0][1]
            if c:
                gap = x - (cells[r][c - 1][0] + w)
                assert 0 < gap <= w + 1e-12
            if r:                       # the row above is higher
                gap = cells[r - 1][c][1] - (y + h)
                assert 0 < gap <= h + 1e-12
    assert near(cells[0][0][0], L) and near(cells[-1][0][1], B)
    assert near(cells[0][-1][0] + w, L + W)
    assert near(cells[0][0][1] + h, B + H)
    # every rectangle, from two opposite corners, both diagonals
    for r0 in range(m):
        for r1 in range(r0, m):
            for c0 in range(n):
                for c1 in range(c0, n):
                    a = position(m, n, [r0*n + c0 + 1, r1*n + c1 + 1], area)
                    b = position(m, n, [r1*n + c0 + 1, r0*n + c1 + 1], area)
                    assert a == b
                    assert near(a[0], cells[0][c0][0])
                    assert near(a[1], cells[r1][0][1])
                    assert near(a[0] + a[2], cells[0][c1][0] + w)
                    assert near(a[1] + a[3], cells[r0][0][1] + h)


for area in (AREA, (0, 0, 1, 1), (0.4, 0.3, 0.05, 0.02)):
    for m in range(1, 7):
        for n in range(1, 7):
            check_grid(m, n, area)

# documented
assert position(1, 1, 1) == list(AREA)
assert position(2, 3, [2, 6]) == position(2, 3, [2, 3, 5, 6])
assert position(2, 2, [3, 4])[1] == AREA[1]             # the lower half
assert position(2, 3, 2)[1] == position(2, 3, 1)[1]     # along the row
assert position(2, 3, 4)[1] < position(2, 3, 1)[1]      # top row first

# our text fits in full up to 3 by 3
for k in (2, 3):
    a, b = position(1, k, 1), position(1, k, 2)
    assert near(b[0] - a[0] - a[2], sp._COLUMN_GAP)
    a, b = position(k, 1, 2), position(k, 1, 1)
    assert near(b[1] - a[1] - a[3], sp._ROW_GAP)

# accepted forms, large grids
assert position(2.0, 2, 3.0) == position(2, 2, [3, 3]) == position(2, 2, (3,))
for size in (1000, 10**6):
    assert min(position(size, size, size * size)[2:]) > 0


def refuses(*args):
    try:
        position(*args)
    except ValueError as error:
        assert str(error).startswith("subplot: ")
    else:
        raise AssertionError(args)


for bad in (0, -1, 5, 1.5, math.nan, math.inf, [], [1, 5], [1, 0], [1, 2.5],
            True, "1", "a", None, 1j, [[1, 2]]):
    refuses(2, 2, bad)
for bad in (0, -2, 1.5, math.nan, "2", None):
    refuses(bad, 2, 1)
    refuses(2, bad, 1)
for bad in ((0, 0, 1), (0, 0, 0, 1), (0, 0, 1, -1), (0, 0, math.nan, 1), 3,
            ("a", 0, 1, 1)):
    refuses(2, 2, 1, bad)
print("all checks passed")
