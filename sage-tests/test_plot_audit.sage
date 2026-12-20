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

# Follow-up review. A read is itself a failure here, so even a broken
# implementation cannot run out of memory or hang the fixture.
def unread():
    raise AssertionError("iterator was consumed")
    yield P

row("R01 grid", lambda: graphics_array(unread(), nrows=1, ncols=1))
row("R01 nested", lambda: graphics_array([unread()]))
row("R01 add", lambda: animate(unread()) + animate(unread()))

def palette(draw, colors):
    g = draw([x, x^2, x^3][:len(colors)], (0,1), color=colors, **K)
    return render(g), [p.options()["rgbcolor"] for p in g]

row("R02 plot", lambda: palette(plot, ("red","blue","green")))
row("R02 polar", lambda: palette(polar_plot, ("red","blue","green")))
row("R02 pair", lambda: palette(plot, ("red","blue")))
row("R02 RGB", lambda: palette(plot, (1,0,0)))
K3 = dict(K, plot_points=3)
row("R03 root", lambda: [list(p.ydata) for p in plot(I*sqrt(x), (-1,1), **K3)])
row("R03 modulus", lambda: [list(p.ydata) for p in plot(abs(exp(I*x)), (-1,1), **K3)])

def bounds3(g, i):
    return [round(float(q[i]), 6) + float(0) for q in g.bounding_box()]

row("R04 reverse", lambda: bounds3(disk((0,0,2), 1, (pi,0)), 1))
row("R04 clockwise", lambda: bounds3(disk((0,0,2), 1, (0,-pi/2), fill=False), 1))
row("R05 generator", lambda: grid(animate((q for q in [P,L])).graphics_array(1)))
# R06 also exercises the native colormap table through rows 01 and 03.
row("R06 colormap", lambda: len(contour_plot(x*y, X, Y, cmap="viridis", plot_points=7)))

row("R06 lookup", lambda: (colormaps.twilight.N, tuple(int(c) for c in colormaps.tab10(int(3), bytes=True))))

def display_state():
    g = line([(1,1),(4,4)], xmin=-1, axes_labels=["A","B"])
    render(g, xmin=0, axes_labels=["C","D"])
    first = (g.xmin(), g.axes_labels())
    render(g)
    return first, (g.xmin(), g.axes_labels())

def compose():
    g = line([(1,1),(4,4)])
    render(g, xmin=-1, axes_labels=["A","B"])
    h = g + line([(1,1),(4,4)])
    render(h)
    return h.xmin(), h.axes_labels()

row("R07 defaults", display_state)
row("R08 sum", compose)
row("R09 columns", lambda: show(L, L, ncols=1))
# Actual show() panel positions are tested in graphics.test.ts.
row("R09 layout", lambda: grid(graphics_array([L]*5, ncols=4)))

def tick_tags():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "ticks.svg")
        L.save(path, ticks=[[0,1,2,3,4],None],
               tick_formatter=lambda v,i: "TAG"+str(i)+"V"+str(int(v))+"END")
        svg = open(path).read()
        return ["TAG%sV%sEND" % (i,i) in svg for i in range(1,5)]

row("R10 indices", tick_tags)

def missing_vertex(**kw):
    try:
        return len(Graph(3).plot(**kw))
    except KeyError as e:
        return type(e).__name__, str(e)

row("R11 partition", lambda: missing_vertex(partition=[[0,1],[2,3]]))
row("R11 colors", lambda: missing_vertex(vertex_colors={"red":[0,3]}))
row("R12 negative", lambda: len(plot([x,x^2], fill={0:[-1]}, **K3)))
row("R12 constant", lambda: [len(p.xdata) for p in plot([x,2], (-1,1), fill={0:[1]}, **K3)])
row("R13 width", lambda: bounds3(arrow((0,0,0),(1,0,0),width=5), 1))
row("R13 short", lambda: bounds3(arrow((0,0,0),(0.1,0,0),width=5), 1))
row("R13 diagonal", lambda: bounds3(arrow((0,0,1),(1,2,3)), 2))
row("R14 retry", lambda: [list(p.xdata) for p in plot(lambda t:1/t, (-1,1), exclude=[-0.5,0.5], **K)])
row("R15 step", lambda: render(L, ticks=2))
row("R15 multiples", lambda: render(line([(0,1),(4,4)]), ticks=2))
row("R16 empty", lambda: render(graphics_array([])))

def png():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "empty.png")
        graphics_array([]).save(path)
        return open(path,"rb").read(4)

row("R16 PNG", png)

row("R17 complex", lambda: data(point(complex(1,2))))
row("R17 CC", lambda: data(point(CC(1,2))))
row("R18 border", lambda: region_plot(x<y, X, Y, borderstyle="dashed", plot_points=7)[1].options().get("linestyles"))
row("R18 width", lambda: region_plot(x<y, X, Y, borderwidth=3, plot_points=7)[1].options().get("linewidths"))
row("R18 filled", lambda: [p.options().get("fill") for p in implicit_plot(x+y==0, X, Y, fill=True, plot_points=7)])

# Exercise indexed styles and fills together, including a constant radius.
def indexed_styles(draw):
    g = draw([x,2], (0,1), color=["red"], legend_label=["first"],
             linestyle="automatic", fill={0:[-1]}, **K3)
    return (len(g[0].xdata), g[1].options()["rgbcolor"], g[2].options()["rgbcolor"].html_color(),
            [(g[i].options()["legend_label"], g[i].options()["linestyle"]) for i in (1,2)])

row("indexed plot", lambda: indexed_styles(plot))
row("indexed polar", lambda: indexed_styles(polar_plot))
row("empty palette", lambda: plot([x,2], (0,1), color=[], **K3))
row("invalid fill index", lambda: plot([x,2], (0,1), fill={0:[-3]}, **K3))
row("list frames", lambda: list(animate([x,x]) + [x^2]))

def filled_border(**opts):
    g = implicit_plot(x-y, (x,1,0), Y, fill=True, plot_points=7, **opts)
    border = g[1].options()
    return (g.xmin(), g.xmax(), border["cmap"], border.get("linewidths"), border.get("linestyles"))

row("default border", filled_border)
row("palette border", lambda: filled_border(cmap=["red","blue"]))
row("explicit border", lambda: filled_border(color="red", cmap="gray", linewidth=3, linestyle="--"))
row("named border", lambda: filled_border(cmap="gray"))
row("invalid border", lambda: filled_border(cmap=["nonsense"]))
row("invalid interior", lambda: filled_border(fillcolor="nonsense"))

def line_widths():
    opts = dict(thickness=2, color="red")
    pts = [(0,0),(1,1)]
    curves = [plot(x, X, **opts), parametric_plot((x,x^2), X, **opts),
              polar_plot(x, X, **opts), plot_step_function(pts, vertical_lines=False, **opts),
              line(pts, **opts), arc((0,0), 1, **opts)]
    return [(g[0].options()["thickness"], g[0].options()["rgbcolor"]) for g in curves]

row("line widths", line_widths)
