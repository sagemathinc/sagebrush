# Generated from ../test_plot_audit.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_0p5 = RealNumber('0.5'); _sage_const_6 = Integer(6); _sage_const_0p1 = RealNumber('0.1')# Sage 10.10. Numbers refer to the plotting audit. Render to SVG so the
# same validation runs with a text-only display. The show() calls and
# SVG geometry are checked separately in graphics.test.ts.
import sys
sys.tracebacklimit = int(_sage_const_0 )
import os, tempfile
try:
    set_verbose(-_sage_const_1 )
except NameError:
    pass

x, y = var("x y")
X, Y = (x, _sage_const_0 , _sage_const_1 ), (y, _sage_const_0 , _sage_const_1 )
P = point((_sage_const_0 , _sage_const_0 ))
L = line([(_sage_const_1 , _sage_const_1 ), (_sage_const_4 , _sage_const_4 )])
K = dict(plot_points=_sage_const_5 , adaptive_recursion=_sage_const_0 , randomize=False)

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
row("02 scale", lambda: render(L, scale=("semilogx", _sage_const_2 )))
row("03 flip", lambda: render(L, flip_x=True))
row("03 matrix", lambda: matrix_plot([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]], flip_y=False)[_sage_const_0 ].options()["flip_y"])
row("04 title", lambda: render(graphics_array([L]), title="ABC"))
row("05 ticks", lambda: render(L, tick_formatter=lambda z,pos:"ABC"))
row("06 panels", lambda: render(graphics_array([L,L])))
row("07 xmin", lambda: (render(L, xmin=_sage_const_0 ), L.xmin()))
row("08 labels", lambda: (render(L, axes_labels=["X","Y"]), L.axes_labels()))
row("09 exclude", lambda: len(plot(sqrt(x), exclude=[_sage_const_1 /_sage_const_2 ])))
row("10 endpoint", lambda: len(plot(_sage_const_1 /x, (_sage_const_0 ,_sage_const_1 ), exclude=[_sage_const_0 ])))
row("10 data", lambda: data(plot(_sage_const_1 /x, (_sage_const_0 ,_sage_const_1 ), exclude=[_sage_const_0 ], **K)))
row("10 callable", lambda: data(plot(lambda t: _sage_const_1 /t, (_sage_const_0 ,_sage_const_1 ), exclude=[_sage_const_0 ], **K)))
row("11 pole", lambda: len(plot(_sage_const_1 /x, plot_points=_sage_const_7 , randomize=False)))
row("11 grid", lambda: plot(x, plot_points=_sage_const_7 , randomize=False)[_sage_const_0 ].xdata[_sage_const_3 ] < _sage_const_0 )
row("11 detect", lambda: [len(p.xdata) for p in plot(_sage_const_1 /x, plot_points=_sage_const_7 , randomize=False, detect_poles=True)])
row("12 equation", lambda: data(plot(x==_sage_const_1 , **K)))
row("13 imaginary", lambda: data(plot(I*x, (_sage_const_0 ,_sage_const_1 ))))
row("13 tolerance", lambda: data(plot(_sage_const_2 +I*x, (_sage_const_0 ,_sage_const_1 ), imaginary_tolerance=_sage_const_0p5 , **K)))
row("14 border", lambda: len(region_plot(x<y, X, Y, borderstyle="dashed")))
row("15 fill", lambda: len(implicit_plot(x+y==_sage_const_3 , X, Y, fill=True)))

def grid(a):
    return a.nrows(), a.ncols(), len(a), [len(g) for g in a]

def appended():
    v = [P]
    a = animate(v)
    v.append(L)
    return len(a), a[_sage_const_1 ] is L

