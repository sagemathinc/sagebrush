# Generated from ../test_plot_extras.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_6 = Integer(6); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_8 = Integer(8); _sage_const_7 = Integer(7); _sage_const_36 = Integer(36); _sage_const_16 = Integer(16); _sage_const_10 = Integer(10); _sage_const_100 = Integer(100); _sage_const_30 = Integer(30); _sage_const_11 = Integer(11); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_13 = Integer(13); _sage_const_15 = Integer(15); _sage_const_0p5 = RealNumber('0.5'); _sage_const_20 = Integer(20); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p9 = RealNumber('0.9'); _sage_const_0p2 = RealNumber('0.2')# Sage 10.10. Check the primitive and its data as well as the Graphics count.
import sys
sys.tracebacklimit = int(_sage_const_0 )
x = var("x")

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, (type(e).__name__ + " " + str(e)).rstrip())

def shape(g):
    return g, g[_sage_const_0 ], g.aspect_ratio(), bounds(g)

def bounds(g):
    box = g.get_minmax_data()
    return tuple(round(float(box[k]), _sage_const_6 ) + float(_sage_const_0 ) for k in ('xmin','xmax','ymin','ymax'))

def coords(g):
    return [(list(p.xdata), list(p.ydata)) for p in g]

row("ellipse", lambda: shape(ellipse((_sage_const_0 ,_sage_const_1 ),_sage_const_3 ,_sage_const_2 )))
row("rotated", lambda: shape(ellipse((_sage_const_1 ,_sage_const_2 ),_sage_const_3 ,_sage_const_1 ,angle=pi/_sage_const_4 ,fill=True)))
row("3D ellipse", lambda: ellipse((_sage_const_0 ,_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ))
row("3D arc", lambda: arc((_sage_const_0 ,_sage_const_0 ,_sage_const_0 ),_sage_const_2 ))
row("bad ellipse", lambda: ellipse((_sage_const_0 ,_sage_const_0 ),_sage_const_0 ,_sage_const_1 ))
row("arc", lambda: shape(arc((_sage_const_1 ,_sage_const_1 ),_sage_const_2 ,sector=(_sage_const_0 ,pi/_sage_const_2 ))))
row("ellipse arc", lambda: shape(arc((_sage_const_0 ,_sage_const_0 ),_sage_const_3 ,_sage_const_2 ,angle=pi/_sage_const_2 ,sector=(pi,pi/_sage_const_2 ))))
row("sector extent", lambda: bounds(arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,sector=(_sage_const_0 ,pi/_sage_const_4 ))))
row("bad radius", lambda: arc((_sage_const_0 ,_sage_const_0 ),-_sage_const_1 ))
row("bad sector", lambda: arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,sector=(_sage_const_0 ,)))

sample = [_sage_const_1 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_5 ,_sage_const_8 ]
row("bins", lambda: shape(histogram(sample,bins=_sage_const_4 )))
row("edges", lambda: shape(histogram(sample,bins=[_sage_const_1 ,_sage_const_2 ,_sage_const_4 ,_sage_const_8 ])))
row("density", lambda: bounds(histogram(sample,bins=_sage_const_4 ,density=True)))
row("groups", lambda: histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 )[_sage_const_0 ])
row("group bounds", lambda: bounds(histogram([[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],[_sage_const_3 ,_sage_const_4 ,_sage_const_5 ]],bins=_sage_const_2 )))
row("cumulative", lambda: bounds(histogram(sample,bins=_sage_const_4 ,cumulative=True)))
row("scatter", lambda: shape(scatter_plot([(_sage_const_1 ,_sage_const_4 ),(_sage_const_2 ,_sage_const_3 ),(_sage_const_4 ,_sage_const_7 )])))
row("scatter empty", lambda: scatter_plot([]))
row("marker", lambda: scatter_plot([(_sage_const_1 ,_sage_const_1 )],markersize=_sage_const_36 )[_sage_const_0 ].options()['markersize'])

