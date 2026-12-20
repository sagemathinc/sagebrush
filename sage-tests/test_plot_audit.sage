# Sage 10.10. Numbers refer to the plotting audit. Render to SVG so the
# same validation runs with a text-only display. The show() calls and
# SVG geometry are checked separately in graphics.test.ts.
import sys
sys.tracebacklimit = int(0)
import os, tempfile
try:
    set_verbose(-1)
except NameError:
    pass

x, y = var("x y")
X, Y = (x, 0, 1), (y, 0, 1)
P = point((0, 0))
L = line([(1, 1), (4, 4)])
K = dict(plot_points=5, adaptive_recursion=0, randomize=False)

def row(name, fn):
    try:
        print(name, fn())
    except Exception as e:
        print(name, type(e).__name__)

def render(g, **opts):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "plot.svg")
        g.save(path, **opts)
        return "<svg" in open(path).read()

def data(g):
    return [(list(p.xdata), list(p.ydata)) for p in g]

row("01 contour", lambda: len(contour_plot(x*y, X, Y)))
row("02 scale", lambda: render(L, scale=("semilogx", 2)))
row("03 flip", lambda: render(L, flip_x=True))
row("03 matrix", lambda: matrix_plot([[1,2],[3,4]], flip_y=False)[0].options()["flip_y"])
row("04 title", lambda: render(graphics_array([L]), title="ABC"))
row("05 ticks", lambda: render(L, tick_formatter=lambda z,pos:"ABC"))
row("06 panels", lambda: render(graphics_array([L,L])))
row("07 xmin", lambda: (render(L, xmin=0), L.xmin()))
row("08 labels", lambda: (render(L, axes_labels=["X","Y"]), L.axes_labels()))
row("09 exclude", lambda: len(plot(sqrt(x), exclude=[1/2])))
row("10 endpoint", lambda: len(plot(1/x, (0,1), exclude=[0])))
row("10 data", lambda: data(plot(1/x, (0,1), exclude=[0], **K)))
row("10 callable", lambda: data(plot(lambda t: 1/t, (0,1), exclude=[0], **K)))
row("11 pole", lambda: len(plot(1/x, plot_points=7, randomize=False)))
row("11 grid", lambda: plot(x, plot_points=7, randomize=False)[0].xdata[3] < 0)
row("11 detect", lambda: [len(p.xdata) for p in plot(1/x, plot_points=7, randomize=False, detect_poles=True)])
row("12 equation", lambda: data(plot(x==1, **K)))
row("13 imaginary", lambda: data(plot(I*x, (0,1))))
row("13 tolerance", lambda: data(plot(2+I*x, (0,1), imaginary_tolerance=0.5, **K)))
row("14 border", lambda: len(region_plot(x<y, X, Y, borderstyle="dashed")))
row("15 fill", lambda: len(implicit_plot(x+y==3, X, Y, fill=True)))

def grid(a):
    return a.nrows(), a.ncols(), len(a), [len(g) for g in a]

def appended():
    v = [P]
    a = animate(v)
    v.append(L)
    return len(a), a[1] is L

row("16 animation grid", lambda: grid(animate([P]).graphics_array()))
row("17 rows", lambda: grid(graphics_array([P,P], nrows=2)))
row("17 pad", lambda: grid(graphics_array([P,P,P], nrows=2)))
row("17 crop", lambda: grid(graphics_array([[P,P],[P,P]], nrows=1, ncols=2)))
row("18 append", appended)
row("19 circle", lambda: circle((0,0,1), 1))
row("19 arrow", lambda: arrow((0,0,1), (1,2,3)))
row("19 disk", lambda: disk((0,0,1), 1, (0,pi)))
row("20 point", lambda: data(point([1,I,2])))
row("21 vector", lambda: [len(list_plot(v)) for v in (vector([0]), vector([0,0]), vector([1,0]), [0])])
row("22 partition", lambda: len(Graph([(0,1),(1,2)]).plot(partition=[[0,2],[1]])))
row("23 wireframe", lambda: list(Polyhedron(vertices=[[0,0],[1,0],[0,1]]).plot(wireframe=False)))

L = line([(1,1),(4,4)])
row("24 step", lambda: render(L, ticks=1))
row("24 zero", lambda: render(L, ticks=0))
row("24 pair", lambda: render(L, ticks=[1]))
row("25 aspect", lambda: render(L, aspect_ratio="equal"))
row("25 size", lambda: render(L, figsize=5/2))
row("26 labels", lambda: render(L, axes_labels=["X"]))
row("26 size", lambda: render(L, figsize=0))
row("26 scale", lambda: render(L, scale="log"))
row("27 expressions", lambda: len(animate([x,x^2])))
row("28 concatenate", lambda: len(animate([P])*[P]))
row("28 add graphics", lambda: animate([P])+P)
row("28 add frames", lambda: list(animate([x])+animate([x])))
row("29 iterator", lambda: len(animate(iter([P]))))

def iterator():
    it = iter([P])
    a = animate(it)
    try:
        len(a)
    except TypeError:
        return repr(a), next(it) is P

row("29 unconsumed", iterator)
row("30 size", lambda: grid(graphics_array([P])))
row("30 empty", lambda: grid(graphics_array([])))

def filled():
    g = plot([x,x^2], fill={0:[1]}, **K)
    p = g[0]
    return len(g), p.ydata[0], p.ydata[-1], all(v >= 0 for v in p.ydata[:5])

row("31 fill", filled)
row("31 height", lambda: plot([x,x^2], fill={0:1}, **K)[0].ydata[0])
row("31 colors", lambda: (len(plot([x,x^2], color=["red"])), plot([x,x^2], color=["red"])[0].options()["rgbcolor"]))
row("32 polar", lambda: len(polar_plot([x,2*x], (0,1))))
row("33 domain", lambda: data(parametric_plot((x,sqrt(x)), (-1,1), **K)))
row("34 point", lambda: data(point(I)))
row("34 polygon", lambda: data(polygon([0,1,I])))
def equality():
    g = region_plot(x==y, X, Y)
    return list(g), g._extra_kwds["frame"], g._extra_kwds["axes"]

row("35 equality", equality)
row("35 variables", lambda: len(plot(x*y)))
row("36 arrow", lambda: len(arrow()))
row("36 half", lambda: arrow((0,0)))
row("36 ellipse", lambda: len(ellipse((0,0), 2, 1)))