row("16 animation grid", lambda: grid(animate([P]).graphics_array()))
row("17 rows", lambda: grid(graphics_array([P,P], nrows=_sage_const_2 )))
row("17 pad", lambda: grid(graphics_array([P,P,P], nrows=_sage_const_2 )))
row("17 crop", lambda: grid(graphics_array([[P,P],[P,P]], nrows=_sage_const_1 , ncols=_sage_const_2 )))
row("18 append", appended)
row("19 circle", lambda: circle((_sage_const_0 ,_sage_const_0 ,_sage_const_1 ), _sage_const_1 ))
row("19 arrow", lambda: arrow((_sage_const_0 ,_sage_const_0 ,_sage_const_1 ), (_sage_const_1 ,_sage_const_2 ,_sage_const_3 )))
row("19 disk", lambda: disk((_sage_const_0 ,_sage_const_0 ,_sage_const_1 ), _sage_const_1 , (_sage_const_0 ,pi)))
row("20 point", lambda: data(point([_sage_const_1 ,I,_sage_const_2 ])))
row("21 vector", lambda: [len(list_plot(v)) for v in (vector([_sage_const_0 ]), vector([_sage_const_0 ,_sage_const_0 ]), vector([_sage_const_1 ,_sage_const_0 ]), [_sage_const_0 ])])
row("22 partition", lambda: len(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).plot(partition=[[_sage_const_0 ,_sage_const_2 ],[_sage_const_1 ]])))
row("23 wireframe", lambda: list(Polyhedron(vertices=[[_sage_const_0 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]]).plot(wireframe=False)))

L = line([(_sage_const_1 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_4 )])
row("24 step", lambda: render(L, ticks=_sage_const_1 ))
row("24 zero", lambda: render(L, ticks=_sage_const_0 ))
row("24 pair", lambda: render(L, ticks=[_sage_const_1 ]))
row("25 aspect", lambda: render(L, aspect_ratio="equal"))
row("25 size", lambda: render(L, figsize=_sage_const_5 /_sage_const_2 ))
row("26 labels", lambda: render(L, axes_labels=["X"]))
row("26 size", lambda: render(L, figsize=_sage_const_0 ))
row("26 scale", lambda: render(L, scale="log"))
row("27 expressions", lambda: len(animate([x,x**_sage_const_2 ])))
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
    g = plot([x,x**_sage_const_2 ], fill={_sage_const_0 :[_sage_const_1 ]}, **K)
    p = g[_sage_const_0 ]
    return len(g), p.ydata[_sage_const_0 ], p.ydata[-_sage_const_1 ], all(v >= _sage_const_0  for v in p.ydata[:_sage_const_5 ])

row("31 fill", filled)
row("31 height", lambda: plot([x,x**_sage_const_2 ], fill={_sage_const_0 :_sage_const_1 }, **K)[_sage_const_0 ].ydata[_sage_const_0 ])
row("31 colors", lambda: (len(plot([x,x**_sage_const_2 ], color=["red"])), plot([x,x**_sage_const_2 ], color=["red"])[_sage_const_0 ].options()["rgbcolor"]))
row("32 polar", lambda: len(polar_plot([x,_sage_const_2 *x], (_sage_const_0 ,_sage_const_1 ))))
row("33 domain", lambda: data(parametric_plot((x,sqrt(x)), (-_sage_const_1 ,_sage_const_1 ), **K)))
row("34 point", lambda: data(point(I)))
row("34 polygon", lambda: data(polygon([_sage_const_0 ,_sage_const_1 ,I])))
def equality():
    g = region_plot(x==y, X, Y)
    return list(g), g._extra_kwds["frame"], g._extra_kwds["axes"]

row("35 equality", equality)
row("35 variables", lambda: len(plot(x*y)))
row("36 arrow", lambda: len(arrow()))
row("36 half", lambda: arrow((_sage_const_0 ,_sage_const_0 )))
row("36 ellipse", lambda: len(ellipse((_sage_const_0 ,_sage_const_0 ), _sage_const_2 , _sage_const_1 )))

# Follow-up review. A read is itself a failure here, so even a broken
# implementation cannot run out of memory or hang the fixture.
def unread():
    raise AssertionError("iterator was consumed")
    yield P

row("R01 grid", lambda: graphics_array(unread(), nrows=_sage_const_1 , ncols=_sage_const_1 ))
row("R01 nested", lambda: graphics_array([unread()]))
row("R01 add", lambda: animate(unread()) + animate(unread()))

def palette(draw, colors):
    g = draw([x, x**_sage_const_2 , x**_sage_const_3 ][:len(colors)], (_sage_const_0 ,_sage_const_1 ), color=colors, **K)
    return render(g), [p.options()["rgbcolor"] for p in g]