steps = [(_sage_const_2 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_3 )]
row("step", lambda: (plot_step_function(steps), coords(plot_step_function(steps))))
row("gaps", lambda: (plot_step_function(steps,vertical_lines=False), coords(plot_step_function(steps,vertical_lines=False))))
row("short", lambda: (plot_step_function([]),plot_step_function([(_sage_const_1 ,_sage_const_3 )])))

def scales(g):
    return g, g._extra_kwds['scale'], g._extra_kwds['base'], g[_sage_const_0 ], [round(float(v), _sage_const_5 ) for v in g[_sage_const_0 ].xdata]

K = dict(plot_points=_sage_const_3 , adaptive_recursion=_sage_const_0 , randomize=False)
row("list y", lambda: scales(list_plot_semilogy([_sage_const_2 ,_sage_const_4 ,_sage_const_8 ,_sage_const_16 ])))
row("list x", lambda: scales(list_plot_semilogx([(_sage_const_1 ,_sage_const_2 ),(_sage_const_10 ,_sage_const_3 )],plotjoined=True)))
row("list xy", lambda: scales(list_plot_loglog([(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_4 )],base=_sage_const_2 )))
row("xy", lambda: scales(plot_loglog(x**_sage_const_3 ,(x,_sage_const_1 ,_sage_const_10 ),**K)))
row("x", lambda: scales(plot_semilogx(x,(x,_sage_const_1 ,_sage_const_100 ),**K)))
row("y", lambda: scales(plot_semilogy(_sage_const_2 **x,(x,_sage_const_0 ,_sage_const_4 ),**K)))
# The math-domain message changed in CPython 3.14; pin only the class.
try:
    plot_semilogx(x,(x,_sage_const_0 ,_sage_const_1 ))
except ValueError as e:
    print("domain", type(e).__name__)

row("bars", lambda: shape(bar_chart([_sage_const_1 ,_sage_const_3 ,_sage_const_2 ])))
row("disk", lambda: shape(disk((_sage_const_0 ,_sage_const_1 ),_sage_const_2 ,(_sage_const_0 ,pi/_sage_const_2 ),fill=False,thickness=_sage_const_2 )))
row("point edge", lambda: point((_sage_const_1 ,_sage_const_2 ),markeredgecolor='red')[_sage_const_0 ].options()['markeredgecolor'])
row("faceted", lambda: point((_sage_const_1 ,_sage_const_2 ),faceted=True)[_sage_const_0 ].options()['faceted'])
row("label", lambda: text("hi",(_sage_const_1 ,_sage_const_2 ),axis_coords=True,rotation=_sage_const_30 )[_sage_const_0 ])
row("axis label", lambda: text("hi",(_sage_const_1 ,_sage_const_2 ),axis_coords=True)[_sage_const_0 ].options()['axis_coords'])
row("polygon", lambda: polygon([(_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )],fill=False,edgecolor='red',zorder=_sage_const_4 )[_sage_const_0 ].options()['zorder'])
row("fill", lambda: list(parametric_plot((x,x**_sage_const_2 ),(x,_sage_const_0 ,_sage_const_1 ),fill=True,**K)))
row("fill edge", lambda: parametric_plot((x,x**_sage_const_2 ),(x,_sage_const_0 ,_sage_const_1 ),fill=True,**K)[_sage_const_0 ].options()['thickness'])

