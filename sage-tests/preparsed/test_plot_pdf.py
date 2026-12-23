# Generated from ../test_plot_pdf.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_8 = Integer(8); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5)# One page per save, including through Sage's top-level save.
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