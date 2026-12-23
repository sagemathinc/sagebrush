# More of str.format, re's templates, indices, source text, struct formats and einsum's subscripts, as CPython 3.14 and
# NumPy 2.5.1 have them (recorded in text_parsing_more.out): mostly subclasses, buffers and what is refused, and how.
import array, ast, collections, re, struct, sys, warnings
import numpy as np

warnings.simplefilter("ignore")
sys.set_int_max_str_digits(4300)


def show(name, f):
    try:
        r = f()
        r = ascii(r) if len(ascii(r)) < 300 else ascii(r)[:300]
    except Exception as e:
        r = type(e).__name__ + " " + ascii(str(e))[:200]
        if isinstance(e, re.error):
            r += ascii((e.pos, e.lineno, e.colno, e.pattern))
        elif isinstance(e, SyntaxError):
            r += ascii((e.lineno, e.offset, e.text and e.text.rstrip("\n"), e.end_lineno))
    print(ascii(name), r)


class F(str):
    pass


class R(str):  # (formats and shows itself its own way)
    def __repr__(self): return "RR"
    def __str__(self): return "SS"
    def __format__(self, spec): return "FF" + spec


class I(int):
    pass


# str.format: a str subclass's, with keywords and arguments of a subclass; format specifiers
for i, f in enumerate((
    lambda: F("{x}").format(x=1), lambda: F("{x}{0}").format(2, x=1), lambda: F("{x}").format(**{"x": 1}),
    lambda: str.format(F("{x}"), x=1), lambda: F("{} {!r} {!s} {:x}").format(R("a"), R("a"), R("a"), R("b")),
    lambda: F("{x} {x!r} {x!s}").format(x=R("a")), lambda: str.format("{} {!r}", R("a"), R("b")),
    lambda: F("{x} {y}").format_map({"x": R("a"), "y": 1}), lambda: type(F("{}").format(R("a"))).__name__,
    lambda: F("{}").format(), lambda: F("{a}").format(1), lambda: F("{self}").format(self=1), lambda: str.format(1),
    lambda: list(map(str.format, ["{}"], [R("a")])), lambda: F("a\tb").expandtabs(tabsize=3),
    lambda: "a\tb".expandtabs(tabsize=3), lambda: "aa".replace("a", "b", count=1), lambda: F("aa").replace("a", F("b"), count=1),
    lambda: F("a").upper(x=1), lambda: F("a").center(width=3), lambda: F("a b").rsplit(sep=F(" "), maxsplit=1),
    lambda: I(5).to_bytes(length=2, byteorder="big"), lambda: I(-5).to_bytes(2, "little", signed=True),
    lambda: I(5).bit_length(x=1), lambda: "{0!\0}".format("x"), lambda: "{0!\0:>3}".format("x"), lambda: "{!\0}".format("x"),
)):
    show(("format", i), f)
# (keywords with a required argument left out, given twice, or the receiver as a keyword)
for s in ("a-b", F("a-b")):
    for i, f in enumerate((
        lambda: s.replace("-", count=1), lambda: s.replace(count=1), lambda: s.replace("-", new="+"), lambda: s.replace(old="-", new="+"),
        lambda: s.replace("-", "+", 1, count=1), lambda: s.replace("-", "+", x=1), lambda: s.replace("-", "+", count="x"),
        lambda: s.replace("-", "+", count=0), lambda: s.expandtabs(3, tabsize=4), lambda: s.expandtabs(x=4), lambda: s.split("-", sep="-", maxsplit=1),
        lambda: s.encode("ascii", "strict", errors="x"), lambda: s.splitlines(keepends=1), lambda: s.split(maxsplit=1, sep="-"),
        lambda: s.replace(*["-"], **{"count": 1}),
    )):
        show(("keywords", i), f)