y = var('y')
X, Y = (x,-_sage_const_2 ,_sage_const_2 ), (y,-_sage_const_2 ,_sage_const_2 )
row("region", lambda: list(region_plot([x>_sage_const_0 ,y<_sage_const_0 ],X,Y,plot_points=(_sage_const_11 ,_sage_const_9 ))))
row("border", lambda: list(region_plot(x>_sage_const_3 ,X,Y,bordercol='red')))
row("implicit levels", lambda: list(implicit_plot(x*y,X,Y,contours=[-_sage_const_1 ,_sage_const_0 ,_sage_const_1 ],plot_points=(_sage_const_17 ,_sage_const_13 ))))
row("implicit fill", lambda: list(implicit_plot(x*y,X,Y,fill=True,plot_points=_sage_const_15 )))
row("implicit curves", lambda: list(implicit_plot((x**_sage_const_2 +y**_sage_const_2 -_sage_const_1 )*(x-y),X,Y,plot_points=_sage_const_15 )))
row("equations", lambda: implicit_plot([x==_sage_const_1 ,y==_sage_const_1 ],X,Y))

import numpy as np
import os, tempfile

def saved(g):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "plot.svg")
        g.save(path)
        return "<svg" in open(path).read()

row("integer contours", lambda: implicit_plot(x,X,Y,contours=_sage_const_2 ,plot_points=_sage_const_9 )[_sage_const_0 ].options()["contours"])
row("zero border", lambda: len(region_plot(x>y,X,Y,plot_points=_sage_const_9 ,borderwidth=_sage_const_0 )))
row("style alone", lambda: saved(region_plot(x>y,X,Y,plot_points=_sage_const_9 ,borderstyle="--")))
row("zero line", lambda: implicit_plot(x-y,X,Y,plot_points=_sage_const_9 ,linewidth=_sage_const_0 )[_sage_const_0 ].options()["linewidths"])
row("array bars", lambda: shape(bar_chart(np.array([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]))))
row("tuple bars", lambda: bar_chart((_sage_const_1 ,_sage_const_2 ,_sage_const_3 )))

row("equal arc", lambda: bounds(arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,sector=(_sage_const_0 ,_sage_const_0 ))))
row("equal disk", lambda: bounds(disk((_sage_const_0 ,_sage_const_0 ),_sage_const_1 ,(_sage_const_0 ,_sage_const_0 ))))
row("signed disk", lambda: bounds(disk((_sage_const_0 ,_sage_const_0 ),-_sage_const_2 ,(_sage_const_0 ,pi))))
row("signed weights", lambda: bounds(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,weights=[_sage_const_1 ,-_sage_const_2 ,-_sage_const_3 ])))
row("negative groups", lambda: bounds(histogram([[-_sage_const_5 ,-_sage_const_4 ],[-_sage_const_3 ,-_sage_const_2 ]],bins=_sage_const_2 )))
row("group weights", lambda: bounds(histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ,weights=[_sage_const_1 ,_sage_const_2 ])))
row("weight matrix", lambda: bounds(histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ,weights=[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]])))
row("weight save", lambda: saved(histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ,weights=[_sage_const_1 ,_sage_const_2 ])))
row("aligned range", lambda: bounds(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,range=(_sage_const_0 ,_sage_const_5 ),align="left",rwidth=_sage_const_0p5 )))
row("bar options", lambda: histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,stacked=False,orientation="horizontal",bottom=_sage_const_1 ,log=True)[_sage_const_0 ])
row("cumulative range", lambda: bounds(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,cumulative=True)))
row("ragged groups", lambda: histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ,_sage_const_5 ]],bins=_sage_const_2 ))
row("ragged scatter", lambda: scatter_plot([(_sage_const_1 ,_sage_const_2 ),(_sage_const_3 ,_sage_const_4 ,_sage_const_5 )]))

def markers():
    opts = scatter_plot([(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )],facecolor=["red","blue"],markersize=[_sage_const_10 ,_sage_const_20 ])[_sage_const_0 ].options()
    return opts["facecolor"], opts["markersize"]

row("marker styles", markers)
row("bad sizes", lambda: saved(scatter_plot([(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )],markersize=[_sage_const_10 ,_sage_const_20 ,_sage_const_30 ])))

