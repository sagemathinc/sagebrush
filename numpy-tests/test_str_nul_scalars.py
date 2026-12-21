# np.str_ scalars with trailing NULs, as NumPy's: the str itself keeps them (its length, hash, == and
# str methods), while what NumPy reads back from the scalar's UCS4 buffer drops them (str(), repr(),
# format(), item(), np.str_() of it, a pickle, a subclass's truth, an array made of it); and the
# places where the two meet: dict and set keys, dict views, object-array comparisons, comparison
# ufuncs, bytes-like comparisons through the buffer, and **kwargs keys.
import copy
import pickle

import numpy as np

n = 0


def t(f):
    global n
    n += 1
    try:
        r = f()
        print("%03d" % n, repr(r))
    except Exception as e:
        print("%03d ERR %s: %s" % (n, type(e).__name__, e))


x = np.str_("\0")
y = np.str_("ab\0\0")
z = np.str_("a\0b")


class K(str):
    # (declines ==, so a comparison with it is the other operand's reflected one; str's hash)
    def __eq__(self, other):
        return NotImplemented

    __hash__ = str.__hash__


class S(np.str_):
    pass


def kw(**d):
    return d


# the str itself: its length, hash and == keep the NULs
t(lambda: (len(x), len(y), len(z), str.__len__(x)))
t(lambda: (x == "\0", x == "", "\0" == x, x != "", y == "ab\0\0", y == "ab"))
t(lambda: (hash(x) == hash("\0"), hash(y) == hash("ab\0\0"), hash(y) == hash("ab")))
t(lambda: (x < "a", y > "ab", x + "a", len(x + ""), type(x + "").__name__, len("".join([x]))))
t(lambda: (len(x.upper()), type(x.upper()).__name__, len(x[0:]), len(y.rstrip("\0"))))
t(lambda: (x.dtype, y.dtype, x.itemsize, y.itemsize, x.nbytes))

# what NumPy reads from the buffer: trailing NULs dropped, embedded ones kept
t(lambda: (str(x), len(str(x)), str(y), str(z), len(str(z))))
t(lambda: (repr(x), repr(y), repr(z)))
t(lambda: (len(f"{x}"), len("%s" % x), len(format(x)), format(y, ">4"), "|%5s|" % y, len("{}".format(y))))
# (a spec formats the str itself, NULs too; the scalar back when nothing changed)
t(lambda: [(format(v, s), type(format(v, s)).__name__) for v in (np.str_("a\0"), y) for s in ("", ">4", "s", ".2", ">6", "^5")])
t(lambda: (x.item(), len(x.item()), y.item(), x.tolist(), z.item()))
t(lambda: (len(np.str_(x)), np.str_(y), len(np.str_(y)), type(np.str_(x)).__name__, np.str_(x) is x))
t(lambda: (len(np.str_("a\0")), len(np.str_(np.str_("a\0"))), len(np.str_("\0a")), len(str(np.str_("\0a")))))
t(lambda: ({np.str_(x): 7}.get(""), {np.str_(x): 7}.get("\0"), (len(np.str_(x)), {np.str_(x): 7}.get(""))))
t(lambda: (len(np.array(x).item()), np.array(x).dtype, len(np.array([y])[0]), np.array([y]).dtype))

# truth: the exact type's is the str's length; a subclass's is the buffer's (all NULs: False)
t(lambda: (bool(x), bool(np.str_("")), bool(np.str_("\0\0")), bool(y)))
t(lambda: [bool(S(v)) for v in ["\0", " ", "\0a", "a\0", "", "\t", "\0\0"]])
t(lambda: (len(S("\0")), S("\0") == "\0", repr(S("a\0")), str(S("a\0")), len(S(x)), type(S(x)).__name__, bool(S(x))))

# dict and set keys: x is the key of "\0", not of ""
t(lambda: ({x: 1}.get(""), {x: 1}.get("\0"), {"": 1}.get(x), {"\0": 1}.get(x), x in {""}, x in {"\0"}))
t(lambda: (len({x: 1, "\0": 2}), len({x, ""}), len({x, "\0"}), len({y, "ab"}), len({y, "ab\0\0"})))
t(lambda: (sorted({x: 1, "": 2}.values()), {x: 1, "\0": 2}[x]))