for i, f in enumerate((
    lambda: str.expandtabs(self="a\tb", tabsize=4), lambda: str.replace(count=1), lambda: str.replace("a-b", "-", count=1), lambda: str.replace("a-b", "-", "+", count=1),
    lambda: str.replace(1, "-", "+", count=1), lambda: str.split(sep="-"), lambda: I(5).to_bytes(1, "big", signed=True, x=1), lambda: (5).to_bytes(byteorder="little"),
    lambda: int.from_bytes(byteorder="big"), lambda: b"a-b".split(maxsplit=1, sep=b"-"),
    lambda: re.compile("a").sub(string="a"), lambda: re.compile("a").sub("b", count=1), lambda: re.compile("a").search(pos=1),
    lambda: [2, 1].sort(x=1), lambda: memoryview(b"a").cast(shape=[1]), lambda: (1.5).__round__(ndigits=1),
    lambda: bytes.fromhex(), lambda: bytearray.fromhex(), lambda: bytes.fromhex("a", "b"), lambda: type("B", (bytes,), {}).fromhex("6162"),
    lambda: re.match("(a)(b)?", "a").groups(default=1), lambda: re.match("(?P<x>a)(?P<y>b)?", "a").groupdict(default=1),
    lambda: re.match("a", "a").groups(1, default=2), lambda: re.match("a", "a").groupdict(x=2), lambda: re.match("(b)?", "a").groups(7),
    lambda: [1].index(value=1), lambda: struct.unpack_from("b", offset=0),
)):
    show(("missing", i), f)
for v in ("a", 1, 1.5, 1j, True):
    for spec in (".>ss", ".>", ".>5", ".<5.", "x>5.", ".,_", ".,", "._,", ",_", "_,", ",,", ".5,_", ".>.", "..", ".x>5.", "5.x",
                 "..5", "=.", ".^.5", ">.5", ">.", ".>5.2z", ".2,", ".\0", "._x"):
        show((v, spec), lambda: format(v, spec))
for spec in ("05s", "=5x", "05%", "05", "=5f", "é", "05é", "05.2f", "x=5"):
    show((1j, spec), lambda: format(1j, spec))
for w in (b"%\x80", b"%\xff%d", b"%5\x80", b"%z", bytearray(b"%\x80")):
    show(w, lambda: w % 1)


# re: templates that are buffers, exporters, subclasses, unhashable or refused by their hash
class Ba(bytearray):
    def __buffer__(self, flags): return memoryview(b"new")
class Bg(bytearray):
    def __buffer__(self, flags): return memoryview(b"n\\g<0>\\1")
class Ex:
    def __buffer__(self, flags): return memoryview(b"new")
class Eg:
    def __buffer__(self, flags): return memoryview(b"n\\g<0>")
class Eu(Eg):
    __hash__ = None
class Es:
    def __buffer__(self, flags): return memoryview(b"1\\a")[::-1]
class By(bytes):
    def __buffer__(self, flags): return memoryview(b"new")
class Hv:
    def __buffer__(self, flags): return memoryview(b"a")
    def __hash__(self): raise ValueError("hash")
class Ht:
    def __hash__(self): raise TypeError("hash")
class Hs(str):
    def __hash__(self): raise ValueError("hash")
class Hu(str):
    __hash__ = None
class Hb(bytes):
    __hash__ = None
class Er:
    def __buffer__(self, flags): raise ValueError("no")
class En:
    def __buffer__(self, flags): return b"x"


for v in (Ex(), Ba(b"x"), Er(), En(), Es(), By(b"x"), memoryview(b"ab")[::2], [1], F("x"), None):
    show(("callback", type(v).__name__), lambda: re.sub(b"a", lambda m: v, b"cac"))
