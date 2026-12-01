# plot()'s samples as Sage 10.10's (audit B107's P1s): the grid xmin + i*delta, adaptive refinement against
# adaptive_tolerance*delta, the xmin=/xmax= range, a reversed range, the log scales' spacing, the points where the
# function fails or is not finite, exclude=, detect_poles, parametric and polar sampling and fill; then list_plot's
# data, line() in the plane and in space, a line's NaN and infinity, and the getters of a graphics' options.
#
# Every sampled row has randomize=False: Sage's randomize moves each interior sample by (random() - 1/2)*delta with
# its own random() stream, which Sagebrush's differs from (the deviations file); only that structure is compared.
import builtins
import numpy as np
try:
    set_verbose(-1)  # (Sage's warnings about failed points print to stdout)
except NameError:
    pass

def show(label, f):
    try:
        v = f()
        print(label, "|", v)
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)

def r6(v):
    return [builtins.round(float(t), 6) for t in v]

def pieces(G):
    return [(p.__class__.__name__, r6(p.xdata), r6(p.ydata)) for p in G]

def xs(G):
    return [r6(p.xdata) for p in G]

K = dict(plot_points=3, adaptive_recursion=0, randomize=False)
N = dict(plot_points=9, adaptive_recursion=0, randomize=False)
ident = lambda z: z

def failing(kind, at):
    def g(z):
        if z in at:
            if kind == "raise":
                raise ZeroDivisionError("no")
            return float(kind)
        return z
    return g

# the grid and the range
show("xmax=2", lambda: xs(plot(ident, xmax=2, **K)))
show("xmin=.5", lambda: xs(plot(ident, xmin=0.5, **K)))
show("reversed", lambda: len(plot(ident, (1, 0), **K)))
show("int(z>0.6) n6", lambda: plot(lambda z: int(z > 0.6), (0, 1), plot_points=6, adaptive_recursion=0, randomize=False)[0].ydata[3])
show("grid n6", lambda: list(plot(ident, (0, 1), plot_points=6, adaptive_recursion=0, randomize=False)[0].xdata))
show("equal ends", lambda: plot(ident, (0, 0), **K))
# adaptive refinement: tolerance*delta
show("z^2 tol .1", lambda: xs(plot(lambda z: z*z, (0, 2), plot_points=3, adaptive_recursion=1, adaptive_tolerance=.1, randomize=False)))
show("z^2 on (0,.2) rec1", lambda: xs(plot(lambda z: z*z, (0, 0.2), plot_points=3, adaptive_recursion=1, randomize=False)))
show("z^2 rec2", lambda: xs(plot(lambda z: z*z, (0, 2), plot_points=3, adaptive_recursion=2, randomize=False)))
show("z^3 rec3", lambda: len(plot(lambda z: z^3, (-2, 2), plot_points=5, adaptive_recursion=3, randomize=False)[0].xdata))
show("sin default", lambda: len(plot(sin(x), (0, 10), randomize=False)[0].xdata))
# log scales
for sc in ["semilogx", "loglog", "semilogy", ("semilogx", 2)]:
    show("scale %s (1,100) n3" % (sc,), lambda: list(plot(ident, (1, 100), scale=sc, **K)[0].xdata))
show("semilogx (1,1000) n4", lambda: list(plot(ident, (1, 1000), plot_points=4, adaptive_recursion=0, randomize=False, scale='semilogx')[0].xdata))
show("semilogx exclude", lambda: xs(plot(ident, (1, 100), plot_points=5, adaptive_recursion=0, randomize=False, exclude=[10], scale='semilogx')))
# failed and non-finite points
for kind in ["raise", "inf", "nan"]:
    for at in [(4,), (3, 4), (0,), (8,), (1,), (2, 6), (1, 3), (0, 2), (4, 5, 6), (6, 7, 8)]:
        show("%s at %s" % (kind, at), lambda: xs(plot(failing(kind, [float(a) for a in at]), (0, 8), **N)))
for lim in [0.975, 0.985, 1.5]:
    def g(z, lim=lim):
        if z < lim:
            raise ValueError("no")
        return z
    show("raises below %s" % lim, lambda: xs(plot(g, (0, 8), **N)))
