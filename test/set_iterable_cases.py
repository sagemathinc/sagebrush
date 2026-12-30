# Every set and frozenset method that takes an iterable, with items whose hash doesn't fit a double (tuples, frozensets,
# fractions, floats, large ints, a class with its own hash): the same answer for a list, an iterator and a set of them.
import weakref
from fractions import Fraction


class Key:
    def __init__(self, i):
        self.i = i

    def __hash__(self):
        return (1 << 60) + self.i

    def __eq__(self, other):
        return isinstance(other, Key) and self.i == other.i

    def __repr__(self):
        return "Key(%d)" % self.i


FAMILIES = {
    "tuple": lambda i: (i, i + 1),
    "nested": lambda i: ((i,), "a", (i, None)),
    "frozenset": lambda i: frozenset([i, i + 7]),
    "fraction": lambda i: Fraction(1, i + 2),
    "float": lambda i: 1 / (i + 3),
    "big int": lambda i: (1 << 60) + i,
    "complex": lambda i: complex(i, 0.1),
    "own hash": Key,
}
for name, make in FAMILIES.items():
    new = lambda *r: [make(i) for i in r]  # (new objects each time: found by hash and ==, not by identity)
    index = {make(i): i for i in range(10)}
    show = lambda s: sorted(index[x] for x in s)
    for cls in (set, frozenset):
        s = cls(new(1, 2, 3))
        for form in (list, iter, set, tuple, lambda v: dict.fromkeys(v), lambda v: dict.fromkeys(v).keys()):
            print(name, cls.__name__,
                  [s.issubset(form(new(*r))) for r in ((1, 2, 3), (3, 2, 1, 5), (1, 2), ())],
                  [s.issuperset(form(new(*r))) for r in ((1, 2, 3), (3, 1), (1, 5), ())],
                  [s.isdisjoint(form(new(*r))) for r in ((5, 6), (6, 3), ())],
                  show(s.union(form(new(3, 4)))), show(s.intersection(form(new(3, 4, 1)))),
                  show(s.difference(form(new(3, 4)))), show(s.symmetric_difference(form(new(3, 4)))))
    for method in ("update", "intersection_update", "difference_update", "symmetric_difference_update"):
        for form in (list, iter, set):
            s = set(new(1, 2, 3))
            getattr(s, method)(form(new(3, 4)))
            print(name, method, show(s))
    s = set(new(1, 2, 3))
    s.discard(make(1))
    s.remove(make(2))
    print(name, "discard, remove", show(s), make(3) in s, make(1) in s)
for x in (Key(5), frozenset([1, 2])):
    print(hash(weakref.ref(x)) == hash(x), len({weakref.ref(x), weakref.ref(x)}))