released = memoryview(b"ab")
released.release()
templates = [
    Ba(b"old"), Bg(b"old"), Ex(), Eg(), Eu(), Es(), By(b"ol\\1"), Hv(), Ht(), Hs("a"), Hs("a\\1"), Hu("a\\1"), F("\\q"),
    F("b\\1"), bytearray(b"x\\1"), bytearray(b"x"), bytearray(b"a\n\\q"), memoryview(b"x\\1"), memoryview(b"x"),
    memoryview(bytearray(b"x\\1")), memoryview(bytearray(b"x")), memoryview(b"a\n\\q"), memoryview(b"a\\1bcdef").cast("i"),
    memoryview(b"a\\1b\\1")[::-1], released, memoryview(b"\xff\\g<\xe9>"), [1], None, 5,
]
bm, sm = re.match(b"(a)", b"a"), re.match("(a)", "a")
for i, x in enumerate(templates):
    show((i, "expand, bytes"), lambda: bm.expand(x))
    show((i, "expand, str"), lambda: sm.expand(x))
    show((i, "sub, bytes"), lambda: re.sub(b"(a)", x, b"aa"))
    show((i, "sub, str"), lambda: re.sub("(a)", x, "aa"))
    show((i, "sub, no match"), lambda: re.sub(b"(a)", x, b"bb"))
for n in (4300, 4301, 5000):
    t = "\\g<" + "0" * n + ">"
    show(n, lambda: (re.sub("a", t, "a"), re.sub(b"a", t.encode(), b"a"), sm.expand(t)))
show("group number", lambda: re.sub("a", "\\g<" + "1" * 5000 + ">", "a"))
for p in ("(?P=a\u200d)", "(?P<a\u200d>x)", "(?P<a\u200d", "(?P<\xaa>x)(?P<\xaa>y)", "(?P<a>x)(?P<a>y)", "(?P<\u200d>x)", "(?P=\xaa)",
          "(?P=b)", "(?P<\U00010400>x)(?P<\U00010400>y)", "(?P<a'>x)", "(?P=a'\")", b"(?P=a\xe9)", b"(?P=a')", b"(?P=b)"):
    show(p, lambda: re.compile(p).pattern)


# indices past a C ssize_t
class Ix:
    def __index__(self): return 2**70
def put(o, i): o[i] = 1
def drop(o, i): del o[i]


makers = (lambda: "abc", lambda: b"abc", lambda: bytearray(b"abc"), lambda: [1], lambda: (1,), lambda: range(3), lambda: memoryview(b"abc"),
          lambda: memoryview(bytearray(b"abc")), lambda: array.array("b", [1]), lambda: collections.deque([1]), lambda: F("abc"), lambda: "a\U0001f600")
for k, make in enumerate(makers):
    for i in (2**63, -2**63 - 1, 2**63 - 1, -2**63, 2**100, Ix() if k < 8 else 2**70):
        show((k, str(i)[:4]), lambda: make()[i])
show("int subclass", lambda: F("abc")[I(2**63)])
show("int subclass", lambda: (F("abc")[I(1)], F("abc")[Ix.__index__ and True], F("abc")[I(0):I(2)]))
show("int subclass", lambda: "abc"[I(2**63)])
show("not an index", lambda: F("abc")[F("a")])
show("not an index", lambda: F("abc")[1.0])
class X1:
    def __index__(self): return 1
show("deque", lambda: collections.deque([1, 2])[X1()])
show("deque", lambda: collections.deque([1, 2])[Ix()])
show("deque", lambda: collections.deque([1, 2])["a"])
show("deque", lambda: collections.deque([1, 2])[1.0])
show("conjugate", lambda: ((2**70).conjugate(), I(2**70).conjugate(), I(3).conjugate(), True.conjugate(), I(2**70).real))
for k in (2, 3, 7, 8, 9):
    for i in (2**63, 2**63 - 1, -2**63 - 1, 0):
        show((k, "set", i), lambda: put(makers[k](), i))
        if k != 7:
            show((k, "del", i), lambda: drop(makers[k](), i))
for k in (3, 8):
    for i in (2**63, 2**63 - 1, -2**63 - 1, -2**63, 2**60, "a", 1.5, None):
        o = makers[k]()
        show((k, "insert", i), lambda: (o.insert(i, 5), o))
        show((k, "pop", i), lambda: (o.pop(i), o))
show("empty array", lambda: array.array("b").pop(2**63))
show("empty array", lambda: array.array("b").pop(1))

