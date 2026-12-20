# Sage 10.10. Check the primitive and its data as well as the Graphics count.
import sys
sys.tracebacklimit = int(0)
x = var("x")

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, (type(e).__name__ + " " + str(e)).rstrip())

def shape(g):
    return g, g[0], g.aspect_ratio(), bounds(g)

def bounds(g):
    box = g.get_minmax_data()
    return tuple(round(float(box[k]), 6) + float(0) for k in ('xmin','xmax','ymin','ymax'))

def coords(g):
    return [(list(p.xdata), list(p.ydata)) for p in g]

row("ellipse", lambda: shape(ellipse((0,1),3,2)))
row("rotated", lambda: shape(ellipse((1,2),3,1,angle=pi/4,fill=True)))
row("3D ellipse", lambda: ellipse((0,0,0),2,1))
row("3D arc", lambda: arc((0,0,0),2))
row("bad ellipse", lambda: ellipse((0,0),0,1))
row("arc", lambda: shape(arc((1,1),2,sector=(0,pi/2))))
row("ellipse arc", lambda: shape(arc((0,0),3,2,angle=pi/2,sector=(pi,pi/2))))
row("sector extent", lambda: bounds(arc((0,0),2,1,sector=(0,pi/4))))
row("bad radius", lambda: arc((0,0),-1))
row("bad sector", lambda: arc((0,0),2,sector=(0,)))

sample = [1,1,2,3,5,8]
row("bins", lambda: shape(histogram(sample,bins=4)))
row("edges", lambda: shape(histogram(sample,bins=[1,2,4,8])))
row("density", lambda: bounds(histogram(sample,bins=4,density=True)))
row("groups", lambda: histogram([[1,2],[3,4]],bins=2)[0])
row("group bounds", lambda: bounds(histogram([[1,2,3],[3,4,5]],bins=2)))
row("cumulative", lambda: bounds(histogram(sample,bins=4,cumulative=True)))
row("scatter", lambda: shape(scatter_plot([(1,4),(2,3),(4,7)])))
row("scatter empty", lambda: scatter_plot([]))
row("marker", lambda: scatter_plot([(1,1)],markersize=36)[0].options()['markersize'])

steps = [(2,2),(0,1),(1,3)]
row("step", lambda: (plot_step_function(steps), coords(plot_step_function(steps))))
row("gaps", lambda: (plot_step_function(steps,vertical_lines=False), coords(plot_step_function(steps,vertical_lines=False))))
row("short", lambda: (plot_step_function([]),plot_step_function([(1,3)])))

def scales(g):
    return g, g._extra_kwds['scale'], g._extra_kwds['base'], g[0], [round(float(v), 5) for v in g[0].xdata]

K = dict(plot_points=3, adaptive_recursion=0, randomize=False)
row("list y", lambda: scales(list_plot_semilogy([2,4,8,16])))
row("list x", lambda: scales(list_plot_semilogx([(1,2),(10,3)],plotjoined=True)))
row("list xy", lambda: scales(list_plot_loglog([(1,2),(2,4)],base=2)))
row("xy", lambda: scales(plot_loglog(x^3,(x,1,10),**K)))
row("x", lambda: scales(plot_semilogx(x,(x,1,100),**K)))
row("y", lambda: scales(plot_semilogy(2^x,(x,0,4),**K)))
# The math-domain message changed in CPython 3.14; pin only the class.
try:
    plot_semilogx(x,(x,0,1))
except ValueError as e:
    print("domain", type(e).__name__)

row("bars", lambda: shape(bar_chart([1,3,2])))
row("disk", lambda: shape(disk((0,1),2,(0,pi/2),fill=False,thickness=2)))
row("point edge", lambda: point((1,2),markeredgecolor='red')[0].options()['markeredgecolor'])
row("faceted", lambda: point((1,2),faceted=True)[0].options()['faceted'])
row("label", lambda: text("hi",(1,2),axis_coords=True,rotation=30)[0])
row("axis label", lambda: text("hi",(1,2),axis_coords=True)[0].options()['axis_coords'])
row("polygon", lambda: polygon([(0,0),(1,0),(1,1)],fill=False,edgecolor='red',zorder=4)[0].options()['zorder'])
row("fill", lambda: list(parametric_plot((x,x^2),(x,0,1),fill=True,**K)))
row("fill edge", lambda: parametric_plot((x,x^2),(x,0,1),fill=True,**K)[0].options()['thickness'])