row("R02 plot", lambda: palette(plot, ("red","blue","green")))
row("R02 polar", lambda: palette(polar_plot, ("red","blue","green")))
row("R02 pair", lambda: palette(plot, ("red","blue")))
row("R02 RGB", lambda: palette(plot, (_sage_const_1 ,_sage_const_0 ,_sage_const_0 )))
K3 = dict(K, plot_points=_sage_const_3 )
row("R03 root", lambda: [list(p.ydata) for p in plot(I*sqrt(x), (-_sage_const_1 ,_sage_const_1 ), **K3)])
row("R03 modulus", lambda: [list(p.ydata) for p in plot(abs(exp(I*x)), (-_sage_const_1 ,_sage_const_1 ), **K3)])

def bounds3(g, i):
    return [round(float(q[i]), _sage_const_6 ) + float(_sage_const_0 ) for q in g.bounding_box()]

row("R04 reverse", lambda: bounds3(disk((_sage_const_0 ,_sage_const_0 ,_sage_const_2 ), _sage_const_1 , (pi,_sage_const_0 )), _sage_const_1 ))
row("R04 clockwise", lambda: bounds3(disk((_sage_const_0 ,_sage_const_0 ,_sage_const_2 ), _sage_const_1 , (_sage_const_0 ,-pi/_sage_const_2 ), fill=False), _sage_const_1 ))
row("R05 generator", lambda: grid(animate((q for q in [P,L])).graphics_array(_sage_const_1 )))
# R06 also exercises the native colormap table through rows 01 and 03.
row("R06 colormap", lambda: len(contour_plot(x*y, X, Y, cmap="viridis", plot_points=_sage_const_7 )))

row("R06 lookup", lambda: (colormaps.twilight.N, tuple(int(c) for c in colormaps.tab10(int(_sage_const_3 ), bytes=True))))

def display_state():
    g = line([(_sage_const_1 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_4 )], xmin=-_sage_const_1 , axes_labels=["A","B"])
    render(g, xmin=_sage_const_0 , axes_labels=["C","D"])
    first = (g.xmin(), g.axes_labels())
    render(g)
    return first, (g.xmin(), g.axes_labels())

def compose():
    g = line([(_sage_const_1 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_4 )])
    render(g, xmin=-_sage_const_1 , axes_labels=["A","B"])
    h = g + line([(_sage_const_1 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_4 )])
    render(h)
    return h.xmin(), h.axes_labels()

row("R07 defaults", display_state)
row("R08 sum", compose)
row("R09 columns", lambda: show(L, L, ncols=_sage_const_1 ))
# Actual show() panel positions are tested in graphics.test.ts.
row("R09 layout", lambda: grid(graphics_array([L]*_sage_const_5 , ncols=_sage_const_4 )))

def tick_tags():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "ticks.svg")
        L.save(path, ticks=[[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ],None],
               tick_formatter=lambda v,i: "TAG"+str(i)+"V"+str(int(v))+"END")
        svg = open(path).read()
        return ["TAG%sV%sEND" % (i,i) in svg for i in range(_sage_const_1 ,_sage_const_5 )]

row("R10 indices", tick_tags)

def missing_vertex(**kw):
    try:
        return len(Graph(_sage_const_3 ).plot(**kw))
    except KeyError as e:
        return type(e).__name__, str(e)

row("R11 partition", lambda: missing_vertex(partition=[[_sage_const_0 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]))
row("R11 colors", lambda: missing_vertex(vertex_colors={"red":[_sage_const_0 ,_sage_const_3 ]}))
row("R12 negative", lambda: len(plot([x,x**_sage_const_2 ], fill={_sage_const_0 :[-_sage_const_1 ]}, **K3)))
row("R12 constant", lambda: [len(p.xdata) for p in plot([x,_sage_const_2 ], (-_sage_const_1 ,_sage_const_1 ), fill={_sage_const_0 :[_sage_const_1 ]}, **K3)])
row("R13 width", lambda: bounds3(arrow((_sage_const_0 ,_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_0 ,_sage_const_0 ),width=_sage_const_5 ), _sage_const_1 ))
row("R13 short", lambda: bounds3(arrow((_sage_const_0 ,_sage_const_0 ,_sage_const_0 ),(_sage_const_0p1 ,_sage_const_0 ,_sage_const_0 ),width=_sage_const_5 ), _sage_const_1 ))
row("R13 diagonal", lambda: bounds3(arrow((_sage_const_0 ,_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )), _sage_const_2 ))
row("R14 retry", lambda: [list(p.xdata) for p in plot(lambda t:_sage_const_1 /t, (-_sage_const_1 ,_sage_const_1 ), exclude=[-_sage_const_0p5 ,_sage_const_0p5 ], **K)])
row("R15 step", lambda: render(L, ticks=_sage_const_2 ))
row("R15 multiples", lambda: render(line([(_sage_const_0 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_4 )]), ticks=_sage_const_2 ))
row("R16 empty", lambda: render(graphics_array([])))

def png():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "empty.png")
        graphics_array([]).save(path)
        return open(path,"rb").read(_sage_const_4 )

