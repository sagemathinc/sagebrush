# Axes.sharex/sharey joins and the limits they leave, a line per case: the x and y limits of every Axes after the
# joins (and after any step the case adds), as get_xlim/get_ylim give them. (1) #16313: a joiner with data still
# pending on its other axis kept that autoscale pending through the first join, so a second join on that axis
# autoscaled the target over the joiner's data; Matplotlib's sharex sets the joiner's limits (set_xlim, emit=False),
# which reads the joiner's viewLim and so uses up every autoscale pending on both its axes. (2) #16407: an empty
# joiner (no finite data) with an autoscale pending must keep the target's explicit limits, as Matplotlib's
# autoscale_view keeps limits set when the shared axis has no data (seen on a head of #16267; master already gives
# Matplotlib's, guarded here). Each case names its issue. test/mpl-share-join-limits.test.ts compares the output with
# Matplotlib 3.11.1's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def lims(ax):
    x, y = ax.get_xlim(), ax.get_ylim()
    return "(%g, %g) (%g, %g)" % (float(x[0]), float(x[1]), float(y[0]), float(y[1]))


def show(name, *axes):
    print(name, " | ".join(lims(ax) for ax in axes))
    plt.close("all")


# --- #16313: sequential joins keep stale limits
# #16313, the issue's example: sharey, then sharex
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a)
show("16313 issue sharey then sharex", a, b)
# #16313: the reverse order, sharex then sharey
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharex(a); b.sharey(a)
show("16313 sharex then sharey", a, b)
# #16313: the target with data of its own
f, (a, b) = plt.subplots(2); a.plot([0, 1], [0, 1]); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a)
show("16313 target with data", a, b)
# #16313: the joiner's limits read between the joins
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharey(a); b.get_xlim(); b.sharex(a)
show("16313 read between joins", a, b)
# #16313: three Axes joined in sequence, the last with data
f, (a, b, c) = plt.subplots(3); c.plot([2, 6], [2, 6]); b.sharey(a); c.sharey(a); c.sharex(a); b.sharex(a)
show("16313 three in sequence", a, b, c)
# #16313: three Axes, each joiner with data, chained through the middle one
f, (a, b, c) = plt.subplots(3); b.plot([1, 3], [1, 3]); c.plot([2, 6], [2, 6]); b.sharey(a); c.sharey(b); c.sharex(b)
show("16313 three chained", a, b, c)
# #16313: data added after the joins autoscales the group again
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a); b.plot([3, 4], [3, 4])
show("16313 data after the joins", a, b)
# #16313: set_xlim after the joins
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a); b.set_xlim(1, 5)
show("16313 set_xlim after the joins", a, b)
# #16313: the joiner's autoscaling off on x before the joins
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.autoscale(False, axis="x"); b.sharey(a); b.sharex(a)
show("16313 joiner autoscale(False) x", a, b)
# #16313: the joiner's autoscaling off before its data
f, (a, b) = plt.subplots(2); b.autoscale(False); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a)
show("16313 joiner autoscale(False) before data", a, b)
# #16313: the target's autoscaling off after the joins, then data
f, (a, b) = plt.subplots(2); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a); a.autoscale(False)
b.plot([1, 9], [1, 9])
show("16313 target autoscale(False) after the joins", a, b)
# #16313: the target's autoscaling off before the joins
f, (a, b) = plt.subplots(2); a.autoscale(False); b.plot([2, 6], [2, 6]); b.sharey(a); b.sharex(a)
show("16313 target autoscale(False)", a, b)

# --- #16407: an empty joiner discards the target's explicit limits
# #16407, the issue's example: auto=True, the joiner autoscaling y
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
show("16407 issue auto=True", a, b)
# #16407: explicit limits with auto=False
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=False); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
show("16407 auto=False", a, b)
# #16407: the empty joiner without autoscale()
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([], []); b.sharex(a)
show("16407 no autoscale call", a, b)
# #16407: a joiner with data, auto=True: the group autoscales over it
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([1, 3], [1, 3]); b.autoscale(axis="y"); b.sharex(a)
show("16407 joiner with data auto=True", a, b)
# #16407: a joiner with data, auto=False: the limits stay
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=False); b.plot([1, 3], [1, 3]); b.autoscale(axis="y"); b.sharex(a)
show("16407 joiner with data auto=False", a, b)
# #16407: the same on y
f, (a, b) = plt.subplots(2); a.set_ylim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="x"); b.sharey(a)
show("16407 sharey auto=True", a, b)
# #16407: set_xlim on the joiner after the join
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
b.set_xlim(12, 18)
show("16407 set_xlim after the join", a, b)
# #16407: data added after the join (auto=True: the group autoscales to it)
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
b.plot([1, 3], [1, 3])
show("16407 data after the join", a, b)
# #16407: the joiner's autoscale(False) before its empty data
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.autoscale(False); b.plot([], []); b.sharex(a)
show("16407 joiner autoscale(False)", a, b)
# #16407: autoscale(False) on the joiner after the join, then data
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
b.autoscale(False); b.plot([1, 3], [1, 3])
show("16407 autoscale(False) after the join", a, b)
# #16407: the target's autoscale(False) after its limits
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); a.autoscale(False); b.plot([], []); b.autoscale(axis="y")
b.sharex(a)
show("16407 target autoscale(False)", a, b)
# #16407: both joins, the empty joiner
f, (a, b) = plt.subplots(2); a.set_xlim(10, 20, auto=True); a.set_ylim(-5, 5, auto=True); b.plot([], [])
b.autoscale(axis="y"); b.sharex(a); b.sharey(a)
show("16407 both joins", a, b)
# #16407: three Axes, the empty one joined last
f, (a, b, c) = plt.subplots(3); a.set_xlim(10, 20, auto=True); b.sharex(a); c.plot([], []); c.autoscale(axis="y")
c.sharex(a)
show("16407 three, empty last", a, b, c)