# source text: a str's lone surrogates, a buffer with steps, bytes that are not UTF-8
for s in ("'\ud800'", "\U0001f600\ud800", "\ud800\0", "a\0b", "\ufeff\n", "\ufeff1\n2", "'x"):
    for f in (eval, exec, lambda s: compile(s, "f.py", "exec"), lambda s: ast.parse(s, "f.py")):
        show(s, lambda: f(s) and None)
        show(("subclass", s), lambda: f(F(s)) and None)
show("steps", lambda: eval(memoryview(b"1+2")[::-1]))
show("steps", lambda: exec(memoryview(b"1+2")[::-1]))
show("view", lambda: eval(memoryview(b"1+2")))
for s in (b"\xff", b"1\n2\n\xe9 = 1\n", b"'a\xe9b'", b"# coding: utf-8\n\xe9\n", b'x = 1\r\ny = "\xe9"', b'"""a\n\xe9"""\n', b"# coding: latin-1\n\xe9=1",
          b"'\xc3\xa9\xe9'", b"\xef\xbb\xbf'\xe9'", b"1 1\n\xe9", b"\xed\xa0\x80", b"#\xe9\n1", b"1\r\xff", b"1\r\n\r2\r\xc3\xa9 \xff\r3", b"1\n\xff\r\n2", b"\n\n\xe9"):
    show(s, lambda: exec(s))
    show(s, lambda: compile(s, "f.py", "exec") and None)
    show(s, lambda: ast.parse(s, "f.py") and None)

# struct's format: a str subclass, and what is neither str nor bytes
for x in (bytearray(b"i"), memoryview(b"i"), 5, [1], F("i"), F("\u00e9"), b"i", Hu("i"), Hb(b"i"), Hs("i")):
    for f in (struct.calcsize, lambda x: struct.Struct(x).format, lambda x: struct.pack(x, 1), lambda x: struct.unpack(x, b"aaaa")):
        show(("struct", type(x).__name__), lambda: f(x))


# einsum's subscripts
class Sub(str):
    def encode(self, *a, **k): return b"zz"
    def __iter__(self): return iter("ij")


A = np.arange(4).reshape(2, 2)
B = np.arange(24.0).reshape(2, 3, 4)
one = ("i,j->1", "i>", "i.", "i-", "ij\0", "ij\0->1", "i\0j,,", "i1", "ij->i1", "ij->", "ij->i>", "ij-", "i-j", "ij->i->j", "->", "ij->1", "ij,",
       "ij,jk->1", "i\u00e9", "ij->\u00e9", "ij->i.", ".ij", "..ij", "i.j", "ij->i-", "ij->i,j", "ij-i", "ij - > i", "i->", "ijk->1", "1jk->i",
       "ii->ii1", "ij->k1", "ij->iiz", "ij->i\0i", "", "\0", " ij", "ij-> i", "ij\n", ">ij", "-ij", "i,->1", "ij.->i", "ij..", "ij->.",
       "ij->ij.", "ij->-", "ij...", "...ij->i", "ij->...i", "ij...->...i", "i....j", b"ij->i", b"i1", b"ij\0", b"\xff", b"i\xff", Sub("ij->i"))
for opt in (False, True):
    for s in one:
        show((s, opt), lambda: np.einsum(s, A, optimize=opt).tolist())
    for s in ("ij->1", "ij,1->i", "1,ijkl->i", "ij->i,j", "ij,jk->ik", "ij,jk", "i j, jk - >", "ij,jk,", "ij,jk->i.", "ij...,jk->i"):
        show((s, "two", opt), lambda: np.einsum(s, A, A, optimize=opt).tolist())
    for s in ("ijk,ljk,lmk->im", "ijk,ljk,lm->im", "ijk,ljk->im", "ijk...,ljk,lmk->...im"):
        show((s, "three", opt), lambda: np.einsum(s, B, B, B, optimize=opt).tolist())
show("no operand", lambda: np.einsum("ij"))