show("raise at 0, span 80", lambda: xs(plot(failing("raise", [0.0]), (0, 80), **N)))
show("1/z n3", lambda: pieces(plot(lambda z: 1/z, (-1, 1), **K)))
show("1/z n5", lambda: pieces(plot(lambda z: 1/z, (-1, 1), plot_points=5, adaptive_recursion=0, randomize=False)))
show("nan from .75", lambda: xs(plot(lambda z: float('nan') if z > .5 else z, (0, 1), plot_points=5, adaptive_recursion=0, randomize=False)))
show("inf at 4 rec2", lambda: xs(plot(lambda z: float('inf') if z == 4 else z^2, (0, 8), plot_points=9, adaptive_recursion=2, randomize=False)))
show("inf midpoint", lambda: xs(plot(lambda z: float('inf') if 4 < z < 4.6 else z^2, (0, 8), plot_points=9, adaptive_recursion=1, randomize=False)))
# exclude
for ex in [[.5], [.3], [.3, .6]]:
    show("exclude %s n5" % ex, lambda: xs(plot(ident, (0, 1), plot_points=5, adaptive_recursion=0, randomize=False, exclude=ex)))
show("exclude [.5] n3", lambda: xs(plot(ident, (0, 1), exclude=[.5], **K)))
for ex in [[4], [3.5], [0, 4], [-1, 4], [4, 4.5], [8], [4, 2], [9, 4], [3.5, 3.6], [8.004]]:
    show("exclude %s n9" % ex, lambda: xs(plot(ident, (0, 8), exclude=ex, **N)))
show("exclude [4] rec1", lambda: xs(plot(lambda z: z^2, (0, 8), exclude=[4], plot_points=9, adaptive_recursion=1, randomize=False)))
show("exclude [4.5] rec1", lambda: xs(plot(lambda z: z^2, (0, 8), exclude=[4.5], plot_points=9, adaptive_recursion=1, randomize=False)))
show("inf at 2, exclude [6]", lambda: xs(plot(failing("inf", [2.0]), (0, 8), exclude=[6], **N)))
show("exclude legend", lambda: [p.options().get('legend_label') for p in plot(ident, (0, 8), exclude=[4], legend_label='a', **N)])
# detect_poles
show("poles z n2", lambda: pieces(plot(ident, (-1, 1), plot_points=2, adaptive_recursion=0, randomize=False, detect_poles=True)))
for s in [9999, 10001]:
    show("poles slope %s" % s, lambda: xs(plot(lambda z: s*(z - 1.5), (0, 3), plot_points=4, adaptive_recursion=0, randomize=False, detect_poles=True)))
show("poles show", lambda: [(p.__class__.__name__, r6(p.xdata), r6(p.ydata), p.options().get('linestyle') == '--') for p in plot(lambda z: 20000*(z - 1.5), (0, 3), plot_points=4, adaptive_recursion=0, randomize=False, detect_poles='show')])
show("poles tan n200", lambda: [len(p.xdata) for p in plot(tan(x), (0, 3), plot_points=200, adaptive_recursion=0, randomize=False, detect_poles=True)])
show("poles 1/x n4", lambda: xs(plot(1/x, (-1, 1), plot_points=4, adaptive_recursion=0, randomize=False, detect_poles=True)))
# fill
show("fill True", lambda: pieces(plot(ident, (0, 2), fill=True, **K)))
show("fill max", lambda: pieces(plot(ident, (0, 2), fill='max', **K))[0])
show("fill function", lambda: pieces(plot(ident, (0, 2), fill=lambda z: 1, **K))[0])
show("fill exclude", lambda: pieces(plot(ident, (0, 8), exclude=[4], fill=True, **N))[0][1])

