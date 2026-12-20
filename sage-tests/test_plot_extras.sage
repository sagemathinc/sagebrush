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
row("domain", lambda: plot_semilogx(x,(x,0,1)))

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