# a str subclass key whose __eq__ declines: found by x and by its str through the reflected ==
k = K("\0")
t(lambda: (k == x, x == k, hash(k) == hash(x), k == "\0"))
t(lambda: ({k: 1}.get(x), {k: 1}.get("\0"), {k: 1}.get(""), x in {k: 1}, "\0" in {k: 1}, x in {k}))
t(lambda: (len({k: 1}.items() ^ {x: 1}.items()), len({x: 1}.items() ^ {k: 1}.items()), len({k: 1}.items() ^ {x: 2}.items())))
t(lambda: (len({k: 1}.keys() ^ {x: 1}.keys()), len({k: 1}.keys() & {x}), len({k: 1}.keys() - {x}), len({x} - {k: 1}.keys())))
t(lambda: (len({k: 1}.items() & {x: 1}.items()), len({k: 1}.items() - {(x, 1)}), len({(k, 1)} ^ {x: 1}.items())))


def store():
    d = {k: 1}
    d["\0"] = 2
    d[x] = 3
    return len(d), type(next(iter(d))).__name__, d[k]


t(store)


def delete():
    d = {k: 1, "a": 2}
    del d[x]
    e = {K("b"): 1}
    del e["b"]
    return sorted(d), len(e)


t(delete)
t(lambda: ({K("ab"): 1}.get(y), {K("ab\0\0"): 1}.get(y), {K("ab"): 1}.get("ab")))

# pickle and copy: the pickle remakes the scalar from its buffer (an exact np.str_, NULs dropped)
t(lambda: (len(pickle.loads(pickle.dumps(x))), type(pickle.loads(pickle.dumps(x))).__name__))
t(lambda: [len(pickle.loads(pickle.dumps(x, p))) for p in range(6)])
t(lambda: (pickle.loads(pickle.dumps(y)), pickle.loads(pickle.dumps(z)), len(pickle.loads(pickle.dumps(z)))))
t(lambda: (pickle.loads(pickle.dumps({x: 7})).get(x), pickle.loads(pickle.dumps({x: 7})).get(""), [len(q) for q in pickle.loads(pickle.dumps({x: 7}))]))
t(lambda: (type(pickle.loads(pickle.dumps(S("a\0")))).__name__, len(pickle.loads(pickle.dumps(S("a\0"))))))
t(lambda: (copy.copy(x) is x, copy.deepcopy(x) is x, len(copy.copy(y)), len(copy.deepcopy([x])[0])))

# object arrays: the operand is NumPy's array of it, so its trailing NULs are dropped; the elements are kept
o = np.array([""], dtype=object)
o2 = np.array(["\0", "a"], dtype=object)
o3 = np.array([x], dtype=object)
t(lambda: ((o == x).tolist(), (x == o).tolist(), (o != x).tolist(), (o == "\0").tolist(), ("\0" == o).tolist()))
t(lambda: ((o == [x]).tolist(), (o == ["\0"]).tolist(), np.equal(o, x).tolist(), np.equal(x, o).tolist()))
t(lambda: ((o2 == x).tolist(), (o2 == "").tolist(), (o2 == np.str_("a\0")).tolist(), (o2 < np.str_("a\0")).tolist()))
t(lambda: (len(o3[0]), (o3 == x).tolist(), (o3 == "").tolist(), (o3 == "\0").tolist()))
t(lambda: ((np.array(["a\0b"], dtype=object) == "a\0b").tolist(), (np.array(["a\0b"], dtype=object) == np.str_("a\0b\0")).tolist()))
t(lambda: ((np.array(["", "b"], dtype=object) == ["\0", "b\0"]).tolist(), (np.array(["a", 1], dtype=object) == ["a", 1]).tolist()))
t(lambda: (np.array([1, 2], dtype=object) == [1, 2.5]).tolist())

# string arrays and the comparison ufuncs on string scalars
t(lambda: ((np.array([""]) == x).tolist(), (np.array(["ab"]) == y).tolist(), (np.array(["\0"]) == "").tolist()))
t(lambda: (np.equal(x, ""), np.equal(x, "\0"), np.not_equal(x, ""), np.equal("a", np.str_("a\0"))))
t(lambda: (np.equal("ab", "ab"), np.less(x, "a"), np.greater_equal(y, "ab"), np.less(np.str_("a\0"), "a")))


def no_loop():
    try:
        np.equal(x, 1)
    except TypeError:
        return "TypeError"


t(no_loop)

