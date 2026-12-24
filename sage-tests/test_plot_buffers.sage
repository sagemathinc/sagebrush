# Sage 10.10. Exercise the named tables and draw both kinds of raster.
import sys, tempfile
sys.tracebacklimit = int(0)

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def fields():
    f = lambda x, y: x*y
    return [len(plotter(f, (-1,1), (-2,2), cmap='RdBu_r', plot_points=5))
            for plotter in (contour_plot, density_plot)]

def raster(g):
    with tempfile.TemporaryDirectory() as d:
        g.save(d + '/grid.svg')
        with open(d + '/grid.svg') as svg:
            return g[0], 'data:image/png' in svg.read()

def phase():
    g = complex_plot(lambda z: z, (-1,1), (-1,1), plot_points=(3,5))
    a = g[0].rgb_data
    return a.shape, [int(255*t+1/2) for t in a[4,1]], int(255*a[-1,1,1]+1/2), raster(g)

row("fields", fields)
row("phase", phase)
row("matrix", lambda: raster(matrix_plot([[0,1,2],[2,1,0]], cmap='viridis', colorbar=True)))
row("masked", lambda: raster(matrix_plot([[float('nan'),1],[1,float('inf')]], cmap='gray_r')))
