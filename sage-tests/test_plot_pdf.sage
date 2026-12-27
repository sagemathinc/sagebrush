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
            text += zlib.decompress(m.group(1))
        except zlib.error:
            pass
    colors = set(tuple(round(float(v), 2) for v in m.groups())
                 for m in re.finditer(rb'(?<![\d.])([\d.]+) ([\d.]+) ([\d.]+) rg\b', text))
    alphas = set(round(float(a), 1) for a in re.findall(rb'/ca ([\d.]+)', text))
    return sorted(c for c in colors if len(set(c)) > 1), sorted(a for a in alphas if a < 1)

print(paints(histogram([0, 1, 1], bins=2, color='red', alpha=0.5) +
             histogram([0, 0, 0, 1, 1, 1], bins=2, color='blue', alpha=0.5)))
print(paints(histogram([0, 1, 1], bins=2, color='red') + histogram([0, 1], bins=2, color='blue')))
print(paints(histogram([[0, 1, 1], [0, 0, 1]], bins=2, color=['#f00', '#00f'])))
for c in [['#f00', '#00f'], ['#ff0000', '#0000ff'], ['#F80', 'teal'], [(1, 0, 0), (0, 0.5, 1)]]:
    print(paints(scatter_plot([(1, 1), (2, 2)], facecolor=c, markersize=200)))
print(paints(scatter_plot([(1, 1), (2, 2)], facecolor='#0f0', alpha=0.3)))
print(paints(polygon([(0, 0), (1, 0), (1, 1)], color='#f00', alpha=0.25)))
print(paints(circle((0, 0), 1, fill=True, facecolor='green', edgecolor='red', alpha=0.75)))
print(paints(bar_chart([1, 2, 3], color='#0ff')))