# bytes-like comparisons: a bytearray compares with the scalar's UCS4 buffer (its NULs too)
t(lambda: (x == bytearray(4), bytearray(4) == x, x != bytearray(4), x == bytearray(1), x == bytearray(8)))
t(lambda: (x == bytes(4), x == b"", x == memoryview(bytearray(4)), x == bytearray(b"a\0\0\0")))
t(lambda: (np.str_("a") == bytearray(b"a\0\0\0"), np.str_("a") != bytearray(b"a"), np.str_("ab") == bytearray(b"a\0\0\0b\0\0\0")))
t(lambda: (bytearray(4) == np.str_("\0\0"), bytearray(8) == np.str_("\0\0"), bytearray(8) == y[:2]))
t(lambda: (x < bytearray(4), x <= bytearray(4), bytearray(4) >= x, x > bytearray(b"\1\0\0\0")))
t(lambda: (memoryview(x).nbytes, memoryview(y).nbytes, memoryview(np.str_("")).nbytes, memoryview(np.str_("a")).tobytes()))
t(lambda: (memoryview(x).readonly, bytes(memoryview(np.str_("a")))))

# **kwargs: the key the call was given, the np.str_ itself
d = kw(**{x: 7})
t(lambda: (type(next(iter(d))).__name__, next(iter(d)) is x, d[x], d.get("")))
d2 = kw(**{np.str_("a"): 1, "b": 2})
t(lambda: ([type(q).__name__ for q in d2], d2))
t(lambda: kw(**{"a": 1}, **{np.str_("a"): 2}))

# (review round: the cases below)


def te(f):
    # (the exception's type alone, where the messages are another's: NumPy's UFuncTypeError is a TypeError)
    global n
    n += 1
    try:
        print("%03d" % n, repr(f()))
    except Exception as e:
        print("%03d ERR %s" % (n, [c.__name__ for c in type(e).__mro__ if c.__module__ == "builtins"][0]))


# object comparisons: the operand's shape discovered first (a ragged range never made into a list), then any
# string among its elements makes NumPy's string array of them, cast to object
t(lambda: np.empty(1, dtype=object) == [range(8_000_000), ""])
t(lambda: (np.empty(2, dtype=object) == ["", range(2)]).tolist())
t(lambda: (np.array(["1", ""], dtype=object) == [1, np.str_("\0")]).tolist())
t(lambda: (np.array(["", "ab"], dtype=object) == [np.str_("\0"), b"ab"]).tolist())
t(lambda: ((np.array(["", 1], dtype=object) == [np.str_("\0"), 1]).tolist(), (np.array([1, ""], dtype=object) == [1, "\0"]).tolist()))
t(lambda: ((np.array(["", ""], dtype=object) == [None, "\0"]).tolist(), (np.array([["", 1]], dtype=object) == [[np.str_("\0"), 1]]).tolist()))
t(lambda: ((np.array(["True", ""], dtype=object) == [True, "\0"]).tolist(), (np.array([1, 2], dtype=object) == [1, "2"]).tolist()))
t(lambda: ((np.array(["a", "b"], dtype=object) == ("a", np.str_("b\0"))).tolist(), (np.array([["a"], [1]], dtype=object) == [[1], ["a"]]).tolist()))


# a string subclass's text is its str(), cut to its length (NumPy's setitem of it)
class TX(np.str_):
    def __str__(self):
        return "xy"


class TX3(np.str_):
    def __str__(self):
        return "xyz"


class UX(str):
    def __str__(self):
        return "xy"


t(lambda: ((np.array(["a"], dtype=object) == TX("a\0")).tolist(), np.equal(np.array(["a"], dtype=object), TX("a\0")).tolist()))
t(lambda: ((np.array(["xy"], dtype=object) == TX("a\0")).tolist(), (np.array(["xy"], dtype=object) == [TX("a\0")]).tolist()))
t(lambda: (np.equal(TX("a\0"), "a"), np.equal(TX("a\0"), "xy"), np.equal(TX3("a"), "x"), np.equal(UX("a"), "xy")))
t(lambda: ((np.array(["xy"]) == TX("a\0")).tolist(), (np.array(["a"]) == TX("a\0")).tolist(), (np.array(["x"], dtype=object) == TX3("a")).tolist()))
t(lambda: ((np.array(["a"], dtype=object) == UX("a")).tolist(), (np.array(["xy", 1], dtype=object) == [UX("a"), 1]).tolist()))
t(lambda: (np.asarray(TX("a\0")).item(), str(np.asarray(TX3("a")).dtype), np.asarray([UX("a")]).tolist()))
t(lambda: (np.asarray(["a", b"ab"]).tolist(), str(np.asarray(["a", b"ab"]).dtype)))
t(lambda: np.asarray(["a", b"\xff"]))

# format: the result's type as str.__format__'s (an empty result a str), an empty spec by its length
t(lambda: [type(format(np.str_(v), s)).__name__ for v in ("", "a", "a\0") for s in ("", "s", ">1", ".5")])


class Spec(str):
    def __eq__(self, other):
        return True

    __hash__ = str.__hash__