row("negative semilogy", lambda: saved(plot_semilogy(-x,(x,_sage_const_1 ,_sage_const_2 ),**K)))
row("negative loglog", lambda: saved(plot_loglog(-x,(x,_sage_const_1 ,_sage_const_2 ),**K)))
row("negative list", lambda: saved(list_plot_semilogy([-_sage_const_2 ,-_sage_const_1 ])))
row("narrow log", lambda: saved(list_plot_loglog([(_sage_const_5 ,_sage_const_5 ),(_sage_const_6 ,_sage_const_6 ),(_sage_const_7 ,_sage_const_7 )],base=_sage_const_2 )))
row("paired bases", lambda: scales(list_plot_loglog([(_sage_const_5 ,_sage_const_5 ),(_sage_const_6 ,_sage_const_6 ),(_sage_const_7 ,_sage_const_7 )],base=[_sage_const_2 ,_sage_const_3 ])))
row("tuple scale", lambda: ellipse((_sage_const_3 ,_sage_const_4 ),_sage_const_2 ,_sage_const_1 ,scale=("semilogy",_sage_const_2 )).aspect_ratio())
row("invalid ticks", lambda: saved(list_plot_semilogy([_sage_const_1 ,_sage_const_2 ,_sage_const_4 ,_sage_const_8 ],base=_sage_const_1 ,ticks=[None,[_sage_const_1 ,_sage_const_2 ,_sage_const_4 ,_sage_const_8 ]])))
row("empty log", lambda: list_plot_loglog([])._extra_kwds.get("scale"))
row("plot scale", lambda: plot_semilogx(x,(x,_sage_const_1 ,_sage_const_4 ),base=_sage_const_2 ,scale="linear"))
row("list scale", lambda: list_plot_semilogy([_sage_const_1 ,_sage_const_2 ],scale="linear"))
row("implicit cmap", lambda: implicit_plot(x-y,X,Y,cmap=["red"],plot_points=_sage_const_9 )[_sage_const_0 ].options()["cmap"])
row("hue", lambda: [g[_sage_const_0 ].options()["rgbcolor"] for g in
    [ellipse((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,fill=True,hue=_sage_const_0 ),arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,hue=_sage_const_0 ),bar_chart([_sage_const_1 ,_sage_const_2 ],hue=_sage_const_0 ),plot_step_function(steps,hue=_sage_const_0 )]])

def style(g):
    o = g[_sage_const_0 ].options()
    return o["thickness"], o["rgbcolor"]

row("arc style", lambda: style(arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,thickness=_sage_const_2 ,color="green")))
row("step style", lambda: style(plot_step_function(steps,thickness=_sage_const_2 ,color="red")))
row("bad scale tuple", lambda: saved(ellipse((_sage_const_3 ,_sage_const_4 ),_sage_const_2 ,_sage_const_1 ,scale=("semilogy",))))
row("level endpoints", lambda: saved(implicit_plot(x,X,Y,contours=_sage_const_3 ,plot_points=_sage_const_9 )))
row("one group", lambda: saved(histogram([[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]],bins=_sage_const_2 ,weights=[_sage_const_1 ,-_sage_const_2 ,-_sage_const_3 ])))

# Check draw-time validation separately from construction and data access.
def error_class(fn):
    try:
        fn()
    except Exception as e:
        return type(e).__name__

row("tangent grids", lambda: [implicit_plot(-x**_sage_const_2 ,X,Y,plot_points=n)[_sage_const_0 ] for n in (_sage_const_10 ,_sage_const_20 ,(_sage_const_10 ,_sage_const_10 ))])
row("missed level", lambda: implicit_plot(-x**_sage_const_2 -_sage_const_1 ,X,Y,plot_points=_sage_const_10 )[_sage_const_0 ])
row("explicit color", lambda: [implicit_plot(x,X,Y,color="red",cmap=c,plot_points=_sage_const_9 )[_sage_const_0 ].options()["cmap"]
                               for c in (["blue"],"gray")])
