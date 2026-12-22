# Generated from ../test_plot_pdf.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_8 = Integer(8); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0p5 = RealNumber('0.5'); _sage_const_200 = Integer(200); _sage_const_0p3 = RealNumber('0.3'); _sage_const_0p25 = RealNumber('0.25'); _sage_const_0p75 = RealNumber('0.75')# One page per save, including through Sage's top-level save.
import os, tempfile
d = tempfile.mkdtemp()
p = plot(sin, (_sage_const_0 , _sage_const_2 *pi))
g = points([(_sage_const_0 , _sage_const_1 ), (_sage_const_2 , _sage_const_0 )]) + text("Hello PDF", (_sage_const_1 , _sage_const_1 ))
a = graphics_array([p, g])

def check(name, write):
    path = os.path.join(d, name)
    result = write(path)
    data = open(path, 'rb').read()
    print(result, data.startswith(b'%PDF-'), data.rstrip().endswith(b'%%EOF'))

check('plot.pdf', p.save)
check('save.pdf', lambda f: save(p, f))
check('small.PDF', lambda f: p.save(f, figsize=_sage_const_4 ))
check('grid.pdf', lambda f: a.save(f, figsize=[_sage_const_8 , _sage_const_3 ]))
check('text.pdf', lambda f: save(g, f, figsize=(_sage_const_5 , _sage_const_3 ), fig_tight=False))

for call in [lambda: p.save(), lambda: save(p), lambda: a.save(),
             lambda: p.save(None), lambda: save(p, os.path.join(d, 'plot.unknown')),
             lambda: p.save(os.path.join(d, 'bad.pdf'), figsize=(_sage_const_4 , _sage_const_0 ))]:
    try:
        call()
    except Exception as e:
        print(type(e).__name__, str(e))

# The colors and opacities that reach the page: a group's alpha, and each
# way to write a color.
import re, zlib

def paints(g):
    path = os.path.join(d, 'paints.pdf')
    g.save(path, axes=False, fig_tight=False)
    data = open(path, 'rb').read()
    text = data
    for m in re.finditer(rb'stream\r?\n(.*?)endstream', data, re.S):
        try:
            text += zlib.decompress(m.group(_sage_const_1 ))
        except zlib.error:
            pass
    colors = set(tuple(round(float(v), _sage_const_2 ) for v in m.groups())
                 for m in re.finditer(rb'(?<![\d.])([\d.]+) ([\d.]+) ([\d.]+) rg\b', text))
    alphas = set(round(float(a), _sage_const_1 ) for a in re.findall(rb'/ca ([\d.]+)', text))
    return sorted(c for c in colors if len(set(c)) > _sage_const_1 ), sorted(a for a in alphas if a < _sage_const_1 )

print(paints(histogram([_sage_const_0 , _sage_const_1 , _sage_const_1 ], bins=_sage_const_2 , color='red', alpha=_sage_const_0p5 ) +
             histogram([_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 , _sage_const_1 , _sage_const_1 ], bins=_sage_const_2 , color='blue', alpha=_sage_const_0p5 )))
print(paints(histogram([_sage_const_0 , _sage_const_1 , _sage_const_1 ], bins=_sage_const_2 , color='red') + histogram([_sage_const_0 , _sage_const_1 ], bins=_sage_const_2 , color='blue')))
print(paints(histogram([[_sage_const_0 , _sage_const_1 , _sage_const_1 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 ]], bins=_sage_const_2 , color=['#f00', '#00f'])))
for c in [['#f00', '#00f'], ['#ff0000', '#0000ff'], ['#F80', 'teal'], [(_sage_const_1 , _sage_const_0 , _sage_const_0 ), (_sage_const_0 , _sage_const_0p5 , _sage_const_1 )]]:
    print(paints(scatter_plot([(_sage_const_1 , _sage_const_1 ), (_sage_const_2 , _sage_const_2 )], facecolor=c, markersize=_sage_const_200 )))
print(paints(scatter_plot([(_sage_const_1 , _sage_const_1 ), (_sage_const_2 , _sage_const_2 )], facecolor='#0f0', alpha=_sage_const_0p3 )))
print(paints(polygon([(_sage_const_0 , _sage_const_0 ), (_sage_const_1 , _sage_const_0 ), (_sage_const_1 , _sage_const_1 )], color='#f00', alpha=_sage_const_0p25 )))
print(paints(circle((_sage_const_0 , _sage_const_0 ), _sage_const_1 , fill=True, facecolor='green', edgecolor='red', alpha=_sage_const_0p75 )))
print(paints(bar_chart([_sage_const_1 , _sage_const_2 , _sage_const_3 ], color='#0ff')))