# Generated from ../test_plot_buffers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_255 = Integer(255); _sage_const_4 = Integer(4)# Sage 10.10. Exercise the named tables and draw both kinds of raster.
import sys, tempfile
sys.tracebacklimit = int(_sage_const_0 )

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def fields():
    f = lambda x, y: x*y
    return [len(plotter(f, (-_sage_const_1 ,_sage_const_1 ), (-_sage_const_2 ,_sage_const_2 ), cmap='RdBu_r', plot_points=_sage_const_5 ))
            for plotter in (contour_plot, density_plot)]

def raster(g):
    with tempfile.TemporaryDirectory() as d:
        g.save(d + '/grid.svg')
        with open(d + '/grid.svg') as svg:
            return g[_sage_const_0 ], 'data:image/png' in svg.read()

def phase():
    g = complex_plot(lambda z: z, (-_sage_const_1 ,_sage_const_1 ), (-_sage_const_1 ,_sage_const_1 ), plot_points=(_sage_const_3 ,_sage_const_5 ))
    a = g[_sage_const_0 ].rgb_data
    return a.shape, [int(_sage_const_255 *t+_sage_const_1 /_sage_const_2 ) for t in a[_sage_const_4 ,_sage_const_1 ]], int(_sage_const_255 *a[-_sage_const_1 ,_sage_const_1 ,_sage_const_1 ]+_sage_const_1 /_sage_const_2 ), raster(g)

row("fields", fields)
row("phase", phase)
row("matrix", lambda: raster(matrix_plot([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_1 ,_sage_const_0 ]], cmap='viridis', colorbar=True)))
row("masked", lambda: raster(matrix_plot([[float('nan'),_sage_const_1 ],[_sage_const_1 ,float('inf')]], cmap='gray_r')))