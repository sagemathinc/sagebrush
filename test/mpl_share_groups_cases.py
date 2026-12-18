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
# ---- round 2 (every warning kept, in order)
def case2(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f()
        except Exception as e:
            out = "!! %s %s" % (type(e).__name__, str(e)[:60])
    print("r2", name, out, [str(x.message)[:30] for x in w])
    plt.close("all")
def r2_ticks(peer3d):
    def f():
        fig = plt.figure(); a = fig.add_subplot(121, projection="3d")
        b = fig.add_subplot(122, projection="3d", sharex=a) if peer3d else fig.add_subplot(122, sharex=a)
        a.set_xlim(1, 4); b.set_xlim(7, 8, emit=False); a.set_xticks([7.5]); return r(a.get_xlim()), r(b.get_xlim())
    return f
case2("3-D ticks, 2-D peer", r2_ticks(False))
case2("3-D ticks, 3-D peer", r2_ticks(True))
def r2_rejoin():
    fig = plt.figure(); a = fig.add_subplot(131, projection="3d"); b = fig.add_subplot(132, projection="3d"); c = fig.add_subplot(133, projection="3d")
    b.sharex(a); a.set_xlim(1, 4); b.set_xlim(7, 8, emit=False)
    try:
        b.sharex(c); e = "ok"
    except ValueError as ex:
        e = "ValueError %s" % ex
    c.set_xlim(11, 12); return e, r(a.get_xlim())
case2("3-D follower shared again with another", r2_rejoin)
def r2_mixed(op):
    def f():
        fig = plt.figure(); a = fig.add_subplot(131, projection="3d")
        if op == "set before the peer":
            a.set_xlim(2, 5); c = fig.add_subplot(133, sharex=a); return r(c.get_xlim()), c.get_autoscalex_on()
        b = fig.add_subplot(132, projection="3d", sharex=a); c = fig.add_subplot(133, sharex=a)
        b.set_xlim(1, 4, auto=(op == "auto")); return r(c.get_xlim()), c.get_autoscalex_on()
    return f
for op in ("through another 3-D", "auto", "set before the peer"):
    case2("2-D peer, " + op, r2_mixed(op))
def r2_cla3():
    fig = plt.figure(); a = fig.add_subplot(131, projection="3d"); b = fig.add_subplot(132, projection="3d", sharex=a); c = fig.add_subplot(133, sharex=b)
    a.set_xlim(1, 4); c.set_xlim(7, 8, emit=False, auto=True); b.cla(); return r(c.get_xlim()), r(b.get_xlim())
case2("3-D follower cleared, its 2-D peer", r2_cla3)
def r2_again3():
    fig = plt.figure(); a = fig.add_subplot(121, projection="3d"); b = fig.add_subplot(122, projection="3d", sharex=a)
    a.set_xlim(1, 4); b.set_xlim(7, 8, emit=False); b.sharex(a); return r(b.get_xlim()), b.get_autoscalex_on()
case2("3-D shared again", r2_again3)
def r2_again2():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xlim(1, 2, auto=True); b.set_xlim(7, 8, emit=False); b.sharex(a)
    return r(b.get_xlim()), b.get_autoscalex_on()
case2("2-D shared again, auto", r2_again2)
def r2_logcla(op):
    def f():
        fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xscale("log")
        if op == "5, 0.5": a.set_xlim(5, 0.5)
        if op == "1, 5": a.set_xlim(1, 5)
        if op == "data read": a.plot([2, 8], [0, 1]); b.get_xlim()
        a.cla(); return r(b.get_xlim()), r(a.get_xlim())
    return f
for op in ("5, 0.5", "1, 5", "data read", "nothing"):
    case2("log leader cleared, " + op, r2_logcla(op))
def r2_logcla_two():
    fig, (a, b, c) = plt.subplots(1, 3, sharex=True); a.set_xscale("log"); b.get_xlim(); a.cla(); return r(b.get_xlim()), r(c.get_xlim())
case2("log leader cleared, two log peers", r2_logcla_two)
# ---- round 3 (TESTS): a log leader's cla leaves the peers' views decreasing until the next autoscale, whose reader's
# direction they all take; the 2-D peers of the whole 3-D group keep their views through a follower's cla; a 2-D
# Axes shared again with a 3-D one takes its autoscaling; ticks widen each shared axis's own view
def r3_logcla(case_):
    def f():
        fig, (a, b) = plt.subplots(1, 2, sharex=True); a.set_xscale("log")
        if case_ == "replot":
            a.plot([2, 50], [0, 1]); b.get_xlim(); a.cla(); a.plot([2, 50], [0, 1]); return r(b.get_xlim()), bool(b.xaxis_inverted())
        b.set_xlim(2, 50); a.cla()
        if case_ == "linear, a read":
            b.set_xscale("linear"); b.plot([1, 3], [0, 1]); x = r(a.get_xlim()); return x, r(b.get_xlim())
        if case_ == "linear, b read":
            b.set_xscale("linear"); b.plot([1, 3], [0, 1]); y = r(b.get_xlim()); return y, r(a.get_xlim())
        first = (r(b.get_xlim()), bool(b.xaxis_inverted())); b.plot([1, 3], [0, 1]); return first, r(b.get_xlim())
    return f
for c_ in ("replot", "linear, a read", "linear, b read", "peer plots"):
    case2("log leader cleared, " + c_, r3_logcla(c_))
def r3_cla3(emit):
    def f():
        fig = plt.figure(); a = fig.add_subplot(131, projection="3d"); b = fig.add_subplot(132, projection="3d", sharex=a); c = fig.add_subplot(133, sharex=a)
        a.set_xlim(1, 4)
        if emit:
            c.set_xlim(7, 8, emit=False)
        b.cla(); return r(c.get_xlim())
    return f
case2("3-D follower cleared, the leader's 2-D peer, own view", r3_cla3(True))
case2("3-D follower cleared, the leader's 2-D peer", r3_cla3(False))
def r3_reshare3():
    fig = plt.figure(); a = fig.add_subplot(121, projection="3d"); b = fig.add_subplot(122, sharex=a)
    a.set_xlim(1, 4); b.set_xlim(7, 8, emit=False); b.sharex(a); first = (r(b.get_xlim()), b.get_autoscalex_on())
    b.plot([10, 20], [0, 1]); return first, r(b.get_xlim())
case2("2-D shared again with a 3-D one", r3_reshare3)
for peer3d in (False, True):
    for ticks in ([2], [9.5], [0.5, 9.5]):
        def f(peer3d=peer3d, ticks=ticks):
            fig = plt.figure(); a = fig.add_subplot(121, projection="3d")
            b = fig.add_subplot(122, projection="3d", sharex=a) if peer3d else fig.add_subplot(122, sharex=a)
            a.set_xlim(1, 4); b.set_xlim(7, 8, emit=False); a.set_xticks(ticks); return r(a.get_xlim()), r(b.get_xlim())
        case2("3-D ticks %s, %s peer" % (ticks, "3-D" if peer3d else "2-D"), f)
