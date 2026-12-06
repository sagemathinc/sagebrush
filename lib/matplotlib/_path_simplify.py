"""Matplotlib's path simplification, for lib/_graphics.py's lines (Line._d): a line of many points drawn through fewer
of them, as matplotlib's renderer draws it by default (rcParams["path.simplify"], "path.simplify_threshold").

Ported from Matplotlib 3.11.1 (src/path_converters.h PathSimplifier, with how its Agg renderer applies it:
PathNanRemover and PathClipper before it, src/_backend_agg.h, and lib/matplotlib/path.py's should_simplify),
Matplotlib License (NOTICE.md).  Runs of points that stay within the tolerance, in pixels, of one straight line become
that line, its farthest points either way kept; nothing is moved, and no point is dropped that is farther than the
tolerance from what is drawn.  Checked against matplotlib's own Path.cleaned(simplify=True, clip=...) on random paths:
the same vertices.
"""

# The segment from (x0, y0) to (x1, y1) cut to the rectangle r = (x1, y1, x2, y2) (Liang-Barsky): (x0, y0, x1, y1,
# moved), moved 4 or more when none of it is in r, else bit 1 for its start moved and bit 2 for its end
def clip_segment(x0, y0, x1, y1, r):
    rx1, ry1, rx2, ry2 = r
    if rx1 <= x0 <= rx2 and ry1 <= y0 <= ry2 and rx1 <= x1 <= rx2 and ry1 <= y1 <= ry2:
        return x0, y0, x1, y1, 0
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, x0 - rx1), (dx, rx2 - x0), (-dy, y0 - ry1), (dy, ry2 - y0)):
        if p == 0:
            if q < 0:
                return x0, y0, x1, y1, 4
        else:
            t = q / p
            if p < 0:
                if t > t1:
                    return x0, y0, x1, y1, 4
                if t > t0:
                    t0 = t
            else:
                if t < t0:
                    return x0, y0, x1, y1, 4
                if t < t1:
                    t1 = t
    if t0 >= t1:  # (only touching the rectangle: none of it in it)
        return x0, y0, x1, y1, 4
    moved = 0
    nx0, ny0, nx1, ny1 = x0, y0, x1, y1
    if t0 > 0.0:
        nx0, ny0 = x0 + t0 * dx, y0 + t0 * dy
        moved |= 1
    if t1 < 1.0:
        nx1, ny1 = x0 + t1 * dx, y0 + t1 * dy
        moved |= 2
    return nx0, ny0, nx1, ny1, moved


# matplotlib's PathClipper of a path of moves (codes True) and lines: each line cut to the rectangle r, the parts
# outside it left out (a move to where a line comes back in); a list of (move, x, y)
def clip_path(codes, xs, ys, r):
    out = []
    moveto, has_init, lastx, lasty = True, False, 0.0, 0.0
    rx1, ry1, rx2, ry2 = r
    for c, x, y in zip(codes, xs, ys):
        if c:
            # (a move after a move: the first one kept, alone, if it is in the rectangle)
            if moveto and has_init and rx1 <= lastx <= rx2 and ry1 <= lasty <= ry2:
                out.append((True, lastx, lasty))
            lastx, lasty, has_init, moveto = x, y, True, True
            continue
        x0, y0, x1, y1, moved = clip_segment(lastx, lasty, x, y, r)
        if moved < 4:
            if moved & 1 or moveto:
                out.append((True, x0, y0))
            out.append((False, x1, y1))
            moveto = False
        lastx, lasty = x, y
    if moveto and has_init and rx1 <= lastx <= rx2 and ry1 <= lasty <= ry2:
        out.append((True, lastx, lasty))
    return out


# matplotlib's PathSimplifier of a path of (move, x, y), all finite, the tolerance tol in its units: a list of
# (move, x, y), the path drawn
def simplify_path(pts, tol):
    out = []
    t2 = tol * tol
    moveto, after_moveto, clipped = True, False, False
    lastx = lasty = 0.0
    origdx = origdy = orignorm2 = 0.0
    fwd = bwd = 0.0
    lastfwd = lastbwd = False
    nextx = nexty = nextbx = nextby = 0.0
    startx = starty = 0.0

    def push():
        # (matplotlib's _push: the line built so far, its farthest points either way; its move to the last point when
        # clipped is never taken, since a line is only built after that move is written)
        if bwd > 0.0:
            if lastfwd:
                out.append((False, nextbx, nextby))
                out.append((False, nextx, nexty))
            else:
                out.append((False, nextx, nexty))
                out.append((False, nextbx, nextby))
        else:
            out.append((False, nextx, nexty))
        if not lastfwd and not lastbwd:
            out.append((False, lastx, lasty))
    for c, x, y in pts:
        if moveto or c:
            if orignorm2 != 0.0 and not after_moveto:
                push()
            after_moveto, moveto, clipped = True, False, True
            lastx, lasty = x, y
            orignorm2 = bwd = 0.0
            continue
        after_moveto = False
        if orignorm2 == 0.0:
            if clipped:
                out.append((True, lastx, lasty))
                clipped = False
            origdx, origdy = x - lastx, y - lasty
            orignorm2 = origdx * origdx + origdy * origdy
            fwd, bwd = orignorm2, 0.0
            lastfwd, lastbwd = True, False
            startx, starty = lastx, lasty
            nextx = lastx = x
            nexty = lasty = y
            continue
        # (the distance of this point from the line being built, across it: small enough, and the point joins it)
        totdx, totdy = x - startx, y - starty
        totdot = origdx * totdx + origdy * totdy
        paradx = totdot * origdx / orignorm2
        parady = totdot * origdy / orignorm2
        perpdx, perpdy = totdx - paradx, totdy - parady
        if perpdx * perpdx + perpdy * perpdy < t2:
            paranorm2 = paradx * paradx + parady * parady
            lastfwd = lastbwd = False
            if totdot > 0.0:
                if paranorm2 > fwd:
                    lastfwd, fwd, nextx, nexty = True, paranorm2, x, y
            elif paranorm2 > bwd:
                lastbwd, bwd, nextbx, nextby = True, paranorm2, x, y
            lastx, lasty = x, y
            continue
        # (too far: the line built so far is drawn, and the next one starts at its end)
        push()
        origdx, origdy = x - lastx, y - lasty
        orignorm2 = origdx * origdx + origdy * origdy
        fwd, lastfwd = orignorm2, True
        startx, starty = out[-1][1], out[-1][2]
        lastx = nextx = x
        lasty = nexty = y
        bwd, lastbwd = 0.0, False
    if pts:
        end = moveto or after_moveto
        if orignorm2 != 0.0:
            out.append((end, nextx, nexty))
            if bwd > 0.0:
                out.append((end, nextbx, nextby))
            end = False
        out.append((end, lastx, lasty))
    return out
