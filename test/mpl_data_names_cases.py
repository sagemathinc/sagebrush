"""data=: each call that takes it in Matplotlib and is here draws what the same call draws with the entries themselves, and
labels it the same; a call without it refuses it.  The .out is Matplotlib 3.11.1's."""
import io
import re
import warnings

import matplotlib

matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np

warnings.simplefilter("ignore")


class Named(list):
    name = "a name"


d = {"x": [1., 2., 3.], "y": [4., 5., 7.], "e": [.1, .2, .3], "s": [10., 40., 90.], "c": [.1, .5, .9], "n": ["A", "B", "C"],
     "l": ["p", "q", "r"], "z": [[1., 2., 3.], [2., 3., 5.], [4., 6., 9.]], "w": [True, False, True], "k": ["r", "g", "b"],
     "v": [1., 2., 2., 3., 5.], "m": Named([3., 1., 2.])}
FLAT = """scatter('x','y') scatter(x='x',y='y') scatter('n','y') scatter('n','n') scatter('x','m') scatter('x','y',marker='D')
scatter('x','y',s='s',c='c') scatter('x','y',c='k') scatter('x','y',color='k') scatter('x','y',facecolors='k')
scatter('x','y',s='s',linewidths='e',edgecolors='k') scatter('x','y',label='q') scatter([1,2],[3,4]) scatter('n','y',c='c',cmap='gray')
plot('x','y') plot('n','y','ro') plot('x','m') step('x','y') semilogx('x','y') semilogy('x','y') loglog('x','y')
bar('x','y') bar('n','y',yerr='e') bar('x','y',width='e',bottom='s',color='k') barh('n','x') barh('x','y',xerr='e',left='s')
hist('v') hist('v',weights='v') hist('m') pie('y',labels='l') pie(x='y',explode='e',colors='k')
errorbar('x','y') errorbar('x','y',yerr='e',xerr='e') errorbar('x','m','e') errorbar(x='x',y='y',yerr='e',fmt='o')
fill_between('x','y') fill_between('x','y','e',where='w') fill_between(x='x',y1='y',label='h') fill('x','y') fill('x','y','r')
fill('x','m') stem('x','y') stem('y') stem('x','y',linefmt='r-') hlines('y',0,'x') hlines('m','x',5,colors='k')
hlines('y',0,1,label='h') vlines('x',0,'y') vlines('m',0,'y',label='h') imshow('z') imshow(X='z',cmap='gray') contourf('z')
contourf('x','x','z') quiver('x','y','e','s') quiver('x','y','e','s','c') quiver('x','y','e','s',color='k')""".split()
SOLID = """scatter('x','y','z1') scatter('x','y') scatter('x','y',zs='z1',s='s',c='c') scatter('x','y','z1',color='k')
scatter([1],[2],[3],c='k0')""".split()
REFUSED = """a.grid() plt.grid() a.legend() a.text(0,0,'x') a.annotate('x',(0,0)) a.axhline(1) a.axvline(1) a.arrow(0,0,1,1)
a.table([['x']]) a.set_title('x') plt.xlabel('x') b.plot_surface(z,z,z) b.plot_wireframe(z,z,z) a.scatter('zz','y')
a.fill('x','y','x','y') plt.plot('x','y','x','y')""".split()
d["z1"], d["k0"] = [1., 3., 2.], "green"


def draw(call, way, solid):
    plt.close("all")
    a = plt.figure().add_subplot(**({"projection": "3d"} if solid else {}))
    eval(way + call, {"a": a, "plt": plt, "d": d})
    out = io.BytesIO()
    plt.savefig(out, dpi=50)
    return out.getvalue(), [t.get_text() for t in a.legend().get_texts()], np.round(a.get_xlim(), 2).tolist(), np.round(a.get_ylim(), 2).tolist()


for solid, calls, ways in ((False, FLAT, ("a.", "plt.")), (True, SOLID, ("a.",))):
    for call in calls:
        for way in ways:
            got = draw(call[:-1] + ",data=d)", way, solid)
            given = draw(re.sub(r"'(\w+)'", lambda m: "d[%r]" % m[1] if m[1] in d else m[0], call), way, solid)
            print(way + call, "as given" if got[0] == given[0] else "ANOTHER PICTURE", *got[1:])
for call in REFUSED:
    plt.close("all")
    f = plt.figure()
    a, b, z = f.add_subplot(121), f.add_subplot(122, projection="3d"), np.array(d["z"])
    plt.sca(a)
    try:
        eval(call[:-1] + ("," if call[-2] != "(" else "") + "data=d)")
        print(call, "DRAWN")
    except Exception:
        print(call, "refused")