# parametric and polar
var('t')
show("parametric (t,t^2) rec1", lambda: pieces(parametric_plot((t, t*t), (t, -1, 1), plot_points=2, adaptive_recursion=1, adaptive_tolerance=.1, randomize=False)))
show("parametric (t^2,t) rec1", lambda: pieces(parametric_plot((t*t, t), (t, -1, 1), plot_points=2, adaptive_recursion=1, adaptive_tolerance=.1, randomize=False)))
show("parametric samples", lambda: len(parametric_plot((t, t), (t, 0, 1), randomize=False, adaptive_recursion=0)[0].xdata))
show("parametric exclude", lambda: pieces(parametric_plot((t, t*t), (t, 0, 1), exclude=[.5], **K)))
show("parametric fill", lambda: pieces(parametric_plot((t, t*t), (t, 0, 1), fill=True, **K)))
show("parametric y raises", lambda: pieces(parametric_plot((ident, lambda z: 1/z), (-1, 1), **K)))
show("parametric x raises", lambda: pieces(parametric_plot((lambda z: 1/z, ident), (-1, 1), **K)))
show("parametric x inf", lambda: pieces(parametric_plot((failing("inf", [0.0]), ident), (-1, 1), plot_points=5, adaptive_recursion=0, randomize=False)))
show("parametric y inf", lambda: pieces(parametric_plot((ident, failing("inf", [0.0])), (-1, 1), plot_points=5, adaptive_recursion=0, randomize=False)))
show("parametric poles", lambda: xs(parametric_plot((t, 1/t), (t, -1, 1), plot_points=4, adaptive_recursion=0, randomize=False, detect_poles=True)))
show("parametric 3 functions", lambda: type(parametric_plot((t, t^2, t^3), (t, 0, 1))).__name__ in ('Line', 'Graphics3d'))
show("polar n3", lambda: pieces(polar_plot(1, (0, pi), plot_points=3, adaptive_recursion=0, randomize=False)))
show("polar samples", lambda: len(polar_plot(1, (0, pi), randomize=False, adaptive_recursion=0)[0].xdata))

# randomize: each interior sample within delta/2 of its grid point, the ends fixed
def moved(n):
    P = plot(ident, (0, 1), plot_points=n, adaptive_recursion=0)
    v = list(P[0].xdata)
    d = 1/(n - 1)
    return (len(v), v[0], v[-1], all(abs(v[i] - i*d) <= d/2 for i in range(n)), v == sorted(v))
show("randomize structure", lambda: moved(11))

# list_plot
for lab, data in [("complex", [1+2j, 3+4j]), ("complex first", [1+2j, 3]), ("real first", [1, 2+1j]), ("point, number", [(1, 2), 3]),
                  ("point, complex", [(1, 2), 1+2j]), ("number, point", [3, (1, 2)]), ("numpy rows", np.array([[1, 2]])),
                  ("numpy 1d", np.array([5, 6])), ("numpy 2x2", np.array([[1, 2], [3, 4]])), ("dict", {1: 2, 0: 5}),
                  ("symbolic I", [1+2*I, 3]), ("CDF", [CDF(1, 2), CDF(3, 4)])]:
    show("list_plot " + lab, lambda: [(r6(p.xdata), r6(p.ydata)) for p in list_plot(data)])
    show("list_plot joined " + lab, lambda: pieces(list_plot(data, plotjoined=True)))

# lines
show("line in space", lambda: type(line([(1, 2, 3), (4, 5, 6)])).__name__ in ('Line', 'Graphics3d'))
show("point in space", lambda: type(point([(1, 2, 3), (4, 5, 6)])).__name__ in ('Graphics3dGroup', 'Graphics3d'))
show("polygon in space", lambda: type(polygon([(1, 2, 3), (4, 5, 6), (0, 0, 1)])).__name__ in ('IndexFaceSet', 'Graphics3d'))
show("line2d bad", lambda: pieces(line2d([(0, 'bad')])))
show("line2d None", lambda: pieces(line2d([(0, None)])))
show("line nan extent", lambda: sorted(line([(0, 1), (2, float('nan'))]).get_minmax_data().items()))
show("line inf", lambda: [list(p.ydata) for p in line([(0, 1), (2, float('inf'))])])
show("line inf extent", lambda: sorted(line([(0, 1), (2, float('inf'))]).get_minmax_data().items()))