t(lambda: (format(np.str_("a\0"), Spec(">4")), format(np.str_("a\0"), Spec(""))))
t(lambda: np.str_("a").__format__(5))

# comparison ufuncs of a string scalar against objects: NumPy's object loop
x2 = np.str_("a\0")
t(lambda: (np.equal(x2, None), np.not_equal(x2, None), np.equal(None, x2), np.equal(x2, object())))
t(lambda: (np.equal(x2, [None, "a"]).tolist(), np.equal(x2, [1, "a"]).tolist()))
t(lambda: np.less(x2, None))
t(lambda: np.less(None, x2))
te(lambda: np.equal(x2, 1))
te(lambda: np.equal(x2, 1.5))
te(lambda: np.equal(x2, b"a"))
t(lambda: (np.equal(np.array(["a"]), None).tolist(), (np.array(["a"]) == None).tolist()))
t(lambda: (np.equal(np.array(["a"]), [None, "a"]).tolist(), np.equal([None, "a"], np.array(["a"])).tolist()))

# truth: bool() of the exact type is the str's; its __bool__, and a subclass's truth, the buffer's
t(lambda: (bool(x), x.__bool__(), np.str_("").__bool__(), np.str_("a").__bool__(), getattr(x, "__bool__")()))


class SB(np.str_):
    def __bool__(self):
        return True


t(lambda: (bool(S("\0")), S("\0").__bool__(), bool(SB("\0")), SB("\0").__bool__()))
te(lambda: x.no_such_attribute)

# the scalar's buffer: the request's flags as NumPy's (read-only; an index-sized int a C int holds)
for fl in (1, "flags", 0x11d, -1, 2**70, -2**70, 2**63, 2**31, -2**31 - 1, 2**31 - 1, 1.0, True, None):
    t(lambda: np.str_("a\0").__buffer__(fl))
for fl in (0, 0x11c, -2, 2, -2**31, np.int64(0)):
    t(lambda: np.str_("a\0").__buffer__(fl).tobytes())
te(lambda: np.str_("a").__buffer__())


# memoryview of a Python-level exporter: its __release_buffer__ called when the last view of its buffer is
# released, with the view __buffer__ gave
class EX:
    def __init__(self, data=b"x"):
        self.active = 0
        self.log = []
        self.data = data

    def __buffer__(self, flags):
        self.active += 1
        self.v = memoryview(self.data)
        return self.v

    def __release_buffer__(self, view):
        self.active -= 1
        self.log.append(view is self.v)


def mv1():
    e = EX()
    for _ in range(3):
        with memoryview(e):
            pass
    return e.active, e.log


def mv2():
    e = EX(b"xyz")
    m = memoryview(e)
    s = m[1:]
    m.release()
    a1 = e.active
    s2 = s.tobytes()
    s.release()
    return a1, s2, e.active, e.log


def mv3():
    e = EX(b"xyz")
    m = memoryview(e)
    m2 = memoryview(m)
    c = m.cast("B")
    r = m.toreadonly()
    m.release()
    m.release()
    a = [e.active]
    for v in (m2, c, r):
        v.release()
        a.append(e.active)
    return a, e.log


def mv4():
    e = EX(b"xyz")
    m = memoryview(e)
    m2 = memoryview(e)
    m.release()
    a1 = e.active
    v = e.v
    m2.__exit__(None, None, None)
    m2.__exit__(None, None, None)
    return a1, e.active, v.tobytes()


def mv5():
    class R:
        def __buffer__(self, f):
            return memoryview(b"ab")

        def __release_buffer__(self, v):
            raise ValueError("boom")

    m = memoryview(R())
    b = m.tobytes()
    m.release()
    return b


for f in (mv1, mv2, mv3, mv4):
    t(f)
t(mv5)


# a bytes, bytearray or array subclass's own __buffer__ is its buffer
class BX(bytes):
    def __buffer__(self, flags):
        return memoryview(b"other")


class BAX(bytearray):
    def __buffer__(self, flags):
        return memoryview(b"other")


class B2X(bytes):
    pass


class B4X(bytes):
    def __buffer__(self, flags):
        return b"nope"


t(lambda: (memoryview(BX(b"base")).tobytes(), bytes(memoryview(BX(b"base"))), memoryview(BAX(b"base")).tobytes()))
t(lambda: memoryview(B2X(b"base")).tobytes())
t(lambda: memoryview(B4X(b"base")))


# an object array among an object operation's data, a row of one or a 0-d one, makes NumPy's discovered
# dtype object: its elements stay as they are, never str of them as a string among plain data makes them
def tl(r):
    return (r.dtype.str, r.tolist())


