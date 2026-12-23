# ndarray.__array__(dtype=None, *, copy=None): the array itself, a cast or a copy; copy=False refuses one (NumPy 2's
# rule), and a class that hands __array__ on to an array it holds.
import numpy as np

f = np.arange(6.0).reshape(2, 3)
ARRAYS = dict(i=np.arange(3), f=f, t=f.T, s=f[:, ::2], z=np.array(5), e=np.zeros((0, 2)), b=np.array([True, False]),
              f4=np.arange(3, dtype="f4"), c=np.array([1 + 2j]), u=np.array(["a", "bcd"]), o=np.array([1, None], object))


def show(r, a):
    print("  ", type(r).__name__, r.dtype, r.shape, r.tolist(), r is a, r.flags.c_contiguous)


def t(label, g, a):
    print(label)
    try:
        show(g(), a)
    except Exception as e:
        print("  ", type(e).__name__, str(e).replace("\n", " "))


for name, a in ARRAYS.items():
    for kw in ({}, {"copy": None}, {"copy": False}, {"copy": True}):
        t((name, kw), lambda: a.__array__(**kw), a)
        for d in (None, a.dtype, "f8", int, "f4", object):
            if name == "c" and d in ("f8", int, "f4") or name in "uo" and d in ("f8", int, "f4") and kw.get("copy") is not False:
                continue
            t((name, str(d), kw), lambda: a.__array__(d, **kw), a)
    r = a.__array__(copy=True)
    print("  shares", r is a, r.base is None)
i = ARRAYS["i"]
r = i.__array__()
r[0] = 7
r = i.__array__(copy=True)
r[1] = 9
print(i)
for c in (0, 1, 2, 0.0, [], [0], np.False_, np.True_, "no", ""):
    t(("copy", repr(c)), lambda: i.__array__(copy=c), i)
for call in ('i.__array__(int, False)', 'i.__array__(1, 2, 3)', 'i.__array__(foo=1)', 'i.__array__(dtype=float, dtyp=1)',
             'i.__array__(int, dtype=int)', 'i.__array__(dtype=int, copy=None, x=1)', 'i.__array__("zz")',
             'i.__array__(dtype=float)', 'np.ndarray.__array__(i, float)', 'np.ndarray.__array__(i, copy=True)',
             'i.__array__("zz", copy="no")'):
    t(call, lambda: eval(call), i)


class Holder:
    def __init__(self, a):
        self.a = a

    def __array__(self, dtype=None, copy=None):
        return self.a.__array__(dtype, copy=copy)


h = Holder(i)
for call in ("np.asarray(h)", "np.asarray(h, dtype=float)", "np.array(h)", "np.array(h, dtype='f4')", "np.array([h, h])",
             "np.add(h, 1)", "np.sum(h)", "np.array(h, copy=False)", "np.array(h, dtype=float, copy=False)"):
    print(call)
    try:
        r = eval(call)
        print("  ", type(r).__name__, r.dtype, r.tolist(), r is i)
    except Exception as e:
        print("  ", type(e).__name__, str(e).replace("\n", " "))
r = np.array(h)
r[0] = 100
print(i)
