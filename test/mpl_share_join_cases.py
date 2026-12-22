# Shared-axis joins, every combination, against Matplotlib 3.11.1 (Agg; test/mpl_share_join_cases.expected): the
# shared view as each Axes reads it at the end, for
#   the axis shared (x with sharex and axvline, y with sharey and axhline),
#   how it is joined (the constructor's sharex=/sharey= or the .sharex()/.sharey() method),
#   the order (the data before the join, or the join before the data),
#   a read before the join, a draw before it, or neither,
#   and on each side: nothing, a line, an image with or without its extent, or limits set with auto=True, each with
#   no reference line, one inside its bounds or one outside them.
# One line a case: its name, then the two Axes' limits on the shared axis (or the error raised).
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

BASES = ("empty", "plot", "imshow", "extent", "setlim")
REFS = ("none", "in", "out")
# (side 0 is the Axes joined to, side 1 the joiner: their data differ, so that the shared view shows whose it is)
PLOT = (([0, 1, 2, 3], [0, 1, 2, 3]), ([2, 6], [2, 6]))
EXTENT = ((0, 2, 0, 2), (1, 4, 1, 4))
SETLIM = ((0, 2), (1, 5))
# (a value inside each base's bounds; 20 is outside every one)
INSIDE = {"empty": (0.5, 0.5), "plot": (1, 3), "imshow": (0.5, 0.5), "extent": (1, 2), "setlim": (1, 2)}


def r(lim):
    return tuple(round(float(v), 6) for v in lim)


def put(ax, axis, side, base, ref):
    if base == "plot":
        ax.plot(*PLOT[side])
    elif base == "imshow":
        ax.imshow([[0, 1], [1, 0]])
    elif base == "extent":
        ax.imshow([[0, 1], [1, 0]], extent=EXTENT[side])
    elif base == "setlim":
        (ax.set_xlim if axis == "x" else ax.set_ylim)(*SETLIM[side], auto=True)
    if ref != "none":
        v = INSIDE[base][side] if ref == "in" else 20
        (ax.axvline if axis == "x" else ax.axhline)(v)


def lim(ax, axis):
    return r(ax.get_xlim() if axis == "x" else ax.get_ylim())


def case(axis, how, order, seen, sa, sb):
    fig = plt.figure()
    try:
        kw = {"share" + axis: None}

        def between(axes):
            # (before the join: each Axes' limits read, or the figure drawn)
            if seen == "read":
                for ax in axes:
                    lim(ax, "x"), lim(ax, "y")
            elif seen == "draw":
                fig.canvas.draw()

        a = fig.add_subplot(2, 1, 1)
        if how == "ctor":
            if order == "data first":
                put(a, axis, 0, *sa)
                between([a])
                kw["share" + axis] = a
                b = fig.add_subplot(2, 1, 2, **kw)
                put(b, axis, 1, *sb)
            else:
                kw["share" + axis] = a
                b = fig.add_subplot(2, 1, 2, **kw)
                put(a, axis, 0, *sa)
                between([a, b])
                put(b, axis, 1, *sb)
        else:
            b = fig.add_subplot(2, 1, 2)
            join = b.sharex if axis == "x" else b.sharey
            if order == "data first":
                put(a, axis, 0, *sa)
                put(b, axis, 1, *sb)
                between([a, b])
                join(a)
            else:
                join(a)
                put(a, axis, 0, *sa)
                between([a, b])
                put(b, axis, 1, *sb)
        return "%s %s" % (lim(a, axis), lim(b, axis))
    except Exception as e:
        return "!! %s %s" % (type(e).__name__, str(e)[:60])
    finally:
        plt.close(fig)


for axis in ("x", "y"):
    for how in ("ctor", "method"):
        for order in ("data first", "join first"):
            for seen in ("none", "read", "draw"):
                for ba in BASES:
                    for ra in REFS:
                        for bb in BASES:
                            for rb in REFS:
                                print("%s %s %s %s | %s+%s, %s+%s | %s" % (axis, how, order, seen, ba, ra, bb, rb,
                                                                       case(axis, how, order, seen, (ba, ra), (bb, rb))))
