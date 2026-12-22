# One page per save, including through Sage's top-level save.
import os, tempfile
d = tempfile.mkdtemp()
p = plot(sin, (0, 2*pi))
g = points([(0, 1), (2, 0)]) + text("Hello PDF", (1, 1))
a = graphics_array([p, g])

def check(name, write):
    path = os.path.join(d, name)
    result = write(path)
    data = open(path, 'rb').read()
    print(result, data.startswith(b'%PDF-'), data.rstrip().endswith(b'%%EOF'))

check('plot.pdf', p.save)
check('save.pdf', lambda f: save(p, f))
check('small.PDF', lambda f: p.save(f, figsize=4))
check('grid.pdf', lambda f: a.save(f, figsize=[8, 3]))
check('text.pdf', lambda f: save(g, f, figsize=(5, 3), fig_tight=False))

for call in [lambda: p.save(), lambda: save(p), lambda: a.save(),
             lambda: p.save(None), lambda: save(p, os.path.join(d, 'plot.unknown')),
             lambda: p.save(os.path.join(d, 'bad.pdf'), figsize=(4, 0))]:
    try:
        call()
    except Exception as e:
        print(type(e).__name__, str(e))
