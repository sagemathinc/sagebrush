# matplotlib's colormap lookup as matplotlib's (the Codex audit B65, items 6 and 11): unsigned and 64-bit indices
# past the table, found above or below it before any cast to an integer (a uint64 of 2**63 is above it, the last
# color, not wrapped to the first); bools; floats scaled in their own dtype (float32 just below 1, 1 itself, -0.0);
# infinities and NaN; alpha as a number or an array of the input's shape, clipped to [0, 1], NaN kept, with bytes,
# and a wrong shape refused; for a list, a segment map, viridis and a map of no colors, then 2**63 in every
# registered colormap; and a ListedColormap's colors read at its first lookup (a list or array changed before it, or
# colors replaced, used so; not after it; a single color filling the table, another number of colors refused);
# complex values; float32 values at bin edges.  test/mpl-oracle.json records what CPython with matplotlib prints
# (test/mpl_oracle_gen.py), which test/mpl-cmap-lookup.test.ts compares Sagebrush's with.
import numpy as np
import matplotlib
from matplotlib.colors import ListedColormap, LinearSegmentedColormap


def show(label, f):
    try:
        r = f()
        a = np.asarray(r)
        print(label, type(r).__name__, a.dtype, list(a.shape), np.round(a.astype(float), 6).tolist())
    except Exception as e:
        print(label, type(e).__name__, e)


C = ListedColormap(['red', 'blue'])
V = matplotlib.colormaps['viridis']
S = LinearSegmentedColormap.from_list('s', ['red', 'green', 'blue'], N=3)
E = ListedColormap(['red', 'blue']).resampled(0)

for name, cm in (("listed", C), ("viridis", V), ("segment", S)):
    show(name + " uint64 2**63", lambda: cm(np.array([2**63], dtype=np.uint64)))
    show(name + " uint64 near the top", lambda: cm(np.array([2**64 - 2**11, 0, 1], dtype=np.uint64)))
    show(name + " uint32", lambda: cm(np.array([2**32 - 1, 1], dtype=np.uint32)))
    show(name + " uint8 scalar", lambda: cm(np.uint8(200)))
    show(name + " int64 extremes", lambda: cm(np.array([-2**63, 2**62 + 2**10, -1], dtype=np.int64)))
    show(name + " bool", lambda: cm(np.array([True, False])))
    show(name + " float32 edge", lambda: cm(np.array([np.float32(1) - np.float32(2**-24), 1.0, 0.5, -0.0], dtype=np.float32)))
    show(name + " inf", lambda: cm([np.inf, -np.inf, np.nan, 1e300]))
    show(name + " alpha array", lambda: cm([0., 1.], alpha=[.1, .9]))
    show(name + " alpha array clipped", lambda: cm([0., 1., np.nan], alpha=[-1, 2, .5]))
    show(name + " alpha nan", lambda: cm(0., alpha=float('nan')))
    show(name + " alpha array nan", lambda: cm([0., 1.], alpha=[np.nan, .3]))
    show(name + " alpha bytes", lambda: cm([0., 1.], alpha=[.5, .9], bytes=True))
    show(name + " alpha bytes scalar", lambda: cm([0., np.nan], alpha=.5, bytes=True))
    show(name + " alpha shape", lambda: cm([0., 1.], alpha=[.1, .2, .3]))
    show(name + " alpha 2d", lambda: cm([[0., 1.], [.5, .2]], alpha=[[.1, .2], [.3, .4]]))
    show(name + " alpha scalar nan input", lambda: cm(np.nan, alpha=.5))
    show(name + " alpha int input", lambda: cm(np.array([0, 1, 5]), alpha=np.array([.2, .4, .6])))
show("empty uint64", lambda: E(np.array([2**63, 0], dtype=np.uint64)))
show("empty floats alpha", lambda: E([0., 1., np.nan, np.inf], alpha=[.1, .2, .3, .4]))
show("empty alpha nan", lambda: E(0.5, alpha=float('nan')))

top = [name for name in sorted(matplotlib.colormaps)
       if not np.array_equal(matplotlib.colormaps[name](np.array([2**63], dtype=np.uint64)),
                             matplotlib.colormaps[name](np.array([1.0])))]
print("registered colormaps", len(matplotlib.colormaps) > 150, "2**63 not their last color:", top)


# a ListedColormap's colors read at its first lookup
def t(c): return tuple(round(float(v), 4) for v in c)
def a():
    src = ['red']; m = ListedColormap(src); src[0] = 'blue'; return t(m(0))
show("list changed", a)
def b():
    src = ['red', 'blue']; m = ListedColormap(src); m(0); src[0] = 'green'; return t(m(0))
show("changed after first use", b)
def c():
    arr = np.array([[1.0, 0, 0, 1], [0, 0, 1, 1]]); m = ListedColormap(arr); arr[0] = (0, 1, 0, 1); return t(m(0))
show("array changed", c)
def d():
    m = ListedColormap(['red', 'blue']); m.colors = ['green', 'blue']; return t(m(0))
show("colors replaced", d)
def e():
    src = ['red', 'blue']; m = ListedColormap(src, N=3); src[0] = 'green'; return t(m(0)) + (m.N,)
show("N given then changed", e)
def f():
    m = ListedColormap('rb'); return t(m(0)) + (m.N,)
show("string", f)
def g():
    src = ['red', 'blue']; m = ListedColormap(src); src[1] = 'notacolor'; return t(m(0))
show("bad color later", g)


