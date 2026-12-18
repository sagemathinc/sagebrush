# str.join over a generator expression, as CPython 3.14.10: an exact str joins the items (its join makes the
# argument a list first); a str subclass, bytes and other objects still receive the generator; errors and the
# order of evaluation are CPython's. test/genexp_join_cases.out is CPython 3.14.10's stdout.

xs = [3, 1, 2]
print(",".join(str(x) for x in xs))
print("".join(c.upper() for c in "abc" if c != "b"))
print("-".join(str(i * j) for i in range(3) for j in range(2)))
print(repr("x".join(s for s in [])))

def inner(sep, items):
    k = 10
    return sep.join(str(v + k) for v in items)
print(inner("+", [1, 2]))

# a non-str item: CPython's message names its index
try:
    ",".join(x for x in ["a", 1, "b"])
except TypeError as e:
    print("TypeError:", e)

# an exception from the element propagates; nothing is joined
def boom(v):
    if v == 2:
        raise ZeroDivisionError("item 2")
    return str(v)
try:
    print(",".join(boom(v) for v in [1, 2, 3]))
except ZeroDivisionError as e:
    print("ZeroDivisionError:", e)

# a str subclass's own join gets the generator itself
class S(str):
    def join(self, it):
        return "S.join(%s)" % type(it).__name__
print(S(",").join(x for x in "ab"))

# a str subclass without its own join behaves as str
class T(str):
    pass
print(T(";").join(x for x in "ab"))

# bytes, and any object with a join method, get the generator
print(b",".join(bytes([c]) for c in b"xy"))
class J:
    def join(self, it):
        return "J.join(%s, %s)" % (type(it).__name__, list(it))
print(J().join(x * 2 for x in [1, 2]))

# order: the receiver, then the first iterable, then the items
def tr(label, value):
    print("eval", label)
    return value
print(tr("sep", "|").join(tr("item", s) for s in tr("iterable", ["a", "b"])))

# a generator that reads a variable rebound later in the same expression sees its value at that time
n = 0
def bump():
    global n
    n += 1
    return str(n)
print(",".join(bump() for _ in range(3)), n)

# no receiver lookup on a non-str: AttributeError as before
try:
    (5).join(x for x in "a")
except AttributeError as e:
    print("AttributeError:", e)

# nested eagerly-run calls stay linear in code size (only the innermost is lowered): 12 levels around a large literal
for wrap in ["''.join(%s for _ in 'a')", "tuple(%s for _ in 'a')", "''.join(s for s in tuple(%s for _ in 'a'))"]:
    src = repr("x" * 131072)
    for _ in range(12):
        src = wrap % src
    r = eval(src)
    print(wrap.split("(")[0], len(r) if isinstance(r, str) else type(r).__name__)
