from decimal import Decimal

class Hostile(Decimal):
    def __ge__(self, other):
        raise RuntimeError("hash must not compare")

    def is_nan(self):
        raise RuntimeError("hash must not call is_nan")

    def is_snan(self):
        raise RuntimeError("hash must not call is_snan")

for value in ["0", "-0", "1", "-1", "0.5", "-0.5", "1e1000", "-1e-1000", "Infinity", "-Infinity"]:
    x, plain = Hostile(value), Decimal(value)
    print(value, hash(x) == hash(plain), {x: 7}.get(plain), {plain: 8}.get(x))
for value in ["NaN", "-NaN42"]:
    x = Hostile(value)
    print(value, hash(x) == object.__hash__(x), {x: 7}[x])
for value in ["sNaN", "-sNaN42"]:
    try:
        hash(Hostile(value))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