# the colors read at the first lookup into the table of N colors the map was made with; complex values
def replaced_by_string():
    m = ListedColormap(['red', 'blue']); m.colors = 'green'; return m([0, 1], bytes=True)
show("colors replaced by a string", replaced_by_string)
def grown():
    src = ['red', 'blue']; m = ListedColormap(src); src.append('green'); return m(2, bytes=True)
show("list grown", grown)
def shrunk():
    src = ['red', 'blue', 'green']; m = ListedColormap(src); src.pop(); return m(1, bytes=True)
show("list shrunk", shrunk)
def replaced_by_one():
    m = ListedColormap(['red', 'blue']); m.colors = ['green']; return m([0, 1], bytes=True)
show("colors replaced by one", replaced_by_one)
class Late:
    def __init__(self):
        self.ok = False
    def __len__(self):
        return 2
    def __iter__(self):
        if not self.ok:
            raise ValueError("read too soon")
        return iter(["red", "blue"])
def late():
    s = Late(); m = ListedColormap(s); s.ok = True; return m(1, bytes=True)
show("sized sequence read late", late)
show("complex", lambda: ListedColormap(['red', 'blue'])(np.array([0, 1, complex(0, np.nan)], dtype=np.complex128)))
show("complex floats", lambda: ListedColormap(['red', 'blue'])(np.array([0.2, 0.9, 1.5, -1, complex(0.5, 1)], dtype=np.complex128)))
show("complex scalar", lambda: ListedColormap(['red', 'blue'])(np.complex128(1)))
show("float32 bin 5/6 of 6", lambda: ListedColormap(['red', 'blue'] * 3)(np.float32(5 / 6), bytes=True))
show("float32 bins of 3", lambda: ListedColormap(['red', 'blue', 'green'])(np.array([1 / 3, 2 / 3], dtype=np.float32), bytes=True))


# a complex index at N below the table (the "under" color); one RGB(A) tuple or 1-D array as the colors; 'none'
show("complex 2-1j", lambda: ListedColormap(['red', 'blue'])(np.array([2 - 1j]), bytes=True))
show("complex 2+0j, 2+1j", lambda: ListedColormap(['red', 'blue'])(np.array([2 + 0j, 2 + 1j, 1 - 1j]), bytes=True))
def rgb():
    m = ListedColormap(['red', 'blue']); m.colors = (0.0, 1.0, 0.0); return m([0, 1], bytes=True)
show("rgb tuple", rgb)
def rgba_arr():
    m = ListedColormap(['red', 'blue']); m.colors = np.array([0.0, 0.0, 1.0, 0.5]); return m([0, 1], bytes=True)
show("rgba 1-d array", rgba_arr)
def none():
    m = ListedColormap(['red', 'blue']); m.colors = 'none'; return m([0, 1], bytes=True)
show("none", none)
def one_list():
    m = ListedColormap(['red', 'blue']); m.colors = [(0.0, 1.0, 0.0)]; return m([0, 1], bytes=True)
show("one tuple in a list", one_list)
def names3():
    m = ListedColormap(['red', 'blue', 'green']); m.colors = ('red', 'red', 'blue'); return m([0, 1, 2], bytes=True)
show("three names tuple", names3)


# one color into an empty map; a (color, alpha) pair and a boolean RGB as the colors; a list of two no pair
def empty_one():
    m = ListedColormap(['red', 'blue']).resampled(0); m.colors = 'green'; return m([0, 1], bytes=True)
show("one color, empty map", empty_one)
def pair():
    m = ListedColormap(['red', 'blue']); m.colors = ('red', 0.5); return m([0, 1], bytes=True)
show("color-alpha pair", pair)
def bools():
    m = ListedColormap(['red', 'blue']); m.colors = (True, False, False); return m([0, 1], bytes=True)
show("boolean rgb", bools)
def list_pair():
    m = ListedColormap(['red', 'blue']); m.colors = [['red', 0.5]]; return m([0, 1], bytes=True)
show("list of two", list_pair)
# a UserList as one of the colors; a boolean array as the colors
from collections import UserList
show("userlist color", lambda: ListedColormap([UserList([1.0, 0.0, 0.0]), "blue"])([0, 1], bytes=True))
show("boolean array colors", lambda: ListedColormap(np.array([True, False, False], dtype=bool))([0, 1], bytes=True))
# an empty boolean palette (no colors); a boolean matrix refused with its first row
show("empty boolean palette", lambda: ListedColormap(np.empty(0, dtype=bool))([0, 1], bytes=True))
show("boolean matrix colors", lambda: ListedColormap(np.array([[True, False, False], [False, False, True]], dtype=bool))([0, 1], bytes=True))
# boolean palettes with rows of another length: the length error
show("boolean one-column palette", lambda: ListedColormap(np.array([[True], [False]], dtype=bool))([0, 1], bytes=True))
show("boolean 2x0 palette", lambda: ListedColormap(np.zeros((2, 0), dtype=bool))([0, 1], bytes=True))
# a boolean palette with a singleton axis: each entry a row of a row, refused naming it
show("boolean 2x1x3 palette", lambda: ListedColormap(np.zeros((2, 1, 3), dtype=bool))([0, 1], bytes=True))
# nested boolean palettes whose entries aren't one row: the length error
show("boolean 2x2x3 palette", lambda: ListedColormap(np.zeros((2, 2, 3), dtype=bool))([0, 1], bytes=True))
show("boolean 2x1x1 palette", lambda: ListedColormap(np.zeros((2, 1, 1), dtype=bool))([0, 1], bytes=True))
