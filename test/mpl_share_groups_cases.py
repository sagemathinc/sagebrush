# Shared axes as Matplotlib 3.11.1 shares them: 3-D sharers and a 2-D peer, joins, twins, sharex again, hlines corners, a log peer cleared (expected output: test/mpl-share-groups.test.ts).
import matplotlib, warnings
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
def r(v):
    return tuple(round(float(x), 6) for x in v)
def case(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f()
        except Exception as e:
            out = "!! %s %s" % (type(e).__name__, str(e)[:60])
    print(name, out, sorted(set(str(x.message)[:50] for x in w)))
    plt.close("all")
def c1():
    fig = plt.figure(); a = fig.add_subplot(121, projection="3d"); b = fig.add_subplot(122, projection="3d", sharex=a)
    a.set_xlim(1, 4); b.cla(); return r(a.get_xlim()), r(b.get_xlim())
def c2():
    fig = plt.figure(); a = fig.add_subplot(121, projection="3d"); b = fig.add_subplot(122, sharex=a)
    a.set_xlim(1, 4); return r(b.get_xlim())
def c3():
    fig = plt.figure(); a = fig.add_subplot(131, projection="3d"); b = fig.add_subplot(132, projection="3d"); c = fig.add_subplot(133, projection="3d")
    b.sharex(a); a.sharex(c); a.set_xlim(1, 4); return r(b.get_xlim())
def c4():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xlim(1, 2); b.set_xlim(7, 8, emit=False); c = b.twinx()
    return r(a.get_xlim()), r(b.get_xlim()), r(c.get_xlim())
def c5():
    fig, (a, b) = plt.subplots(1, 2); a.set_xlim(1, 2); b.set_xlim(7, 8, emit=False); b.sharex(a); return r(b.get_xlim())
def c5b():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xlim(1, 2); b.set_xlim(7, 8, emit=False); b.sharex(a); return r(b.get_xlim())
def c6():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); b.hlines([0, 1], float("nan"), 8); return r(a.get_xlim()), r(b.get_xlim())
def c7():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xscale("log"); b.hlines([0, 1], [3, -4], [0, 8]); return r(a.get_xlim()), r(b.get_xlim())
def c8():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xscale("log"); a.cla(); return r(b.get_xlim()), b.get_xscale()
for n, f in (("1", c1), ("2", c2), ("3", c3), ("4", c4), ("5", c5), ("5b", c5b), ("6", c6), ("7", c7), ("8", c8)):
    case(n, f)