y = var('y')
X, Y = (x,-2,2), (y,-2,2)
row("region", lambda: list(region_plot([x>0,y<0],X,Y,plot_points=(11,9))))
row("border", lambda: list(region_plot(x>3,X,Y,bordercol='red')))
row("implicit levels", lambda: list(implicit_plot(x*y,X,Y,contours=[-1,0,1],plot_points=(17,13))))
row("implicit fill", lambda: list(implicit_plot(x*y,X,Y,fill=True,plot_points=15)))
row("implicit curves", lambda: list(implicit_plot((x^2+y^2-1)*(x-y),X,Y,plot_points=15)))
row("equations", lambda: implicit_plot([x==1,y==1],X,Y))

import numpy as np
import os, tempfile

def saved(g):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "plot.svg")
        g.save(path)
        return "<svg" in open(path).read()

row("integer contours", lambda: implicit_plot(x,X,Y,contours=2,plot_points=9)[0].options()["contours"])
row("zero border", lambda: len(region_plot(x>y,X,Y,plot_points=9,borderwidth=0)))
row("style alone", lambda: saved(region_plot(x>y,X,Y,plot_points=9,borderstyle="--")))
row("zero line", lambda: implicit_plot(x-y,X,Y,plot_points=9,linewidth=0)[0].options()["linewidths"])
row("array bars", lambda: shape(bar_chart(np.array([1,2,3]))))
row("tuple bars", lambda: bar_chart((1,2,3)))

row("equal arc", lambda: bounds(arc((0,0),2,1,sector=(0,0))))
row("equal disk", lambda: bounds(disk((0,0),1,(0,0))))
row("signed disk", lambda: bounds(disk((0,0),-2,(0,pi))))
row("signed weights", lambda: bounds(histogram([1,2,3],bins=2,weights=[1,-2,-3])))
row("negative groups", lambda: bounds(histogram([[-5,-4],[-3,-2]],bins=2)))
row("group weights", lambda: bounds(histogram([[1,2],[3,4]],bins=2,weights=[1,2])))
row("weight matrix", lambda: bounds(histogram([[1,2],[3,4]],bins=2,weights=[[1,2],[3,4]])))
row("weight save", lambda: saved(histogram([[1,2],[3,4]],bins=2,weights=[1,2])))
row("aligned range", lambda: bounds(histogram([1,2,3],bins=2,range=(0,5),align="left",rwidth=0.5)))
row("bar options", lambda: histogram([1,2,3],bins=2,stacked=False,orientation="horizontal",bottom=1,log=True)[0])
row("cumulative range", lambda: bounds(histogram([1,2,3],bins=2,cumulative=True)))
row("ragged groups", lambda: histogram([[1,2],[3,4,5]],bins=2))
row("ragged scatter", lambda: scatter_plot([(1,2),(3,4,5)]))

def markers():
    opts = scatter_plot([(1,2),(2,3)],facecolor=["red","blue"],markersize=[10,20])[0].options()
    return opts["facecolor"], opts["markersize"]

row("marker styles", markers)
row("bad sizes", lambda: saved(scatter_plot([(1,2),(2,3)],markersize=[10,20,30])))