oa = np.array([[1, "x"], [2, "y"]], dtype=object)
orow = oa[0]
ob = np.array([1, "a", b"b", None], dtype=object)
oc = np.array([1, "x"], dtype=object)
o1 = np.array(1, dtype=object)
ox = np.array("x", dtype=object)
for f in (
    lambda: np.concatenate((oa, [orow])),
    lambda: oa == [orow],
    lambda: oa != [orow],
    lambda: [orow] == oa,
    lambda: np.equal(oa, [orow]),
    lambda: np.concatenate((oa, [oa[1], oa[0]])),
    lambda: np.concatenate((oa, [orow]), axis=None),
    lambda: np.concatenate((oa, [[1, "x"]])),
    lambda: oa == [[1, "x"]],
    lambda: np.concatenate((oa, [orow.astype(str)])),
    lambda: oa == [np.array(["1", "x"])],
    lambda: np.stack((orow, [orow[0], "z"])),
    lambda: np.where([True, False], oc, [orow]),
    lambda: np.where([False, True], oc, [oc[0], "q"]),
    lambda: np.full((2, 2), [orow], dtype=object),
    lambda: np.full((2,), [1, "x"], dtype=object),
    lambda: ob == [ob[0], "a", b"b", None],
    lambda: ob == [ob],
    lambda: ob == list(ob),
    lambda: np.concatenate((ob, [1, "a", b"b", None])),
    lambda: ob[:2] == [1, "1"],
    lambda: ob[:2] == [np.int64(1), "a"],
    lambda: np.concatenate((ob[:2], [1, "a"])),
    lambda: oc == [o1, "x"],
    lambda: oc == [o1, ox],
    lambda: oc == [np.array(1), "x"],
    lambda: np.concatenate((oc, [o1, "y"])),
    lambda: oc == [[o1], [ox]],
    lambda: np.concatenate((oc[None], [[o1, "y"]])),
    lambda: oc == [[1, "x"], [o1, "x"]],
    lambda: oc == [[1, "x"], orow],
    lambda: oc == [[1, "x"], np.array(["1", "x"])],
    lambda: oc == [(1, "x")],
    lambda: oc == ([1, "x"], [b"1", None]),
    lambda: oc < [[2, "y"]],
    # (a list of an object array's rows is an object array of them, as np.full's list fill reads it)
    lambda: np.asarray([orow]),
    lambda: np.array([orow, orow]),
    lambda: np.array([orow, [3, "z"]]),
):
    t(lambda: tl(f()))


# objects whose __array__ gives an array, in a list: the arrays' shapes kept, an object one (SymPy's Matrix gives a
# 2-D object array) makes an object array of the converted data, never of the objects themselves
class MatLike:
    def __init__(self, rows, obj=True):
        self.rows, self.obj = rows, obj

    def __array__(self, dtype=None, copy=None):
        return np.array(self.rows, dtype=object if self.obj else dtype)


m = MatLike([[1, 2], [3, 4]])
mn = MatLike([[1, 2], [3, 4]], obj=False)
mf = MatLike([1.5, 2.5], obj=False)
for f in (
    lambda: np.asarray([m, m]),
    lambda: np.array([m, m]),
    lambda: np.array([[m], [m]]),
    lambda: np.asarray([m, mn]),
    lambda: np.asarray([mn, m]),
    lambda: np.asarray([mn, mn]),
    lambda: np.array([mf, mf, mf]),
    lambda: np.array([mf, [1, 2]]),
    lambda: np.asarray([orow, m]),
    lambda: np.asarray([m, [[orow[0], 2], [3, 4]]]),
    lambda: np.asarray((orow,)),
    lambda: np.array([[orow]]),
):
    t(lambda: (tl(f()), f().shape, isinstance(f().flat[0], MatLike)))
t(lambda: np.asarray([m, m])[0, 1, 1] is not m)
# the reversed mixed order, and empty object tables in a list: their trailing dimensions kept
oe = oa[:0]
for f in (
    lambda: np.array([[3, "z"], orow]),
    lambda: np.array([["z", 3], orow, orow]),
    lambda: np.array([[3, 4], orow]),
    lambda: np.asarray([oe]),
    lambda: np.asarray([oe, oe]),
    lambda: np.array([[oe]]),
    lambda: np.asarray([np.zeros((0, 3)), np.zeros((0, 3))], dtype=object),
    lambda: np.asarray([oa[:, :0]]),
):
    t(lambda: (tl(f()), f().shape))
t(lambda: np.array([orow, orow], dtype=object).shape)
