# An array's iterator reads a[i] when it is asked for, so a loop sees what it has written since: NumPy arrays of every
# kind, and Python's own array.array and memoryview.
import array
import numpy as np


def t(label, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__, str(e)
    print(label, r)


def primes(flags):
    n = 0
    for p, flag in enumerate(flags):
        if flag:
            n += 1
            flags[p * p::p] = 0
    return n


def primes_one_by_one(flags):
    n = 0
    for p, flag in enumerate(flags):
        if p >= 2 and flag:
            n += 1
            for j in range(p * p, len(flags), p):
                flags[j] = 0
    return n


for size in (20, 1001):
    for d in (np.int8, np.int32, np.int64, np.uint64, bool, np.float32, float, complex, object):
        flags = np.ones(size, dtype=d)
        flags[:2] = 0
        print(size, d.__name__, primes(flags.copy()), primes_one_by_one(flags))


def later(a, change, first=1):
    it = iter(a)
    out = [next(it) for _ in range(first)]
    change(a)
    return out + list(it)


def fill(v):
    def change(a):
        a[...] = v
    return change


KINDS = {"int": np.arange(4), "float": np.arange(4.0), "reversed": np.arange(4)[::-1], "every second": np.arange(8)[1::2], "complex": np.arange(4) * 1j,
         "bool": np.zeros(4, bool), "uint8": np.arange(4, dtype="u1"), "float32": np.arange(4, dtype="f4")}
for name, a in KINDS.items():
    t(name, lambda: later(a.copy(), fill(7)))
    v = a[:]
    t((name, "a view"), lambda: later(v, lambda _: a.__setitem__(2, 1)))
t("object", lambda: later(np.array([1, [2], None, "x"], dtype=object), lambda a: a.__setitem__(slice(1, 3), 5)))
t("text", lambda: later(np.array(["a", "b", "c"]), lambda a: a.__setitem__(2, "z")))
t("rows", lambda: [r.tolist() for r in later(np.arange(6).reshape(3, 2), fill(9))])
t("rows of text", lambda: [r.tolist() for r in later(np.array([["a", "b"], ["c", "d"]]), lambda a: a.__setitem__((1, 0), "z"))])
t("rows of objects", lambda: [r.tolist() for r in later(np.array([[1, None], [2, 3]], dtype=object), lambda a: a.__setitem__((1, 0), "z"))])

m = np.zeros((3, 2))
for i, row in enumerate(m):
    m += 1
    row += i
print("rows written", m.tolist())

a = np.arange(5)
out = []
for x in a:
    out.append(int(x))
    a[-1] += x
print("a sum in the last", out)
a = np.arange(4)
z = zip(a, a[::-1])
next(z)
a[:] = 7
print("zip", [(int(p), int(q)) for p, q in z])
a = np.arange(4)
m = map(int, a)
next(m)
a[:] = 7
print("map", list(m))
a = np.arange(4)
g = (int(x) for x in a)
next(g)
a[:] = 5
print("generator", list(g))
a = np.arange(4)
print("comprehension", [int(x) for x in a if not a.__setitem__(3, 9)])
a = np.arange(4)
f = filter(None, a)
print("filter", int(next(f)), a.__setitem__(slice(None), 0), list(f))


def delegate(x):
    yield from x


a = np.arange(4)
g = delegate(a)
next(g)
a[:] = 3
print("yield from", [int(x) for x in g])
a = np.arange(4)
print("reversed", [int(x) for x in reversed(a) if a.__setitem__(0, 8) is None])
a = np.arange(3)
print("ndenumerate", [(i, int(x)) for i, x in np.ndenumerate(a) if a.__setitem__(2, 8) is None])

it = iter(np.arange(2))
print(type(it).__name__, iter(it) is it, [int(x) for x in it], list(it), next(it, "end"))
t("0-d", lambda: iter(np.array(3)))
t("empty", lambda: (list(np.zeros(0)), [r.shape for r in np.zeros((2, 0))], list(np.zeros((0, 3)))))
print([type(x).__name__ for a in KINDS.values() for x in list(a)[:1]])
x, *y = np.arange(3)
print(int(x), [int(v) for v in y], int(sum(np.arange(5))), float(max(np.arange(3.0))), 2 in np.arange(3), sorted(np.array([2, 1]))[0] == 1)

for make in (lambda: array.array("i", [1, 2, 3, 4]), lambda: array.array("d", [1, 2, 3, 4]), lambda: memoryview(bytearray(b"\1\2\3\4")),
             lambda: memoryview(bytearray(b"\1\2\3\4"))[::-1], lambda: memoryview(array.array("h", [1, 2, 3, 4]))):
    a = make()
    out = []
    for i, x in enumerate(a):
        out.append(x)
        if i == 0:
            a[-1] = 9
            a[1] = 8
    print(type(a).__name__, type(iter(a)), type(iter(a)).__module__, out)
a = array.array("i", [1, 2])
out = []
for x in a:
    out.append(x)
    if len(out) < 5:
        a.append(x + 10)
print("array grows", out)
it = iter(a)
list(it)
a.append(5)
print("at its end for good", list(it))
it = iter(a)
next(it)
del a[1:]
print("array cut", list(it))
b = bytearray(b"abc")
v = memoryview(b)
it = iter(v)
next(it)
v.release()
t("released", lambda: next(it))
t("released again", lambda: (next(it, "end")))
t("released", lambda: iter(v))
for grow in ("a.extend(a)", "a += a", "a[1:1] = a", "a.extend(iter(list(a)))", "a.extend(x for x in range(2))", "a.extend(array.array('d', [1]))"):
    a = array.array("i", [1, 2])
    try:
        exec(grow)
    except TypeError as e:
        print(e)
    print(grow, a)