row("negative semilogy", lambda: saved(plot_semilogy(-x,(x,1,2),**K)))
row("negative loglog", lambda: saved(plot_loglog(-x,(x,1,2),**K)))
row("negative list", lambda: saved(list_plot_semilogy([-2,-1])))
row("narrow log", lambda: saved(list_plot_loglog([(5,5),(6,6),(7,7)],base=2)))
row("paired bases", lambda: scales(list_plot_loglog([(5,5),(6,6),(7,7)],base=[2,3])))
row("tuple scale", lambda: ellipse((3,4),2,1,scale=("semilogy",2)).aspect_ratio())
row("invalid ticks", lambda: saved(list_plot_semilogy([1,2,4,8],base=1,ticks=[None,[1,2,4,8]])))
row("empty log", lambda: list_plot_loglog([])._extra_kwds.get("scale"))
row("plot scale", lambda: plot_semilogx(x,(x,1,4),base=2,scale="linear"))
row("list scale", lambda: list_plot_semilogy([1,2],scale="linear"))
row("implicit cmap", lambda: implicit_plot(x-y,X,Y,cmap=["red"],plot_points=9)[0].options()["cmap"])
row("hue", lambda: [g[0].options()["rgbcolor"] for g in
    [ellipse((0,0),2,1,fill=True,hue=0),arc((0,0),2,1,hue=0),bar_chart([1,2],hue=0),plot_step_function(steps,hue=0)]])

def style(g):
    o = g[0].options()
    return o["thickness"], o["rgbcolor"]

row("arc style", lambda: style(arc((0,0),2,1,thickness=2,color="green")))
row("step style", lambda: style(plot_step_function(steps,thickness=2,color="red")))
row("bad scale tuple", lambda: saved(ellipse((3,4),2,1,scale=("semilogy",))))
row("level endpoints", lambda: saved(implicit_plot(x,X,Y,contours=3,plot_points=9)))
row("one group", lambda: saved(histogram([[1,2,3]],bins=2,weights=[1,-2,-3])))

# Check draw-time validation separately from construction and data access.
def error_class(fn):
    try:
        fn()
    except Exception as e:
        return type(e).__name__

row("tangent grids", lambda: [implicit_plot(-x^2,X,Y,plot_points=n)[0] for n in (10,20,(10,10))])
row("missed level", lambda: implicit_plot(-x^2-1,X,Y,plot_points=10)[0])
row("explicit color", lambda: [implicit_plot(x,X,Y,color="red",cmap=c,plot_points=9)[0].options()["cmap"]
                               for c in (["blue"],"gray")])
row("gray levels", lambda: saved(contour_plot(x,X,Y,plot_points=9,contours=2,fill=False)))
row("explicit log range", lambda: saved(list_plot_semilogy([5,6,7],base=2,ymin=5,ymax=7)))
row("joined log data", lambda: coords(list_plot_semilogy([1,-1,2],plotjoined=True)))
row("zero lower limit", lambda: saved(list_plot_semilogy([1,2,3],ymin=0)))
row("negative upper limit", lambda: saved(list_plot_semilogx([(1,1),(3,2)],xmax=-1)))

def saved_log(g):
    # Sage prints a verbose list of options for log=True.
    import contextlib, io
    with contextlib.redirect_stdout(io.StringIO()):
        return saved(g)

row("log histogram", lambda: saved_log(histogram([1,1,2,2],bins=2,log=True)))
row("cumulative log", lambda: saved_log(histogram([1,2,3],bins=2,cumulative=True,log=True)))
row("constant groups", lambda: bounds(histogram([[1,1],[5,5]],bins=2)))
row("constant negatives", lambda: bounds(histogram([[-4,-4],[-2,-2]],bins=2)))
row("fixed group edges", lambda: bounds(histogram([[1,1],[5,5]],bins=[1,3,5])))
row("histogram colors", lambda: saved(histogram([[1,2],[3,4]],bins=2,color=("red","blue"))))
row("single color", lambda: saved(histogram([1,2],bins=2,color=["red"])))
row("color count", lambda: error_class(lambda: saved(histogram([1,2],bins=2,color=["red","blue"]))))

def empty_histogram():
    g = histogram([],bins=2)
    return len(g), error_class(lambda: bounds(g))