row("gray levels", lambda: saved(contour_plot(x,X,Y,plot_points=_sage_const_9 ,contours=_sage_const_2 ,fill=False)))
row("explicit log range", lambda: saved(list_plot_semilogy([_sage_const_5 ,_sage_const_6 ,_sage_const_7 ],base=_sage_const_2 ,ymin=_sage_const_5 ,ymax=_sage_const_7 )))
row("joined log data", lambda: coords(list_plot_semilogy([_sage_const_1 ,-_sage_const_1 ,_sage_const_2 ],plotjoined=True)))
row("zero lower limit", lambda: saved(list_plot_semilogy([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],ymin=_sage_const_0 )))
row("negative upper limit", lambda: saved(list_plot_semilogx([(_sage_const_1 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_2 )],xmax=-_sage_const_1 )))

def saved_log(g):
    # Sage prints a verbose list of options for log=True.
    import contextlib, io
    with contextlib.redirect_stdout(io.StringIO()):
        return saved(g)

row("log histogram", lambda: saved_log(histogram([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ,_sage_const_2 ],bins=_sage_const_2 ,log=True)))
row("cumulative log", lambda: saved_log(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,cumulative=True,log=True)))
row("constant groups", lambda: bounds(histogram([[_sage_const_1 ,_sage_const_1 ],[_sage_const_5 ,_sage_const_5 ]],bins=_sage_const_2 )))
row("constant negatives", lambda: bounds(histogram([[-_sage_const_4 ,-_sage_const_4 ],[-_sage_const_2 ,-_sage_const_2 ]],bins=_sage_const_2 )))
row("fixed group edges", lambda: bounds(histogram([[_sage_const_1 ,_sage_const_1 ],[_sage_const_5 ,_sage_const_5 ]],bins=[_sage_const_1 ,_sage_const_3 ,_sage_const_5 ])))
row("histogram colors", lambda: saved(histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ,color=("red","blue"))))
row("single color", lambda: saved(histogram([_sage_const_1 ,_sage_const_2 ],bins=_sage_const_2 ,color=["red"])))
row("color count", lambda: error_class(lambda: saved(histogram([_sage_const_1 ,_sage_const_2 ],bins=_sage_const_2 ,color=["red","blue"]))))

def empty_histogram():
    g = histogram([],bins=_sage_const_2 )
    return len(g), error_class(lambda: bounds(g))

row("empty histogram", empty_histogram)
row("empty group", lambda: bounds(histogram([[]],bins=_sage_const_2 )))
row("bar limits", lambda: bounds(bar_chart([_sage_const_2 ,_sage_const_4 ])))
row("constant bars", lambda: bounds(bar_chart([_sage_const_2 ,_sage_const_2 ])))
pairs = [(_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_2 )]
row("scatter shapes", lambda: [saved(scatter_plot(pairs,marker=m,facecolor=["red","blue"],markersize=[_sage_const_10 ,_sage_const_20 ]))
                               for m in ("p","h","P")])

def draw_error(g):
    return bounds(g[_sage_const_0 ]), error_class(lambda: saved(g))

row("bad face", lambda: draw_error(scatter_plot(pairs,facecolor=[_sage_const_0p1 ,_sage_const_0p9 ])))
row("bad marker", lambda: draw_error(scatter_plot(pairs,marker="bad")))
row("primitive bounds", lambda: [bounds(g[_sage_const_0 ]) for g in [ellipse((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ),arc((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,sector=(_sage_const_0 ,pi/_sage_const_4 )),
    histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ),scatter_plot([(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_3 )]),disk((_sage_const_0 ,_sage_const_0 ),_sage_const_1 ,(_sage_const_0 ,pi)),bar_chart([_sage_const_2 ,_sage_const_2 ])]])
row("shape widths", lambda: [g[_sage_const_0 ].options()["thickness"] for g in
    [ellipse((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,thickness=_sage_const_2 ),disk((_sage_const_0 ,_sage_const_0 ),_sage_const_1 ,(_sage_const_0 ,pi),thickness=_sage_const_2 )]])

def step_widths():
    g = plot_step_function(steps,vertical_lines=False,thickness=(_sage_const_1 ,_sage_const_2 ))
    return [p.options()["thickness"] for p in g], error_class(lambda: saved(g))

def default_palette():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "groups.svg")
        histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ).save(path)
        svg = open(path).read()
        return "#1f77b4" in svg, "#ff7f0e" in svg

