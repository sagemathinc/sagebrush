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
# one reading of the dtype, as np.dtype reads it: every spelling of it, an array refused, equal descriptors the same dtype
u8 = np.arange(3, dtype="u8")
q, Q = np.arange(3, dtype="q"), np.arange(3, dtype="Q")


class S(str):
    pass


class Has:
    def __init__(self, d):
        self.dtype = d

    def __repr__(self):
        return "Has(%r)" % (self.dtype,)


class Plain:
    def __repr__(self):
        return "Plain()"


for name, a, specs in (("i", i, ("np.longlong", "'q'", "'l'", "np.ulonglong", "np.dtype('q')")), ("q", q, ("int", "np.int64", "'q'", "np.longlong")),
                       ("u8", u8, ("np.ulonglong", "'Q'", "'L'", "np.longlong")), ("Q", Q, ("np.uint64", "'u8'", "'Q'")),
                       ("i", i, ("np.str_('U2')", "S('U2')", "S('f4')", "b'O'", "b'f4'", "b'U2'", "'U'", "str", "('f4', ())", "Has(np.dtype('f4'))", "Has(np.dtype('U3'))", "Has(np.dtype('O'))",
                                 "Has('f4')", "Has(3)", "Plain()", "3", "np.array([1.0])", "np.array(1.0)", "np.array(['a'])", "np.array([None])", "[1]", "np.float64(2)", "np.complex64(2)", "np.int32(1)", "list")),
                       ("u", ARRAYS["u"], ("'U3'", "'U2'", "'U5'", "str", "np.str_", "b'U3'", "Has(np.dtype('U3'))")),
                       ("o", ARRAYS["o"], ("b'O'", "Has(np.dtype('O'))", "np.object_"))):
    for d in specs:
        for kw in ({}, {"copy": False}, {"copy": True}):
            t((name, d, kw), lambda: a.__array__(eval(d), **kw), a)
        try:
            print("   char", a.__array__(eval(d), copy=True).dtype.char)
        except Exception as e:
            print("   char", type(e).__name__)
for kw in ({}, {"copy": True}):
    ds = iter([np.dtype("f4"), np.dtype("i2"), np.dtype("i1")])
    D = type("D", (), {"dtype": property(lambda self: next(ds))})
    t(("dtype read once", kw), lambda: i.__array__(D(), **kw), i)
    print(next(ds))
# which of two wrong arguments is named
for call in ('copy="no", x=1', '"bad", False', '"bad", copy="no"', '"bad", dtype=int', 'int, dtype="bad"', '"bad", x=1', 'x=1, copy="no"', 'dtype="bad", x=1', 'int, 1, copy=2', 'copy=[], x=1',
             'copy=np.array([1, 2]), x=1', 'copy=np.array([1, 2])', 'int, copy=np.array([True])', 'None, dtype=None', 'None, None', 'dtype=None, copy=None', 'np.array([1.0]), False'):
    t(call, lambda: eval("i.__array__(%s)" % call), i)
# np.dtype and the constructors refuse an array for a dtype too
for call in ("np.dtype(np.arange(3))", "np.dtype(np.array(1.0))", "np.dtype(np.array(['a']))", "np.array([1, 2], dtype=np.array([1.0]))", "np.zeros(2, np.array([1]))", "np.arange(3, dtype=np.array([1.0]))", "np.ones(2, dtype=np.array(['a']))", "np.asarray(i, dtype=np.array([1.0]))",
             "i.astype(np.array([1.0]))", "np.dtype(np.float64(1))", "np.dtype(np.complex64(1))", "np.dtype(np.str_('f4'))"):
    print(call)
    try:
        print("  ", eval(call))
    except Exception as e:
        print("  ", type(e).__name__, e)
