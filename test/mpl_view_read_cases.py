# The views after calls that read them and calls that only ask for autoscaling: each call after each plot, then
# autoscale(False) or a drawing; bars and histograms with log=True; animations, whose frames are each drawn.
import io
import warnings

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.animation import ArtistAnimation, FuncAnimation

warnings.simplefilter("ignore")
x, y = [2, 12], [4, 46]


def v(a):
    return ["%.4g" % q for q in (*a.get_xlim(), *a.get_ylim())]


def sv(f):
    f.savefig(io.BytesIO(), format="svg")


CALLS = '''plt.xticks(rotation=45)
plt.yticks(rotation=45)
plt.xticks(fontsize=8)
plt.yticks(color="r")
plt.xticks(minor=True)
plt.xticks([1,20])
plt.xticks([1,20],["a","b"])
plt.xticks([1,20],["a","b"],rotation=30)
plt.xticks([])
plt.yticks([],[])
plt.xticks()
a.set_xticklabels(["a","b"])
a.set_yticklabels(["a","b"])
a.set(xticklabels=["a","b"])
a.set_xticklabels(["a","b"],minor=True)
a.set_xticks([5]);a.set_xticklabels(["a"])
a.set_xticks([5],minor=True);a.set_xticklabels(["a"],minor=True)
a.set_xticks([]);a.set_xticklabels([])
s=a.scatter(x,y,c=y);plt.colorbar(s);plt.tight_layout()
s=a.scatter(x,y,c=y);plt.colorbar(s)
a.set_position([.1,.1,.5,.5]);plt.tight_layout()
f.add_axes([.1,.1,.2,.2]);plt.tight_layout()
f.add_axes([.1,.1,.2,.2]).plot(x,y);f.tight_layout()
f.tight_layout()
f.tight_layout(rect=(0,0,1,.9))
a.hist(y,log=True)
a.bar(x,y,log=True)
a.barh(x,y,log=True)
a.hist([1,1,1,2,9],bins=4,log=True)
a.hist([[1,1,1,2,9],[3,4]],bins=4,log=True)
a.hist([1,1,1,2,9],bins=4,log=True,histtype="step")
a.hist([1,1,1,2,9],bins=4,log=True,histtype="stepfilled")
a.hist([1,1,1,2,9],bins=4,density=True,log=True)
a.hist([1,1,1,2,9],bins=4,log=False)
a.bar(x,y,bottom=2,log=True)
plt.hist(np.exp(np.random.RandomState(0).randn(500)),bins=30,log=True)
a.set_yscale("log");a.hist([1,1,1,2,9],bins=4)'''.split("\n")
PLOTS = ["a.plot(x,y)","pass","a.bar(x,y)"]
for op in CALLS:
    for p in PLOTS:
        for end in ("a.autoscale(False)", "sv(f)"):
            f, a = plt.subplots()
            exec(p)
            exec(op)
            exec(end)
            print(op, "|", p, "|", end, v(a), a.get_xscale(), a.get_yscale())
            plt.close("all")


def animated(name, frame, line=False):
    for end in ("a.autoscale(False)", "pass", "a.plot([1, 30], [2, 900])"):
        f, a = plt.subplots()
        g = dict(f=f, a=a, plt=plt, x=x, y=y, line=a.plot(x, y)[0] if line else None)

        def step(i):
            exec(frame, dict(g, i=i))
            return []
        FuncAnimation(f, step, frames=3).to_jshtml()
        exec(end, g)
        print(name, "|", end, v(a))
        plt.close("all")


animated("clear, bar", "a.clear(); a.bar(x, [q * (i + 1) for q in y])")
animated("plot more", "a.plot(x, [q * (i + 1) for q in y])")
animated("set_data", "line.set_data(x, [q * (i + 1) for q in y])", True)
animated("set_xlim", "a.clear(); a.plot(x, y); a.set_xlim(0, 20 + i)")
animated("cla, scatter", "a.cla(); a.scatter(x, [q * (i + 1) for q in y])")
f, a = plt.subplots()
artists = [list(a.plot(x, [q * (i + 1) for q in y])) for i in range(3)]
ArtistAnimation(f, artists).to_jshtml()
a.autoscale(False)
print("artists", v(a))
f, (a, b) = plt.subplots(1, 2, sharey=True)
a.plot(x, y)
b.autoscale(False)
plt.tight_layout()
print("shared, tight_layout()", v(b), v(a))
for end in ("a.autoscale(False)", "pass"):
    for label in (["a", "b"], "one"):
        f, a = plt.subplots()
        a.barh(x, y, tick_label=label)
        exec(end)
        print("barh, tick_label", end, v(a), [t.get_text() for t in a.get_yticklabels()], [float(t) for t in a.get_yticks()])
for layout in (lambda f: f.tight_layout(), lambda f: plt.xticks()):
    f = plt.figure()
    a = f.add_subplot(projection="3d")
    a.plot([1, 2], [3, 4], [5, 6])
    layout(f)
    print("3-D", v(a))
f = plt.figure()
a = f.add_axes([.1, .1, .5, .5])
a.scatter(x, y)
f.tight_layout()
a.autoscale(False)
print("add_axes, tight_layout()", v(a))
f, a = plt.subplots()
a.plot(x, y)
a.set_position([.1, .1, .5, .5])
f.tight_layout()
a.autoscale(False)
print("set_position, tight_layout()", v(a))
fig = plt.figure()
grid = fig.add_gridspec(2, 2)
a, b = fig.add_subplot(grid[0, :]), fig.add_subplot(grid[1, 0])
a.plot([2, 12], [4, 46])
b.bar([3, 25], [6, 90])
a.set_position([.1, .1, .3, .3])
fig.tight_layout()
a.autoscale(False)
b.autoscale(False)
print("gridspec, set_position, tight_layout()", v(a), v(b))
fig = plt.figure()
a = fig.add_axes([.1, .1, .3, .3])
b = a.twinx()
a.plot([2, 12], [4, 46])
b.plot([2, 12], [5, 50])
fig.tight_layout()
a.autoscale(False)
b.autoscale(False)
print("add_axes, twinx, tight_layout()", v(a), v(b))
from matplotlib.collections import LineCollection
for where in ("vertical", "horizontal"):
    for step in ("pass", "bar.invert_yaxis(); bar.invert_xaxis()", "bar.set_ylim(.2, .8)", "bar.set_xlim(.2, .8)", "f.tight_layout()"):
        f, a = plt.subplots()
        lines = a.add_collection(LineCollection([[(0, 0), (1, 1)], [(1, 0), (2, 1)]], array=[0, 1]))
        bar = f.colorbar(lines, orientation=where).ax
        exec(step)
        out = [v(bar)]
        lines.set_clim(-1, 3)
        out.append(v(bar))
        f.canvas.draw()
        out.append(v(bar))
        lines.set_clim(5, 5)
        out.append(v(bar))
        lines.autoscale()
        bar.autoscale(False)
        print("colorbar", where, "|", step, "|", *out, v(bar))