# the getters read what the setters set; a constructor's options are show()'s
G = line([(0, 0), (1, 1)], xmin=-3, axes=False, axes_labels=('x', 'y'))
show("given options", lambda: (G.get_axes_range()['xmin'], G.axes(), G.axes_labels(), G.xmin()))
G.axes(False); G.axes_labels(['a', 'b'])
show("set options", lambda: (G.axes(), G.axes_labels()))
show("sum aspect 2+3", lambda: (line([(0, 0), (1, 1)], aspect_ratio=2) + line([(0, 0), (1, 2)], aspect_ratio=3)).aspect_ratio())
show("sum aspect 3+2", lambda: (line([(0, 0), (1, 1)], aspect_ratio=3) + line([(0, 0), (1, 2)], aspect_ratio=2)).aspect_ratio())
show("sum aspect 2+none", lambda: (line([(0, 0), (1, 1)], aspect_ratio=2) + line([(0, 0), (1, 2)])).aspect_ratio())
show("sum aspect none+2", lambda: (line([(0, 0), (1, 1)]) + line([(0, 0), (1, 2)], aspect_ratio=2)).aspect_ratio())
show("one aspect", lambda: line([(0, 0), (1, 1)], aspect_ratio=2).aspect_ratio())
show("sum range", lambda: sorted((line([(0, 0), (1, 1)], xmin=-3) + line([(0, 0), (1, 2)], xmin=-5)).get_axes_range().items()))
show("graph plot axes", lambda: (graphs.CycleGraph(3).plot().axes(), graphs.CycleGraph(3).plot().aspect_ratio()))

# (the Codex review's rows) points from an iterator; empty data; parametric and polar ranges, polar fill and log
# angle, a parametric plot's linear t on a log scale; a space curve's samples; extents with infinities and NaNs;
# arrays and complex numbers as line points; real-valued complex data; what a sum carries; an equation or a scalar
# as exclude; an end point's retry value kept; complex function values and constants
show("point zip", lambda: [r6(p.xdata) for p in point(zip([1, 3], [2, 4]))])
show("empty data", lambda: (len(list_plot([])), len(list_plot([], plotjoined=True)), len(point([]))))
show("parametric equal ends", lambda: parametric_plot((ident, ident), (0, 0), **K))
show("parametric reversed", lambda: len(parametric_plot((ident, ident), (1, 0), **K)))
show("polar equal ends", lambda: polar_plot(1, (0, 0), **K))
show("polar reversed", lambda: len(polar_plot(1, (1, 0), **K)))
show("polar fill", lambda: [p.__class__.__name__ for p in polar_plot(1, (0, pi), fill=True, **K)])
show("polar semilogx", lambda: r6(polar_plot(1, (1, 10), scale='semilogx', **K)[0].xdata))
show("parametric semilogx", lambda: r6(parametric_plot((ident, ident), (1, 100), scale='semilogx', **K)[0].xdata))
seen = []
def rec(t):
    seen.append(builtins.round(float(t), 6)); return t
parametric_plot((rec, ident, ident), (0, 1), **K)
show("space curve samples n3", lambda: seen[:])
del seen[:]
parametric_plot((rec, ident, ident), (0, 1))
show("space curve samples default", lambda: (len(seen), seen[:3]))
show("extent infinities", lambda: sorted(line([(0, float('inf')), (2, float('-inf'))]).get_minmax_data().items()))
show("extent nan first y", lambda: sorted(line([(0, float('nan')), (2, 1)]).get_minmax_data().items()))
show("extent nan x", lambda: sorted(line([(0, 1), (float('nan'), 2)]).get_minmax_data().items()))
show("line array in space", lambda: type(line(np.array([[0, 0, 0], [1, 1, 1]]))).__name__ in ('Line', 'Graphics3d'))
show("line2d triple", lambda: line2d([(0, 1, 2)]))
show("line2d complex", lambda: pieces(line2d([1+2j, 3+4j])))
show("list_plot real complex", lambda: [(r6(p.xdata), r6(p.ydata)) for p in list_plot([5+0j, 6+0j])])
a = line([(0, 0), (1, 1)]); a.axes(False); a.axes_labels(['x', 'y']); b = line([(0, 0), (1, 2)])
show("sum getters", lambda: ((a + b).axes(), (a + b).axes_labels(), (b + a).axes(), (b + a).axes_labels()))
show("exclude equation", lambda: xs(plot(ident, (0, 1), exclude=x == 1/2, **K)))
show("exclude scalar", lambda: plot(ident, (0, 1), exclude=1/2, **K))
def retry(t):
    if t == 0:
        raise ValueError("no")
    if t < 0.1:
        return float('inf')
    return t
