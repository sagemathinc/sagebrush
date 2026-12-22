# __slots__ stores through a cached attribute-store site: each case runs the same site (one function) over objects
# and classes that must take the slow path, and must give CPython's results. The .out is CPython 3.14.10's.


def store(o, v):
    o.a = v


def read(o):
    try:
        return o.a
    except AttributeError as e:
        return f"AttributeError {e}"


class S:
    __slots__ = ("a", "b")


class Sub(S):
    __slots__ = ("c",)


class Dicty(S):
    pass


class Logs(S):
    __slots__ = ()

    def __setattr__(self, name, value):
        print("setattr", name, value)
        object.__setattr__(self, name, value * 10)


s, t = S(), S()
for i in range(3):
    store(s, i)
print(read(s), read(t))
store(t, "t")
print(read(s), read(t))
sub = Sub()
store(sub, "sub")
print(read(sub), Sub.a is S.a)
d = Dicty()
store(d, "dicty")
print(read(d), d.__dict__)
lg = Logs()
store(lg, 7)
print(read(lg))
del s.a
print(read(s))
store(s, "again")
print(read(s))
# (a class attribute replacing the slot: the site's cache must not write the old slot)
S.a = 99
try:
    store(t, "after")
except AttributeError as e:
    print("AttributeError", e)
print(read(t), S.a)
S2 = type("S2", (), {"__slots__": ("a",)})
x = S2()
for i in range(3):
    store(x, i)
store(x, "last")
print(read(x), type(x).__name__)
for o in (s, t):
    print(sorted(k for k in dir(o) if not k.startswith("__")), vars(d) if o is t else "")
import copy, pickle
class P:
    __slots__ = ("a", "b")
p = P()
store(p, [1])
p.b = 2
q = copy.copy(p)
print(read(q), q.b, read(pickle.loads(pickle.dumps(p))))
# (a slot named as a base's runtime field takes the slow path; copy of such an object as CPython's)
class Buffer(bytearray):
    __slots__ = ("a",)


buf = Buffer(b"abc")
try:
    store(buf, 1)
except AttributeError:
    pass
print(bytes(copy.copy(buf)), bytes(copy.deepcopy(buf)), bytes(pickle.loads(pickle.dumps(buf))))
# (slots beside a __dict__: vars() lists only the __dict__)


class Mixed:
    __slots__ = ("p", "q", "__dict__")


m = Mixed()
for i in range(3):
    m.p = i
m.q = "q"
m.extra = 1
print(vars(m), len(vars(m)), m.p, m.q)
