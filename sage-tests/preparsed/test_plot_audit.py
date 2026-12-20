# Generated from ../test_plot_audit.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_0p5 = RealNumber('0.5')# Sage 10.10. Numbers refer to the plotting audit. Render to SVG so the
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