row("R16 PNG", png)

row("R17 complex", lambda: data(point(complex(_sage_const_1 ,_sage_const_2 ))))
row("R17 CC", lambda: data(point(CC(_sage_const_1 ,_sage_const_2 ))))
row("R18 border", lambda: region_plot(x<y, X, Y, borderstyle="dashed", plot_points=_sage_const_7 )[_sage_const_1 ].options().get("linestyles"))
row("R18 width", lambda: region_plot(x<y, X, Y, borderwidth=_sage_const_3 , plot_points=_sage_const_7 )[_sage_const_1 ].options().get("linewidths"))
row("R18 filled", lambda: [p.options().get("fill") for p in implicit_plot(x+y==_sage_const_0 , X, Y, fill=True, plot_points=_sage_const_7 )])

# Exercise indexed styles and fills together, including a constant radius.
def indexed_styles(draw):
    g = draw([x,_sage_const_2 ], (_sage_const_0 ,_sage_const_1 ), color=["red"], legend_label=["first"],
             linestyle="automatic", fill={_sage_const_0 :[-_sage_const_1 ]}, **K3)
    return (len(g[_sage_const_0 ].xdata), g[_sage_const_1 ].options()["rgbcolor"], g[_sage_const_2 ].options()["rgbcolor"].html_color(),
            [(g[i].options()["legend_label"], g[i].options()["linestyle"]) for i in (_sage_const_1 ,_sage_const_2 )])

row("indexed plot", lambda: indexed_styles(plot))
row("indexed polar", lambda: indexed_styles(polar_plot))
row("empty palette", lambda: plot([x,_sage_const_2 ], (_sage_const_0 ,_sage_const_1 ), color=[], **K3))
row("invalid fill index", lambda: plot([x,_sage_const_2 ], (_sage_const_0 ,_sage_const_1 ), fill={_sage_const_0 :[-_sage_const_3 ]}, **K3))
row("list frames", lambda: list(animate([x,x]) + [x**_sage_const_2 ]))

def filled_border(**opts):
    g = implicit_plot(x-y, (x,_sage_const_1 ,_sage_const_0 ), Y, fill=True, plot_points=_sage_const_7 , **opts)
    border = g[_sage_const_1 ].options()
    return (g.xmin(), g.xmax(), border["cmap"], border.get("linewidths"), border.get("linestyles"))

row("default border", filled_border)
row("palette border", lambda: filled_border(cmap=["red","blue"]))
row("explicit border", lambda: filled_border(color="red", cmap="gray", linewidth=_sage_const_3 , linestyle="--"))
row("named border", lambda: filled_border(cmap="gray"))
row("invalid border", lambda: filled_border(cmap=["nonsense"]))
row("invalid interior", lambda: filled_border(fillcolor="nonsense"))

def line_widths():
    opts = dict(thickness=_sage_const_2 , color="red")
    pts = [(_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )]
    curves = [plot(x, X, **opts), parametric_plot((x,x**_sage_const_2 ), X, **opts),
              polar_plot(x, X, **opts), plot_step_function(pts, vertical_lines=False, **opts),
              line(pts, **opts), arc((_sage_const_0 ,_sage_const_0 ), _sage_const_1 , **opts)]
    return [(g[_sage_const_0 ].options()["thickness"], g[_sage_const_0 ].options()["rgbcolor"]) for g in curves]

row("line widths", line_widths)