row("step widths", step_widths)
row("polar widths", lambda: [p.options()["thickness"] for p in
    polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),thickness=_sage_const_2 ,legend_label="automatic")])
row("group palette", default_palette)

def legend_widths(g):
    import re
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "legend.svg")
        g.save(path, axes=False)
        strokes = [tag for tag in open(path).read().split(">") if 'stroke="red"' in tag or "stroke: #ff0000" in tag]
        widths = [re.search('stroke-width[=": ]+([0-9.]+)', tag).group(_sage_const_1 ) for tag in strokes]
        return len(widths), len(set(widths))

row("legend widths", lambda: [legend_widths(g) for g in [
    polar_plot(_sage_const_1 ,(x,_sage_const_0 ,pi),thickness=_sage_const_2 ,legend_label="P",color="red"),
    ellipse((_sage_const_0 ,_sage_const_0 ),_sage_const_2 ,_sage_const_1 ,thickness=_sage_const_2 ,legend_label="E",color="red"),
    disk((_sage_const_0 ,_sage_const_0 ),_sage_const_1 ,(_sage_const_0 ,pi),thickness=_sage_const_2 ,legend_label="D",color="red")]])

def flat_field(g):
    o = g[_sage_const_0 ].options()
    return g[_sage_const_0 ], o["fill"], o["contours"], o["cmap"], saved(g)

row("shallow quadratic", lambda: flat_field(implicit_plot(-x**_sage_const_2 /_sage_const_10 ,(x,-_sage_const_1 ,_sage_const_1 ),Y,plot_points=_sage_const_10 )))
row("shallow quartic", lambda: flat_field(implicit_plot(-x**_sage_const_4 ,(x,-_sage_const_0p2 ,_sage_const_0p2 ),(y,-_sage_const_1 ,_sage_const_1 ))))
row("shallow positive", lambda: flat_field(implicit_plot(x**_sage_const_2 /_sage_const_10 ,(x,-_sage_const_1 ,_sage_const_1 ),Y,plot_points=(_sage_const_11 ,_sage_const_10 ),color="red")))

def null_color():
    g = implicit_plot(x,X,Y,color=None,cmap=["red"],plot_points=_sage_const_9 )
    return g[_sage_const_0 ].options()["cmap"], error_class(lambda: saved(g))

row("null implicit color", null_color)
row("log density ticks", lambda: saved_log(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,density=True,log=True)))
row("log minor ticks", lambda: saved(list_plot_semilogy([_sage_const_0 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ],plotjoined=True)))
row("binary margins", lambda: saved(list_plot_semilogy([_sage_const_2 ,_sage_const_4 ,_sage_const_8 ,_sage_const_16 ],base=_sage_const_2 )))
row("log baseline", lambda: saved_log(histogram([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ],bins=_sage_const_2 ,log=True,bottom=_sage_const_1 )))
row("translucent bars", lambda: saved(histogram([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ],bins=_sage_const_2 ,color=[(_sage_const_1 ,_sage_const_0 ,_sage_const_0 ,_sage_const_0p5 )])))
row("group outlines", lambda: saved(histogram([[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]],bins=_sage_const_2 ,color=("red","blue"),edgecolor=["green","black"])))
row("matching edges", lambda: saved(scatter_plot(pairs,facecolor="green",edgecolor="face")))
row("null square face", lambda: saved(scatter_plot(pairs,marker="s",facecolor=None)))