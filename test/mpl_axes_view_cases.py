# Axes view state as matplotlib 3.11.2's (the Codex audit B36, F1-F4): autoscale(tight=True) setting that axis's
# margins to 0; imshow keeping limits set by set_xlim/set_ylim or autoscale(False); imshow(aspect='auto') dropping an
# earlier aspect; autoscale() keeping an axis's direction (an image's reversed extent, an inverted axis); and
# autoscale(enable=None) (a fixed axis left fixed; both axes, whatever axis says), set_xlim(auto=True)
# before imshow, tight and fixed limits on shared axes, autoscale() of an axis without data keeping its view.
# test/mpl-axes-view.test.ts compares the output with matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
def r(v):
    return tuple(round(float(x), 9) for x in v)
def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
# F1
case("tight both", lambda ax: (ax.plot([0, 1], [0, 1]), ax.autoscale(tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("tight x", lambda ax: (ax.plot([0, 1], [0, 1]), ax.autoscale(axis="x", tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("tight y then data", lambda ax: (ax.plot([0, 1], [0, 1]), ax.autoscale(axis="y", tight=True), ax.plot([0, 2], [0, 3]), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("tight False", lambda ax: (ax.plot([0, 1], [0, 1]), ax.autoscale(tight=False), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("tight disabled", lambda ax: (ax.plot([0, 1], [0, 1]), ax.get_xlim(), ax.autoscale(False, tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("tight scatter", lambda ax: (ax.scatter([1, 3], [2, 5]), ax.autoscale(tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
# F2
for org in ("upper", "lower"):
    case("fixed then imshow %s" % org, lambda ax: (ax.set_xlim(0, 10), ax.set_ylim(0, 10), ax.imshow([[0, 1], [2, 3]], origin=org), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("fixed x only then imshow", lambda ax: (ax.set_xlim(0, 10), ax.imshow([[0, 1], [2, 3]]), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("autoscale off then imshow", lambda ax: (ax.plot([0, 5], [0, 5]), ax.get_xlim(), ax.autoscale(False), ax.imshow([[0, 1], [2, 3]]), r(ax.get_xlim()), r(ax.get_ylim()))[4:])
case("fixed, imshow extent", lambda ax: (ax.set_xlim(-1, 1), ax.imshow([[0, 1], [2, 3]], extent=(0, 4, 0, 2)), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("imshow then set_xlim", lambda ax: (ax.imshow([[0, 1], [2, 3]]), ax.set_xlim(0, 10), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("plain imshow", lambda ax: (ax.imshow([[0, 1], [2, 3]]), r(ax.get_xlim()), r(ax.get_ylim()))[1:])
# F3
case("equal then auto", lambda ax: (ax.set_aspect("equal"), ax.imshow([[0, 1], [2, 3]], aspect="auto"), ax.get_aspect())[2])
case("imshow auto", lambda ax: (ax.imshow([[0, 1], [2, 3]], aspect="auto"), ax.get_aspect())[1])
case("imshow default", lambda ax: (ax.imshow([[0, 1], [2, 3]]), ax.get_aspect())[1])
case("imshow 2", lambda ax: (ax.imshow([[0, 1], [2, 3]], aspect=2), ax.get_aspect())[1])
# F4
case("reversed extent autoscale", lambda ax: (ax.imshow([[0, 1], [2, 3]], extent=(4, -2, 8, -3)), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("reversed x only autoscale", lambda ax: (ax.imshow([[0, 1], [2, 3]], extent=(4, -2, -3, 8)), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("lower origin autoscale", lambda ax: (ax.imshow([[0, 1], [2, 3]], origin="lower"), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("upper origin autoscale", lambda ax: (ax.imshow([[0, 1], [2, 3]]), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("inverted line autoscale", lambda ax: (ax.plot([0, 1], [0, 1]), ax.invert_xaxis(), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("set_xlim reversed then autoscale", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(1, 0), ax.autoscale(), r(ax.get_xlim()))[3])
case("set_xlim then autoscale x", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(5, 9), ax.autoscale(axis="x"), r(ax.get_xlim()))[3])
case("partial xlim", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(left=-2), ax.plot([0, 3], [0, 3]), r(ax.get_xlim()))[3])
# autoscale(enable=None) and set_xlim(auto=True)
case("enable None fixed", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(10, 5), ax.autoscale(enable=None, axis="x"), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("enable None tight fixed", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(10, 5), ax.autoscale(enable=None, axis="x", tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("enable None tight", lambda ax: (ax.plot([0, 1], [0, 1]), ax.autoscale(enable=None, axis="x", tight=True), r(ax.get_xlim()), r(ax.get_ylim()))[2:])
case("enable None then data", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(10, 5), ax.autoscale(enable=None), ax.plot([0, 3], [0, 3]), r(ax.get_xlim()), r(ax.get_ylim()))[4:])
case("auto True then imshow", lambda ax: (ax.plot([0, 4], [0, 1]), ax.set_xlim(20, 30, auto=True), ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2)), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
# an axis without data keeps its view
case("no data reversed autoscale", lambda ax: (ax.set_xlim(10, 5), ax.autoscale(axis="x"), r(ax.get_xlim()))[2])
case("no data autoscale then data", lambda ax: (ax.set_xlim(10, 5), ax.autoscale(axis="x"), ax.plot([0, 1], [0, 1]), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
case("no data autoscale both", lambda ax: (ax.set_xlim(2, 3), ax.set_ylim(4, 7), ax.autoscale(), r(ax.get_xlim()), r(ax.get_ylim()))[3:])
# shared axes
def shared(label, f, **kw):
    fig, (a1, a2) = plt.subplots(1, 2, **kw)
    try:
        f(a1, a2)
        out = (r(a1.get_xlim()), r(a1.get_ylim()), r(a2.get_xlim()), r(a2.get_ylim()))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
shared("shared tight", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.autoscale(axis="x", tight=True)), sharex=True)
shared("shared tight, other data", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a2.plot([0, 2], [0, 1]), a1.autoscale(axis="x", tight=True)), sharex=True)
shared("shared tight y", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.autoscale(axis="y", tight=True)), sharey=True)
shared("shared fixed, imshow on the other", lambda a1, a2: (a1.set_xlim(0, 10), a2.imshow([[0, 1], [1, 0]])), sharex=True)
shared("shared imshow", lambda a1, a2: a2.imshow([[0, 1], [1, 0]]), sharex=True)
shared("shared fixed, imshow, data", lambda a1, a2: (a1.set_xlim(0, 10), a2.imshow([[0, 1], [1, 0]]), a1.plot([0, 30], [0, 1])), sharex=True)
# auto=True and auto=None after fixed limits; tight and autoscale(False) on shared axes
Z = [[0, 1], [2, 3]]
case("auto True after fixed, imshow", lambda ax: (ax.set_xlim(10, 20), ax.set_xlim(30, 40, auto=True), ax.imshow(Z), r(ax.get_xlim()))[3])
case("auto None on fresh axes, imshow", lambda ax: (ax.set_xlim(10, 20, auto=None), ax.imshow(Z), r(ax.get_xlim()))[2])
shared("tight, then shared afterwards", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.autoscale(axis="x", tight=True), a1.get_xlim(), a2.sharex(a1)))
shared("tight shared, then data on the other", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.autoscale(axis="x", tight=True), a1.get_xlim(), a2.get_xlim(), a2.plot([0, 2], [0, 1]), a2.get_xlim()), sharex=True)
shared("autoscale off on one, imshow on the other", lambda a1, a2: (a1.plot([0, 5], [0, 1]), a1.get_xlim(), a2.get_xlim(), a1.autoscale(False, axis="x"), a2.imshow(Z), a2.get_xlim()), sharex=True)
# autoscaling off on one shared Axes, the other's still on; text on a shared tight axis; fixed limits taken by sharing
# and by clearing
shared("autoscale off on one, data on it, the other read", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.get_xlim(), a2.get_xlim(), a2.autoscale(False, axis="x"), a2.plot([0, 3], [0, 1]), a1.get_xlim()), sharex=True)
shared("text on a shared tight axis", lambda a1, a2: (a1.plot([0, 1], [0, 1]), a1.autoscale(axis="x", tight=True), a1.get_xlim(), a2.get_xlim(), a2.text(10, 10, "label")), sharex=True)
shared("fixed, then shared, imshow", lambda a1, a2: (a1.set_xlim(0, 10), a2.sharex(a1), a2.imshow(Z)))
shared("fixed, the other cleared, imshow", lambda a1, a2: (a1.set_xlim(0, 10), a2.clear(), a2.imshow(Z)), sharex=True)
# the Axes the other joined cleared: both autoscale again (an image's direction, a line's data)
shared("fixed, shared, the leader cleared, imshow", lambda a1, a2: (a1.set_ylim(0, 10), a2.sharey(a1), a1.clear(), a2.imshow(Z)))
shared("fixed, shared, the leader cleared, data", lambda a1, a2: (a1.set_xlim(0, 10), a2.sharex(a1), a1.clear(), a2.plot([0, 3], [0, 1])))
