# Axes.pie as Matplotlib 3.11 draws it: wedge angles, centers and radius from each wedge's fraction (normalize=False a
# partial pie), clockwise pies, exploded wedges, extreme weights and start angles, the percentage texts, the
# validation errors, and its PieContainer. test/mpl-pie.test.ts compares the output with Matplotlib 3.11.1's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import io
import re


def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))


def wedges(**kw):
    def f():
        r = plt.subplots()[1].pie(kw.pop("x"), **kw)
        return [(round(float(w.theta1), 4), round(float(w.theta2), 4), tuple(round(float(c), 4) for c in w.center), float(w.r))
                for w in r.wedges]
    return f


def drawn_texts(x, **kw):
    def f():
        fig, ax = plt.subplots()
        ax.pie(x, **kw)
        buf = io.StringIO()
        with matplotlib.rc_context({"svg.fonttype": "none"}):
            fig.savefig(buf, format="svg") if not hasattr(fig, "_svg") else buf.write(fig._svg())
        s = buf.getvalue()
        return re.findall(r"<text\b[^>]*>([^<]*)<", s) if hasattr(fig, "_svg") else \
            [t for t in re.findall(r"<text\b[^>]*>\s*([^<]*?)\s*<", s)]
    return f


case("partial pie", wedges(x=[0.25], normalize=False, autopct="%.0f%%"))
case("unnormalized over 1", wedges(x=[0.75, 0.5], normalize=False))
case("clockwise", wedges(x=[1, 3], counterclock=False))
case("exploded", wedges(x=[1, 1], explode=[0.25, 0]))
case("tiny weights", wedges(x=[5e-324, 5e-324]))
case("huge weight", wedges(x=[1e308]))
case("huge start angle", wedges(x=[1], startangle=-1e16))
case("radius and center", wedges(x=[1, 1], radius=2, center=(1, 1)))
case("negative", wedges(x=[-1, 2]))
case("all zero", wedges(x=[0]))
case("2-D", wedges(x=[[1, 2]]))
case("percentages rounded", drawn_texts([23, 17], autopct="%.0f%%"))
case("partial percentage", drawn_texts([0.25], normalize=False, autopct="%.0f%%"))
case("literal autopct", drawn_texts([1], autopct="fixed"))
case("blank autopct", drawn_texts([1], autopct=lambda _: None))
case("labels", drawn_texts([1, 2], labels=["a", "b"]))


def container():
    r = plt.subplots()[1].pie([1, 2], labels=["a", "b"], autopct="%d")
    w, t, a = r
    return [type(r).__name__, len(r.wedges), len(r.texts), [float(v) for v in r.fracs], len(w), len(t), len(a)]


case("PieContainer", container)
