# A plot's file name: one without an extension never replaces the file of
# that name (Sage writes report.sobj), and one that is no path is a TypeError.
import os, tempfile
d = tempfile.mkdtemp()
p = plot(sin, (0, 1))
a = graphics_array([p, p])
s = sphere()

def kept(what, write, name):
    path = os.path.join(d, name)
    with open(path, 'w') as f:
        f.write('my notes')
    try:
        write(path)
    except Exception:
        pass
    print(what, name, open(path, 'rb').read() == b'my notes')

for name in ['report', '.pdf', '.svg', 'v1.2/report']:
    os.makedirs(os.path.dirname(os.path.join(d, name)), exist_ok=True)
    kept('plot', p.save, name)
    kept('save', lambda f: save(p, f), name)
    kept('array', a.save, name)
    kept('sphere', s.save, name)

os.chdir(d)
for call in [lambda: p.save(45454), lambda: save(p, 45454), lambda: a.save(45454), lambda: s.save(45454)]:
    try:
        call()
    except Exception as e:
        print(type(e).__name__)
for call in [lambda: p.save(None), lambda: p.save(b'x.svg'), lambda: p.save('x.')]:
    try:
        call()
    except Exception as e:
        print(type(e).__name__, str(e))
print(os.path.exists('45454'))

from pathlib import Path
p.save(Path('x.SVG')); p.save('v1.2/x.svg')
print(os.path.exists('x.SVG'), os.path.exists('v1.2/x.svg'))