show("end retry kept", lambda: pieces(plot(retry, (0, 1), **K)))
show("complex values", lambda: (len(plot(lambda t: complex(t, 0), (0, 1), **K)), len(plot(lambda t: complex(t, 1e-20), (0, 1), **K))))
show("complex constant", lambda: (pieces(plot(complex(2, 0), (0, 1), **K)), len(plot(complex(2, 1), (0, 1), **K))))

# (the Codex review's second round) a polar fill's origin; an equation's roots as exclusions; exclusions on a log
# scale; fill=0 and a fill function's baseline; space-curve ranges; NumPy coordinate rows; infinities in points and
# polygons; extents combined in order; axes_labels' arguments; aspect ratios; NumPy complex values
for n in [2, 3]:
    show("polar fill n%d" % n, lambda: pieces(polar_plot(1, (0, pi/2), fill=True, plot_points=n, adaptive_recursion=0, randomize=False)))
show("exclude 2x == 1", lambda: xs(plot(ident, (0, 1), exclude=2*x == 1, **K)))
show("exclude x^2 == 1", lambda: xs(plot(ident, (-2, 2), exclude=x^2 == 1, plot_points=5, adaptive_recursion=0, randomize=False)))
show("semilogx exclude [2]", lambda: xs(plot(ident, (1, 100), plot_points=5, adaptive_recursion=0, randomize=False, exclude=[2], scale='semilogx')))
show("fill 0", lambda: [p.__class__.__name__ for p in plot(ident, (0, 1), fill=0, **K)])
show("fill function exclude", lambda: pieces(plot(ident, (0, 1), fill=lambda t: -t, exclude=[.5], **K))[0])
show("space curve equal ends", lambda: parametric_plot((x, x, x), (x, 0, 0)))
show("space curve reversed", lambda: parametric_plot((x, x, x), (x, 1, 0)))
show("numpy rows", lambda: (xs(line([np.array([1, 2]), np.array([3, 4])])), [r6(p.xdata) for p in list_plot([np.array([1, 2]), np.array([3, 4])])]))
show("polygon numpy triples", lambda: type(polygon(np.array([[0, 0, 0], [1, 1, 1], [0, 0, 1]]))).__name__ in ('IndexFaceSet', 'Graphics3d'))
show("infinite point and polygon", lambda: (list(point([(0, 1), (2, float('inf'))])[0].ydata), list(polygon([(0, 1), (2, float('inf')), (3, 4)])[0].ydata)))
show("extent point then nan line", lambda: sorted((point([(5, 4)]) + line([(0, float('nan')), (2, 1)])).get_minmax_data().items()))
show("extent nan line then point", lambda: sorted((line([(0, float('nan')), (2, 1)]) + point([(5, 4)])).get_minmax_data().items()))
gl = Graphics()
show("axes_labels string", lambda: gl.axes_labels('xy'))
show("axes_labels one", lambda: gl.axes_labels(['x']))
show("aspect 0 in a sum", lambda: ((line([], aspect_ratio=0) + line([])).aspect_ratio(), line([(0, 0)], aspect_ratio=0).aspect_ratio()))
show("parametric log aspect", lambda: tuple(parametric_plot((ident, ident), (1, 10), scale=sc).aspect_ratio() for sc in ('semilogx', 'semilogy', 'loglog')))
show("numpy complex values", lambda: xs(plot(lambda t: np.complex128(t), (0, 1), plot_points=3, adaptive_recursion=2, randomize=False)))
show("huge coordinates", lambda: (list(point([(10^400, 1), (2, 3)])[0].xdata), list(polygon([(-10^400, 0), (1, 1), (0, 1)])[0].xdata), list(line([(10^400, 1), (2, 3)])[0].xdata), list(line2d([(-10^400, 1), (2, 3)])[0].xdata)))
