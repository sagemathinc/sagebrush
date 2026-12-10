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