row("empty histogram", empty_histogram)
row("empty group", lambda: bounds(histogram([[]],bins=2)))
row("bar limits", lambda: bounds(bar_chart([2,4])))
row("constant bars", lambda: bounds(bar_chart([2,2])))
pairs = [(1,1),(2,2)]
row("scatter shapes", lambda: [saved(scatter_plot(pairs,marker=m,facecolor=["red","blue"],markersize=[10,20]))
                               for m in ("p","h","P")])

def draw_error(g):
    return bounds(g[0]), error_class(lambda: saved(g))

row("bad face", lambda: draw_error(scatter_plot(pairs,facecolor=[0.1,0.9])))
row("bad marker", lambda: draw_error(scatter_plot(pairs,marker="bad")))
row("primitive bounds", lambda: [bounds(g[0]) for g in [ellipse((0,0),2,1),arc((0,0),2,1,sector=(0,pi/4)),
    histogram([1,2,3],bins=2),scatter_plot([(1,2),(1,3)]),disk((0,0),1,(0,pi)),bar_chart([2,2])]])
row("shape widths", lambda: [g[0].options()["thickness"] for g in
    [ellipse((0,0),2,1,thickness=2),disk((0,0),1,(0,pi),thickness=2)]])

def step_widths():
    g = plot_step_function(steps,vertical_lines=False,thickness=(1,2))
    return [p.options()["thickness"] for p in g], error_class(lambda: saved(g))

def default_palette():
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "groups.svg")
        histogram([[1,2],[3,4]],bins=2).save(path)
        svg = open(path).read()
        return "#1f77b4" in svg, "#ff7f0e" in svg

row("step widths", step_widths)
row("polar widths", lambda: [p.options()["thickness"] for p in
    polar_plot([1,2],(x,0,pi),thickness=2,legend_label="automatic")])
row("group palette", default_palette)

def legend_widths(g):
    import re
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "legend.svg")
        g.save(path, axes=False)
        strokes = [tag for tag in open(path).read().split(">") if 'stroke="red"' in tag or "stroke: #ff0000" in tag]
        widths = [re.search('stroke-width[=": ]+([0-9.]+)', tag).group(1) for tag in strokes]
        return len(widths), len(set(widths))

row("legend widths", lambda: [legend_widths(g) for g in [
    polar_plot(1,(x,0,pi),thickness=2,legend_label="P",color="red"),
    ellipse((0,0),2,1,thickness=2,legend_label="E",color="red"),
    disk((0,0),1,(0,pi),thickness=2,legend_label="D",color="red")]])

def flat_field(g):
    o = g[0].options()
    return g[0], o["fill"], o["contours"], o["cmap"], saved(g)

row("shallow quadratic", lambda: flat_field(implicit_plot(-x^2/10,(x,-1,1),Y,plot_points=10)))
row("shallow quartic", lambda: flat_field(implicit_plot(-x^4,(x,-0.2,0.2),(y,-1,1))))
row("shallow positive", lambda: flat_field(implicit_plot(x^2/10,(x,-1,1),Y,plot_points=(11,10),color="red")))

def null_color():
    g = implicit_plot(x,X,Y,color=None,cmap=["red"],plot_points=9)
    return g[0].options()["cmap"], error_class(lambda: saved(g))

row("null implicit color", null_color)
row("log density ticks", lambda: saved_log(histogram([1,2,3],bins=2,density=True,log=True)))
row("log minor ticks", lambda: saved(list_plot_semilogy([0,2,3,4],plotjoined=True)))
row("binary margins", lambda: saved(list_plot_semilogy([2,4,8,16],base=2)))
row("log baseline", lambda: saved_log(histogram([1,2,3],bins=2,log=True,bottom=1)))
row("translucent bars", lambda: saved(histogram([1,1,2],bins=2,color=[(1,0,0,0.5)])))
row("group outlines", lambda: saved(histogram([[1,2],[3,4]],bins=2,color=("red","blue"),edgecolor=["green","black"])))
row("matching edges", lambda: saved(scatter_plot(pairs,facecolor="green",edgecolor="face")))
row("null square face", lambda: saved(scatter_plot(pairs,marker="s",facecolor=None)))
