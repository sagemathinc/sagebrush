# rewritten from public sources: Sage reference manual, plotting pages, and Sage 10.10's printed answers.
# What plot(), parametric_plot() and polar_plot() do with values that aren't
# real numbers, with errors, with holes and with unknown options.
import sys, os, io, tempfile, contextlib, math
sys.tracebacklimit = 0
import numpy as np
from fractions import Fraction
nan, inf = float("nan"), float("inf")
K = dict(plot_points=5, adaptive_recursion=0, randomize=False)

def quiet(f):
    # (Sage tells of the points it left out, Sagebrush doesn't)
    with contextlib.redirect_stdout(io.StringIO()):
        return f()
def points(g):
    return [[(float(round(float(x), 4)), float(round(float(y), 4))) for x, y in zip(c.xdata, c.ydata)] for c in g]
def show_points(name, f):
    try:
        print(name, "|", points(quiet(f)))
    except Exception as e:
        print(name, "|", type(e).__name__, str(e))

print("== values")
values = [("complex(1, 0)", complex(1, 0)), ("complex(1, 2)", complex(1, 2)), ("CC(1, 0)", CC(1, 0)), ("CC(1, 2)", CC(1, 2)),
          ("CDF(1, 0)", CDF(1, 0)), ("CDF(1, 2)", CDF(1, 2)), ("I", I), ("I^2", I^2), ("sqrt(2)", sqrt(2)), ("x", x), ("None", None),
          ("'1'", "1"), ("'a'", "a"), ("'nan'", "nan"), ("b'1'", b"1"), ("True", True), ("False", False),
          ("array([1.])", np.array([1.])), ("array([[1.]])", np.array([[1.]])), ("array(1.)", np.array(1.)), ("array([1., 2.])", np.array([1., 2.])),
          ("array([])", np.array([])), ("[1.]", [1.]), ("(1.,)", (1.,)), ("(1., 2.)", (1., 2.)), ("(1, 2, 3)", (1, 2, 3)),
          ("vector([1])", vector([1])), ("vector([1, 2])", vector([1, 2])), ("matrix([[1]])", matrix([[1]])),
          ("nan", nan), ("inf", inf), ("-inf", -inf), ("oo", oo), ("-oo", -oo), ("float64(nan)", np.float64("nan")),
          ("bool_(True)", np.bool_(True)), ("int8(1)", np.int8(1)), ("Fraction(1, 3)", Fraction(int(1), int(3))), ("1/3", 1/3),
          ("QQbar(2).sqrt()", QQbar(2).sqrt()), ("QQbar(-1).sqrt()", QQbar(-1).sqrt()), ("AA(2).sqrt()", AA(2).sqrt()),
          ("GF(7)(3)", GF(7)(3)), ("10^400", 10^400), ("-10^400", -10^400), ("{}", {}), ("{1}", {1}), ("...", Ellipsis),
          ("RR(oo)", RR(oo)), ("RR(nan)", RR(nan))]
for name, v in values:
    show_points(name, lambda: plot(lambda t: v, (-1, 1), **K))
    show_points(name + " for t > 0", lambda: plot(lambda t: v if t > 0 else 1.0, (-1, 1), **K))
    show_points(name + " in x(t)", lambda: parametric_plot((lambda t: v if t > 0 else 1.0, lambda t: t), (-1, 1), **K))
    show_points(name + " as a radius", lambda: polar_plot(lambda t: v if t > 0 else 1.0, (-1, 1), **K))
show_points("a pair that moves", lambda: plot(lambda t: (10 + t, t), (-1, 1), **K))

print("== errors")
for E in (ZeroDivisionError, ValueError, TypeError, ArithmeticError, OverflowError, FloatingPointError, RuntimeError, KeyError,
          AttributeError, NameError, NotImplementedError, AssertionError, MemoryError):
    def f(t):
        if t > 0:
            raise E("from f")
        return t
    show_points(E.__name__, lambda: plot(f, (-1, 1), **K))
    show_points(E.__name__ + " in a radius", lambda: polar_plot(f, (-1, 1), **K))

