# What the methods of a subclass of bytes, bytearray and str give back: its base type, whether anything changes or not;
# and which give the object itself, for the base type and for the subclass. The expected output is CPython 3.14's.
import copy


class B(bytes):
    pass


class A(bytearray):
    pass


class S(str):
    pass


CALLS = [
    ("strip", (), {}), ("strip", (" x",), {}), ("strip", ("q",), {}), ("strip", (None,), {}), ("strip", ("",), {}),
    ("lstrip", (), {}), ("lstrip", ("q",), {}), ("lstrip", ("a",), {}), ("rstrip", (), {}), ("rstrip", ("q",), {}), ("rstrip", ("a",), {}),
    ("removeprefix", ("a",), {}), ("removeprefix", ("q",), {}), ("removeprefix", ("",), {}),
    ("removesuffix", ("c",), {}), ("removesuffix", ("q",), {}), ("removesuffix", ("",), {}),
    ("replace", ("a", "a"), {}), ("replace", ("a", "z"), {}), ("replace", ("q", "z"), {}), ("replace", ("", ""), {}), ("replace", ("a", "z", 0), {}), ("replace", ("a", ""), {}),
    ("center", (0,), {}), ("center", (9,), {}), ("ljust", (0,), {}), ("ljust", (9,), {}), ("rjust", (0,), {}), ("rjust", (9,), {}), ("zfill", (0,), {}), ("zfill", (9,), {}),
    ("expandtabs", (), {}), ("expandtabs", (0,), {}),
    ("upper", (), {}), ("lower", (), {}), ("title", (), {}), ("capitalize", (), {}), ("swapcase", (), {}),
    ("split", (), {}), ("split", ("q",), {}), ("split", ("b",), {}), ("split", (None, 0), {}), ("split", (None, 1), {}), ("split", ("b", 0), {}), ("rsplit", (None, 0), {}), ("rsplit", (None, 1), {}), ("rsplit", (), {}), ("rsplit", ("q",), {}), ("rsplit", ("b", 0), {}),
    ("splitlines", (), {}), ("splitlines", (True,), {}),
    ("partition", ("b",), {}), ("partition", ("q",), {}), ("rpartition", ("b",), {}), ("rpartition", ("q",), {}),
    ("join", ([],), {}), ("join", (["a"],), {}), ("join", (["a", "b"],), {}),
    ("__mul__", (1,), {}), ("__rmul__", (1,), {}), ("__mul__", (0,), {}), ("__mul__", (2,), {}),
    ("__add__", ("",), {}), ("__add__", ("z",), {}),
    ("__getitem__", (slice(None),), {}), ("__getitem__", (slice(0, 100),), {}), ("__getitem__", (slice(None, None, -1),), {}), ("__getitem__", (slice(1, 1),), {}),
]
ONLY_STR = [("casefold", (), {}), ("translate", ({},), {}), ("translate", ({97: "z"},), {}), ("__format__", ("",), {}), ("__str__", (), {})]
ONLY_BYTES = [("translate", (None,), {}), ("translate", (bytes(range(256)),), {}), ("translate", (None,), {"delete": b"a"}), ("translate", (None,), {"delete": b"q"}), ("__mod__", ((),), {})]


def kind(r, x):
    # (no word on an empty bytes, of which CPython has one, nor on an exact str, which is a value here)
    if type(x) is str:
        x = None
    if isinstance(r, (list, tuple)):
        return type(r).__name__ + "(" + ", ".join(kind(i, x) for i in r) + ")"
    return ("itself " if r is x and (x not in (b'', '')) else "") + type(r).__name__ + " " + ascii(r if not isinstance(r, (B, A, S)) else type(r).__mro__[1](r))


def given(v, base):
    if base is str:
        return v
    if isinstance(v, str):
        return v.encode()
    return [given(i, base) for i in v] if type(v) is list else v


for base, sub, more in ((bytes, B, ONLY_BYTES), (bytearray, A, ONLY_BYTES), (str, S, ONLY_STR)):
    for text in ("abc", " aBc ", "", "ABC", "a\tb\nc"):
        for cls in (base, sub):
            x = cls(text if base is str else text.encode())
            print("==", cls.__name__, ascii(text))
            for name, args, kw in CALLS + more:
                if cls is S and text == "" and "split" in name:
                    continue
                if name == "join" and base is not str:
                    args = tuple(given(a, base) for a in args)
                print(name, ascii(args), kw or "", "->", kind(getattr(x, name)(*(given(a, base) for a in args), **kw), x))

print("== the pieces")
x = B(b"abc")
for got in (x.join([x]), b"".join([x]), b"-".join([x]), b"-".join([B(b"q"), x]), x.join([b"one"]), bytes(x), B(x), x[:], x + b"", b"" + x, b"" + b"abc", copy.copy(x), copy.deepcopy(x)):
    print(kind(got, x))
t = S("abc")
for got in (t.join([t]), "".join([t]), "-".join([t]), t.join(["one"]), str(t), S(t), t[:], t + "", "" + t, copy.copy(t), copy.deepcopy(t), f"{t}", "%s" % t, "{}".format(t)):
    print(kind(got, t))
sep = B(b"b")
p = b"abc".partition(sep)
print(kind(p, sep), p[1] is sep, kind(b"abc".rpartition(sep), sep), kind(b"aqc".partition(sep), sep))
sep = S("b")
p = "abc".partition(sep)
print(kind(p, sep), kind("abc".rpartition(sep), sep), kind("aqc".partition(sep), sep))
y = b"abc"
print([type(v).__name__ for v in (y.replace(b"b", B(b"b")), y.strip(B(b"q")), y.removeprefix(B(b"a")), y.ljust(5, B(b".")), y.translate(None, B(b"")), B(b"%s") % y)])


class Own(bytes):
    """A subclass whose constructor takes something else: the methods never call it."""

    def __new__(cls, a, b):
        return super().__new__(cls, a)

    def __init__(self, a, b):
        self.b = b


o = Own(b" own ", 5)
print([kind(getattr(o, n)(), o) for n in ("strip", "lstrip", "rstrip", "upper", "lower", "title", "expandtabs", "split", "splitlines")], o.b)
print(kind(o.strip(b"q"), o), kind(o.ljust(2), o), kind(o.zfill(2), o), kind(o.removeprefix(b"q"), o), hash(o.strip(b"q")) == hash(b" own "), hasattr(o.strip(b"q"), "b"))

# bytes replaced by themselves: a new object where the pattern is found, whatever its length; the object itself for an empty one,
# for one that isn't found, and for a count of 0
s = b"abcabc"
print([(kind(s.replace(p, p), s), kind(s.replace(p, p, 1), s), kind(s.replace(p, p, 0), s)) for p in (b"a", b"ab", b"abc", s, b"", b"q", b"qq")])
s = B(b"abcabc")
print([kind(s.replace(p, p), s) for p in (b"a", b"ab", s, b"", b"qq")])
s = bytearray(b"abcabc")
print([kind(s.replace(p, p), s) for p in (b"a", b"ab", b"", b"qq")])
