# Compiled patterns, ranges, slices and the iterators of lists and tuples through copy and pickle, all protocols; the output
# is CPython 3.14's (test/pickle_objects.out), compared by test/pickle-objects.test.ts
import copy, itertools, pickle, re

def left(x):
    return type(x).__name__ + " " + repr(list(itertools.islice(x, 9))) if hasattr(x, "__next__") else repr(x)

def after(it, n):
    for _ in range(n):
        next(it)
    return it

def row(name, make):
    out = []
    for how in [copy.copy, copy.deepcopy] + [lambda x, p=p: pickle.loads(pickle.dumps(x, p)) for p in range(6)]:
        x = make()
        try:
            y = how(x)
            s = left(y) + ("" if left(x) == s_of(make) else " (the first changed)")
        except Exception as e:
            s = type(e).__name__
        out.append(s)
    print(name, "|", out[0] if len(set(out)) == 1 else out)

def s_of(make):
    return left(make())

L = [1, [2], 3]
row("pattern", lambda: re.compile(r"(?P<w>a+)|\d", re.I | re.M))
row("pattern of bytes", lambda: re.compile(rb"(x)|y", re.S))
row("pattern of flags inside", lambda: re.compile(r"(?i)a b # c"))
row("range", lambda: range(3))
row("range far", lambda: range(10**20, 5, -3))
row("range empty", lambda: range(5, 2, 7))
row("slice", lambda: slice(1, None, 2))
row("slice of a list", lambda: slice([1], "a"))
row("list iterator", lambda: iter(L))
row("list iterator, one taken", lambda: after(iter(L), 1))
row("list iterator, all taken", lambda: after(iter(L), 3))
row("tuple iterator, one taken", lambda: after(iter((1, "b", 3)), 1))
row("empty tuple's", lambda: iter(()))
def ended(x):
    it = iter(x)
    list(it)
    return it
row("list iterator at its end", lambda: ended([1, 2]))
row("tuple iterator at its end", lambda: ended((1, 2)))
p = re.compile("a(b)?")
print(copy.copy(p) is p, copy.deepcopy([p])[0] is p, pickle.loads(pickle.dumps(p)) == p, pickle.loads(pickle.dumps(p)).findall("abaab"))
m = p.match("abc")
print(copy.copy(m) is m, copy.deepcopy({"m": m})["m"] is m)
class Grammar:
    def __init__(self):
        self.word, self.span, self.cut = re.compile(r"\w+", re.A), range(2, 9, 3), slice(-1)
g = Grammar()
for h in (copy.deepcopy(g), pickle.loads(pickle.dumps(g))):
    print(h.word.findall("dé f"), list(h.span), h.cut)
for make in (lambda: re.match("a", "a"), lambda: re.finditer("a", "a")):
    said = []
    for protocol in range(2, 6):
        try:
            pickle.dumps(make(), protocol)
            said.append("written")
        except (TypeError, pickle.PicklingError):
            said.append("refused")
    print(*said)
it = iter(L)
c = copy.copy(it)
next(c)
print(next(it), next(c) is L[1], range(1, 9, 2).__reduce__(), slice(1, 2).__reduce__(), after(iter([7, 8]), 1).__reduce__()[1:], ended([1]).__reduce__()[1:])
for state in (-5, 1, 99):
    for it in (iter([1, 2, 3]), iter((1, 2, 3)), ended([1, 2, 3])):
        it.__setstate__(state)
        print(list(it), end=" ")
print([pickle.dumps(x, 2) for x in (re.compile("a", re.I), range(1, 5), slice(1, 2), after(iter([1, 2]), 1))])