print("== a hole has no marker")
def lines(g):
    # (a marker is the one dashed line; how many samples a piece has is no matter)
    return sum(c.options().get("linestyle") == "--" for c in g)
holes = [("nan", lambda t: nan if t == 0 else 1.0), ("inf", lambda t: inf if t == 0 else 1.0), ("error", lambda t: 1.0 if t else 1/0),
         ("jump", lambda t: nan if t == 0 else (1.0 if t > 0 else -1.0)), ("sin(t)/t", lambda t: math.sin(t)/t),
         ("gap", lambda t: math.sqrt(abs(t) - 0.3) if abs(t) > 0.3 else nan), ("step", lambda t: 1.0 if t > 0.1 else -1.0),
         ("steep", lambda t: 100*t), ("one side", lambda t: 1/t if t > 0 else nan)]
for name, f in holes:
    for n in (5, 101, 200):
        o = dict(randomize=False, plot_points=n, detect_poles="show")
        print(name, n, "|", quiet(lambda: lines(plot(f, (-1, 1), **o))),
              quiet(lambda: lines(parametric_plot((lambda t: 10 + t, lambda t: 1.0 if t > 0.1 else -1.0), (-1, 1), **o))))
for name, f in (("1/t", lambda t: 1/t), ("1/(t - 0.123)", lambda t: 1/(t - 0.123))):
    for n in (101, 200):
        print(name, n, "|", quiet(lambda: lines(plot(f, (-1, 1), randomize=False, plot_points=n, detect_poles="show"))),
              quiet(lambda: lines(plot(f, (-1, 1), randomize=False, plot_points=n, detect_poles=True))))

print("== unknown options")
folder = tempfile.mkdtemp()
def draw(name, f):
    print(name, "|")
    try:
        g = f()
        print("made", g)
        g.save(os.path.join(folder, "a.png"))
        print("saved")
    except Exception as e:
        print(type(e).__name__, str(e))
one = lambda t: t
draw("plot", lambda: plot(one, (0, 1), foo=3, **K))
draw("plot, fill", lambda: plot(one, (0, 1), foo=3, fill=True, **K))
draw("plot of a list", lambda: plot([one, one], (0, 1), foo=3, **K))
draw("plot of an expression", lambda: plot(x, (x, 0, 1), foo="bar", **K))
draw("plot, nothing to draw", lambda: plot(lambda t: 1/0, (0, 1), foo=3, **K) if False else plot(one, (1, 0), foo=3, **K))
draw("parametric_plot", lambda: parametric_plot((one, one), (0, 1), foo=3, **K))
draw("polar_plot", lambda: polar_plot(one, (0, 1), foo=3, **K))
draw("polar_plot of a list", lambda: polar_plot([one, one], (0, 1), foo=3, **K))
for o in ("facecolor", "edgecolor", "dash", "width", "size", "opacity", "lw", "drawstyle"):
    draw("plot " + o, lambda: plot(one, (0, 1), **{o: 1}, **K))
draw("matrix_plot", lambda: matrix_plot([[1]], cmapp="gray"))
draw("matrix_plot, two", lambda: matrix_plot([[1]], cmapp="gray", aaa=3))
draw("matrix_plot + point", lambda: matrix_plot([[1]], cmapp="gray") + point((0, 0)))
draw("matrix_plot, colorbar", lambda: matrix_plot([[1, 2]], cmapp="gray", colorbar=True))
draw("matrix_plot interpolation", lambda: matrix_plot([[1]], interpolation="nearest"))
draw("graphics_array", lambda: graphics_array([point((0, 0))], foo=3))
draw("graphics_array of matrix_plot", lambda: graphics_array([matrix_plot([[1]], cmapp="gray")]))
for name, g in (("plot", plot(one, (0, 1), **K)), ("matrix_plot", matrix_plot([[1]])), ("graphics_array", graphics_array([point((0, 0))])),
                ("multi_graphics", multi_graphics([point((0, 0))]))):
    for o in ("foo", "cmapp"):
        try:
            g.save(os.path.join(folder, "a.png"), **{o: 1})
        except Exception as e:
            print(name, "save", "|", type(e).__name__, str(e))
