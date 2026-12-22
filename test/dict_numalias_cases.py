# A number key the dict holds canonically (1.0 stored as the number 1) is compared as the key it is when an object
# probe with the same hash is looked up, as CPython's lookup compares the stored key: a probe whose __eq__ tells a
# float from an int finds the float. test/dict-numalias.test.ts; the .out is CPython 3.14.10's.
from fractions import Fraction
from decimal import Decimal
class R:
    def __init__(self, v, exact): self.v = v; self.exact = exact
    def __eq__(self, o):
        if isinstance(o, float): return float(self.v) == o
        if isinstance(o, int) and not isinstance(o, bool): return self.exact == o
        return NotImplemented
    def __hash__(self): return hash(float(self.v))
x = R(1.0, None); f = 1.0
print("float key, object probe", {f: 7}.get(x), {x: 7}.get(f), len({f, x}), len({x, f}), x in {f}, {f: 1, 2: 2}.get(x))
d = {f: 1}; d[x] = 2; print("assign through it", len(d), d[f])
d = {f: 1}; del d[x]; print("delete through it", len(d))
i = R(1.0, 1)
print("int key, object probe", {1: 7}.get(i), {1: 7}.get(x), len({1, i}), len({1, x}))
print("numeric tower", {1: 'a'}.get(1.0), {1.0: 'a'}.get(Fraction(1)), {Decimal(1): 'a'}.get(1), {1: 'a'}.get(True), {True: 'a'}.get(1.0), {2.5: 'a'}.get(Fraction(5, 2)))
print("keys kept", list({1.0: 'a', 1: 'b'}), list({1: 'a', 1.0: 'b'}), list({True: 'a', 1: 'b', 1.0: 'c'}))
