# Slices whose __index__ answers differently each time or changes the sequence, released memoryviews given to whatever
# takes a buffer, and the texts of a wrong index. Recorded with CPython 3.14: python3 -I test/buffer_index_cases.py
import array
import binascii
import collections
import hashlib
import io
import itertools
import re
import struct
import zlib


def show(what, f):
    try:
        r = ascii(f())
    except Exception as e:
        r = type(e).__name__ + " " + ascii(str(e))
    print(what, "->", r)


class Steps:
    """__index__ gives the next of the values, and is counted"""

    def __init__(self, *values):
        self.values = itertools.chain(values, itertools.repeat(values[-1]))
        self.calls = 0

    def __index__(self):
        self.calls += 1
        return next(self.values)


class Resizing:
    def __init__(self, value, do):
        self.value = value
        self.do = do

    def __index__(self):
        self.do()
        return self.value


SEQS = [
    ("bytearray", lambda: bytearray(b"abcdefgh")),
    ("list", lambda: list("abcdefgh")),
    ("array", lambda: array.array("b", b"abcdefgh")),
    ("bytes", lambda: b"abcdefgh"),
    ("str", lambda: "abcdefgh"),
    ("tuple", lambda: tuple("abcdefgh")),
    ("range", lambda: range(8)),
    ("memoryview", lambda: memoryview(bytearray(b"abcdefgh"))),
]
EMPTY = {"bytearray": b"", "list": [], "array": array.array("b"), "memoryview": b""}
SOME = {"bytearray": b"XY", "list": ["X", "Y"], "array": array.array("b", b"XY"), "memoryview": b"XY"}
SLICES = [
    ("step 2,1", lambda: (None, None, Steps(2, 1))),
    ("step 1,2", lambda: (None, None, Steps(1, 2))),
    ("step -1,1", lambda: (None, None, Steps(-1, 1))),
    ("step 3,0", lambda: (None, None, Steps(3, 0))),
    ("step 0,1", lambda: (None, None, Steps(0, 1))),
    ("start 2,6", lambda: (Steps(2, 6), None, None)),
    ("stop 2,6", lambda: (None, Steps(2, 6), None)),
    ("start -2,0", lambda: (Steps(-2, 0), None, None)),
    ("all", lambda: (Steps(1, 0), Steps(5, 8), Steps(2, 1))),
    ("two by four", lambda: (Steps(0, 1), Steps(4, 8), Steps(2, 1))),
]


def plain(o):
    return bytes(o) if isinstance(o, memoryview) else o


for name, make in SEQS:
    for label, parts in SLICES:

        def run(act):
            o, p = make(), parts()
            try:
                r = act(o, slice(*p))
            except Exception as e:
                r = type(e).__name__ + " " + str(e)
            return plain(r), plain(o), [x.calls for x in p if x is not None]

        show(f"{name} get {label}", lambda: run(lambda o, s: o[s]))
        if name in EMPTY:
            show(f"{name} del {label}", lambda: run(lambda o, s: o.__delitem__(s)))
            show(f"{name} set empty {label}", lambda: run(lambda o, s: o.__setitem__(s, EMPTY[name])))
            show(f"{name} set some {label}", lambda: run(lambda o, s: o.__setitem__(s, SOME[name])))
            if name != "memoryview":
                show(f"{name} set itself {label}", lambda: run(lambda o, s: o.__setitem__(s, o)))

# the sequence emptied or grown by the slice's own __index__
for name, make in SEQS[:3]:
    for change in ("clear", "grow"):
        for at in range(3):
            for act in ("get", "del", "set empty", "set some"):

                def go():
                    o = make()
                    do = (lambda: o.__delitem__(slice(None))) if change == "clear" else (lambda: o.extend(SOME[name]))
                    p = [1, 7, 2]
                    p[at] = Resizing(p[at], do)
                    s = slice(*p)
                    try:
                        if act == "get":
                            r = o[s]
                        elif act == "del":
                            r = o.__delitem__(s)
                        else:
                            r = o.__setitem__(s, (EMPTY if act == "set empty" else SOME)[name])
                    except Exception as e:
                        r = type(e).__name__ + " " + str(e)
                    return r, o

                show(f"{name} {change} at {at} {act}", go)

    # and by an index
    for change in ("clear", "grow"):
        for i in (7, 9, -1):
            for act in ("get", "set", "del", "pop"):

                def one():
                    o = make()
                    do = (lambda: o.__delitem__(slice(None))) if change == "clear" else (lambda: o.extend(SOME[name]))
                    k = Resizing(i, do)
                    try:
                        r = o[k] if act == "get" else o.__setitem__(k, o[0]) if act == "set" else o.__delitem__(k) if act == "del" else o.pop(k)
                    except Exception as e:
                        r = type(e).__name__ + " " + str(e)
                    return r, o

                show(f"{name} {change} index {i} {act}", one)

# an iterator given as the value
show("bytearray set iterator", lambda: (b := bytearray(b"abcd"), b.__setitem__(slice(None, None, Steps(2, 1)), iter([1, 2])))[0])
show("bytearray set empty iterator", lambda: (b := bytearray(b"abcd"), b.__setitem__(slice(None, None, Steps(2, 1)), iter([])))[0])


def released():
    v = memoryview(b"x")
    v.release()
    return v


R = released()
W = memoryview(bytearray(b"x"))
W.release()
for name, f in [
    ("in bytes", lambda: R in b"abc"),
    ("in bytearray", lambda: R in bytearray(b"abc")),
    ("bytes", lambda: bytes(R)),
    ("bytearray", lambda: bytearray(R)),
    ("memoryview", lambda: memoryview(R)),
    ("+ bytes", lambda: b"a" + R),
    ("bytearray +", lambda: bytearray(b"a") + R),
    ("bytearray +=", lambda: bytearray(b"a").__iadd__(R)),
    ("bytearray extend", lambda: bytearray(b"a").extend(R)),
    ("bytearray slice", lambda: bytearray(b"a").__setitem__(slice(None), R)),
    ("bytearray step slice", lambda: bytearray(b"a").__setitem__(slice(None, None, 2), R)),
    ("memoryview slice", lambda: memoryview(bytearray(b"a")).__setitem__(slice(None), R)),
    ("join", lambda: b",".join([b"a", R])),
    ("join by", lambda: b"".join([R])),
    ("find", lambda: b"abc".find(R)),
    ("rfind", lambda: b"abc".rfind(R)),
    ("index", lambda: b"abc".index(R)),
    ("count", lambda: b"abc".count(R)),
    ("replace", lambda: b"abc".replace(R, b"")),
    ("replace by", lambda: b"abc".replace(b"a", R)),
    ("split", lambda: b"abc".split(R)),
    ("rsplit", lambda: b"abc".rsplit(R)),
    ("strip", lambda: b"abc".strip(R)),
    ("lstrip", lambda: b"abc".lstrip(R)),
    ("partition", lambda: b"abc".partition(R)),
    ("rpartition", lambda: b"abc".rpartition(R)),
    ("startswith", lambda: b"abc".startswith(R)),
    ("startswith tuple", lambda: b"abc".startswith((R,))),
    ("endswith", lambda: b"abc".endswith(R)),
    ("removeprefix", lambda: b"abc".removeprefix(R)),
    ("removesuffix", lambda: b"abc".removesuffix(R)),
    ("translate", lambda: b"abc".translate(R)),
    ("translate delete", lambda: b"abc".translate(None, R)),
    ("maketrans", lambda: bytes.maketrans(R, R)),
    ("== bytes", lambda: b"x" == R),
    ("== bytearray", lambda: bytearray(b"x") == R),
    ("< bytes", lambda: b"x" < R),
    ("== itself", lambda: R == R),
    ("str", lambda: str(R, "ascii")),
    ("int", lambda: int(R)),
    ("float", lambda: float(R)),
    ("fromhex", lambda: bytes.fromhex(R)),
    ("int.from_bytes", lambda: int.from_bytes(R, "big")),
    ("% s", lambda: b"%s" % R),
    ("% b", lambda: b"%b" % R),
    ("eval", lambda: eval(R)),
    ("compile", lambda: compile(R, "f", "eval")),
    ("struct unpack", lambda: struct.unpack("b", R)),
    ("struct unpack_from", lambda: struct.unpack_from("b", R)),
    ("struct iter_unpack", lambda: struct.iter_unpack("b", R)),
    ("struct pack", lambda: struct.pack("1s", R)),
    ("struct pack_into", lambda: struct.pack_into("b", W, 0, 1)),
    ("array", lambda: array.array("b", R)),
    ("array frombytes", lambda: array.array("b").frombytes(R)),
    ("BytesIO", lambda: io.BytesIO(R)),
    ("BytesIO write", lambda: io.BytesIO().write(R)),
    ("zlib.crc32", lambda: zlib.crc32(R)),
    ("zlib.compress", lambda: zlib.compress(R)),
    ("binascii.hexlify", lambda: binascii.hexlify(R)),
    ("hashlib", lambda: hashlib.sha256(R)),
    ("re.sub", lambda: re.sub(b"a", b"b", R)),
    ("re.sub by", lambda: re.sub(b"a", R, b"a")),
    ("re.match", lambda: re.match(b"a", R)),
    ("list", lambda: list(R)),
    ("len", lambda: len(R)),
    ("x in", lambda: 1 in R),
    ("hash", lambda: hash(R)),
    ("tobytes", lambda: R.tobytes()),
    ("hex", lambda: R.hex()),
    ("[0]", lambda: R[0]),
    ("[:]", lambda: R[:]),
    ("cast", lambda: R.cast("B")),
]:
    show("released " + name, f)



class B:
    """a Python class that gives a buffer, and counts its release"""

    def __init__(self, data):
        self.data = data
        self.released = 0

    def __buffer__(self, flags):
        return memoryview(self.data)

    def __release_buffer__(self, view):
        self.released += 1


class Bad:
    def __buffer__(self, flags):
        raise KeyError("no buffer")


V = memoryview(b"abcd")[::2]
for kind, make in [("bytearray", lambda: bytearray(b"b")), ("view", lambda: memoryview(b"b")), ("array", lambda: array.array("b", b"b")), ("class", lambda: B(b"b")), ("strided", lambda: V), ("bad", Bad), ("str", lambda: "b"), ("float", lambda: 1.5), ("None", lambda: None)]:
    for name, f in [
        ("in", lambda x: x in b"abc"),
        ("+", lambda x: b"a" + x),
        ("bytearray +", lambda x: bytearray(b"a") + x),
        ("bytearray +=", lambda x: bytearray(b"a").__iadd__(x)),
        ("%s", lambda x: b"<%s>" % x),
        ("%b", lambda x: b"<%5b>" % (x,)),
        ("str", lambda x: str(x, "ascii")),
        ("find", lambda x: b"abc".find(x)),
        ("rfind", lambda x: b"abc".rfind(x)),
        ("index", lambda x: b"abc".index(x)),
        ("rindex", lambda x: b"abc".rindex(x)),
        ("count", lambda x: b"abc".count(x)),
        ("split", lambda x: b"abc".split(x)),
        ("rsplit", lambda x: b"abc".rsplit(x, 1)),
        ("strip", lambda x: b"bab".strip(x)),
        ("partition", lambda x: b"abc".partition(x)),
        ("bytearray partition", lambda x: bytearray(b"abc").partition(x)),
        ("rpartition", lambda x: b"abc".rpartition(x)),
        ("no partition", lambda x: b"xyz".partition(x)),
        ("re.sub", lambda x: re.sub(b"b", b"c", x)),
        ("re.findall", lambda x: re.findall("b", x)),
        ("re.split", lambda x: re.split(b"c", x)),
        ("replace", lambda x: b"abc".replace(b"b", x)),
        ("removeprefix", lambda x: b"bc".removeprefix(x)),
        ("join", lambda x: b"-".join([x, x])),
        ("slice", lambda x: (b := bytearray(b"xyz"), b.__setitem__(slice(1), x))[0]),
    ]:

        def go():
            x = make()
            try:
                r = f(x)
            except Exception as e:
                r = type(e).__name__ + " " + str(e)
            if type(r) is tuple:
                r = [(type(p).__name__, bytes(p)) for p in r] if type(x) is not B else [bytes(p) for p in (r[0], r[2])]
            return r, getattr(x, "released", None) if type(x) is B else None

        show(f"{kind} {name}", go)

# a strided view, which is no contiguous buffer
S = memoryview(b"abcd")[::2]
for name, f in [("in bytes", lambda: S in b"xacx"), ("in bytearray", lambda: S in bytearray(b"xx")), ("find", lambda: b"ac".find(S)), ("join", lambda: b"-".join([S, S])), ("+", lambda: b"a" + S), ("bytes", lambda: bytes(S))]:
    show("strided " + name, f)

# the wrong type of index
for name, make in SEQS + [("deque", lambda: collections.deque("abc")), ("dict", dict)]:
    for k in (1.0, "a", None, (1, 2), (), (1,), (1.0,), (slice(1),), 99, -99, 2**70):
        for label, f in [("get", lambda: make()[k]), ("set", lambda: make().__setitem__(k, 1)), ("del", lambda: make().__delitem__(k))]:
            # (a deque's set and del are below, as statements)
            if label == "get" or name in ("bytearray", "list", "array", "memoryview"):
                show(f"{name} {label} [{k!r}]", f)
    show(f"{name} slice of floats", lambda: make()[1.0:2])
    show(f"{name} slice step 0", lambda: make()[::0])


# assignment and deletion as statements, whose errors are not always those of the methods
def put(o, k):
    o[k] = 1
    return o


def cut(o, k):
    del o[k]
    return o


for name, make in SEQS[:3] + [("memoryview", SEQS[-1][1]), ("deque", lambda: collections.deque("abc"))]:
    for k in (1, -1, True, 1.0, "a", None, (1,), 99, -99, 2**70, -(2**70), Steps(1)):
        label = "Steps" if isinstance(k, Steps) else repr(k)
        show(f"{name}[{label}] = 1", lambda: plain(put(make(), k)))
        show(f"del {name}[{label}]", lambda: plain(cut(make(), k)))


# an array whose value re-sizes it
def shrink(i, do):
    a = array.array("b", b"abcd")
    try:
        a[i] = Resizing(5, lambda: do(a))
    except IndexError as e:
        return str(e), a
    return a


show("array shrunk by its value", lambda: shrink(2, lambda a: a.__delitem__(slice(1, None))))
show("array grown by its value", lambda: shrink(2, lambda a: a.extend(a)))


# what an argument's __buffer__ may do to the object the method belongs to, and the flags it is asked with
class Hook:
    def __init__(self, do, data=b"b"):
        self.do = do
        self.data = data

    def __buffer__(self, flags):
        self.do()
        return memoryview(self.data)


class Simple:
    def __buffer__(self, flags):
        if flags & 4:
            raise BufferError("simple only, not %d" % flags)
        return memoryview(b"b")


class Flags:
    """keeps the flags asked for, and "r" for each release"""

    data = memoryview(b"b")

    def __init__(self):
        self.flags = []

    def __buffer__(self, flags):
        self.flags.append(flags)
        return self.data

    def __release_buffer__(self, view):
        self.flags.append("r")


class Strided(Flags):
    data = memoryview(b"bcb")[::2]


OPERATIONS = [
    "b+x",
    "b.__iadd__(x)",
    "x in b",
    "b.find(x)",
    "b.rfind(x)",
    "b.index(x)",
    "b.rindex(x)",
    "b.count(x)",
    "b.split(x)",
    "b.rsplit(x)",
    "b.strip(x)",
    "b.lstrip(x)",
    "b.rstrip(x)",
    "b.partition(x)",
    "b.rpartition(x)",
    "b.replace(x,b'q')",
    "b.replace(b'b',x)",
    "b.removeprefix(x)",
    "b.removesuffix(x)",
    "b.startswith(x)",
    "b.endswith(x)",
    "b.startswith((b'q',x))",
    "b.join([x])",
    "b.join([b'z',x])",
    "b.translate(x)",
    "b.translate(None,x)",
    "b.extend(x)",
    "b.__setitem__(slice(1),x)",
    "b % 1",
    "b'%s' % x",
    "bytearray(b'%s') % x",
    "b == x",
    "b < x",
    "b.center(9,x)",
    "b.ljust(9,x)",
    "str(x,'ascii')",
    "bytes(x)",
    "bytearray(x)",
    "b.fromhex(x)",
    "int(x)",
    "float(x)",
    "memoryview(b).__setitem__(slice(1),x)",
    "memoryview(bytearray(b'abab'))[:1]==x",
    "re.findall(b'b',x)",
    "re.sub(b'b',x,b'b')",
    "re.sub(b'b',b'c',x)",
    "b.find(x,0,2)",
    "b.maketrans(x,x)",
    "b.splitlines(x)",
    "b.hex(x)",
    "b.insert(0,x)",
    "b.count(x,1)",
]
# (CPython puts the bytes of the first after a length read too early; Sagebrush lets a bytearray be re-sized under a
# memoryview (design/python-deviations.md); CPython asks re.sub's strided template once more)
SKIPPED = {("b.extend(x)", "grow"), ("memoryview(b).__setitem__(slice(1),x)", "grow"), ("memoryview(b).__setitem__(slice(1),x)", "clear"), ("re.sub(b'b',x,b'b')", "strided")}
for T in (bytearray, bytes):
    for op in OPERATIONS:
        for kind, new in [("grow", lambda b: Hook(lambda: b.extend(b"XYZ"))), ("clear", lambda b: Hook(lambda: b.clear())), ("simple", lambda b: Simple()), ("flags", lambda b: Flags()), ("strided", lambda b: Strided())]:
            if T is bytes and kind in ("grow", "clear"):
                continue
            if (op, kind) in SKIPPED:
                continue
            b = T(b"abab")
            x = new(b)
            try:
                r = eval(op)
                if type(r) is tuple:
                    r = r[0], r[2]
            except Exception as e:
                r = type(e).__name__ + " " + str(e)
            free = True
            if T is bytearray:
                try:
                    b.append(1)
                except BufferError:
                    free = False
            print(T.__name__, op, kind, "->", re.sub("0x[0-9a-f]+", "0x", ascii(r)), bytes(b), free, getattr(x, "flags", "-"))

# pieces found from the right
for make in (str, lambda s: s.encode(), lambda s: bytearray(s.encode())):
    for text in ("a,,,b", ",,,", "", ",", "aXbXc", "aaaaa", ",,,,,x"):
        for sep in (",,", ",", "aa", "X", "aXb"):
            for n in (-1, 0, 1, 2):
                print(type(make("")).__name__, "rsplit", text, sep, n, make(text).rsplit(make(sep), n), make(text).split(make(sep), n))

# a search that starts past where it ends
for pos, end in ((3, 1), (1, 1), (0, 0), (5, 3), (2, 9), (9, 2), (3, 3)):
    # (CPython's match("") finds one all the same, against its documentation: design/python-deviations.md)
    for pattern in ("", "b*", "$", "c") if pos <= end else ("b*", "$", "c"):
        p = re.compile(pattern)
        print("re", repr(pattern), pos, end, [getattr(p, m)("abc", pos, end) for m in ("search", "match", "fullmatch")], p.findall("abc", pos, end), list(p.finditer("abc", pos, end)))


# a bytes subclass with a __buffer__ of its own: which methods ask it
class Own(bytes):
    def __buffer__(self, flags):
        return memoryview(b"b")


class NoView:
    def __buffer__(self, flags):
        return b"b"


for op in OPERATIONS:
    for T in (bytes, bytearray):
        for x in (Own(b"q"), NoView()):
            b = T(b"abqab")
            show(f"{T.__name__} {op} {type(x).__name__}", lambda: re.sub("0x[0-9a-f]+", "0x", ascii(eval(op))) if "partition" not in op else eval(op)[::2])
# (long separators that repeat: linear)
for sep, text in (("a" * 3000 + "b", "a" * 200000), ("a" * 3000, "a" * 200000), ("ab" * 1500 + "a", "ab" * 100000)):
    print([len(p) for p in text.rsplit(sep)][:5], [len(p) for p in text.encode().rsplit(sep.encode(), 2)])


# a memoryview against, and assigned from, an object with a buffer
class Text(str):
    def __buffer__(self, flags):
        return memoryview(b"ab")


class Ints:
    def __buffer__(self, flags):
        return memoryview(array.array("i", [1, 2]))


class Broken:
    def __buffer__(self, flags):
        raise ValueError("broken")


for name, x in [("text", Text("q")), ("ints", Ints()), ("broken", Broken()), ("own", Own(b"q")), ("strided", Strided()), ("flags", Flags()), ("simple", Simple())]:
    for m in (memoryview(b"ab"), memoryview(b"b"), memoryview(array.array("i", [1, 2]))):
        show(f"memoryview {m.format}{len(m)} {name}", lambda: (m == x, x == m, m != x, getattr(x, "flags", None)))
    show(f"memoryview set {name}", lambda: (m := memoryview(bytearray(b"zz")), m.__setitem__(slice(None), x), bytes(m))[2])


# numbers read from the subclasses of str and bytes
class PlainStr(str):
    pass


class StrInt(str):
    def __int__(self):
        return 42


class StrBuffer(str):
    def __buffer__(self, flags):
        return memoryview(b"7")


class PlainBytes(bytes):
    pass


class BytesInt(bytes):
    def __int__(self):
        return 42


class BytesIndex(bytearray):
    def __index__(self):
        return 43


class BytesBuffer(bytes):
    def __buffer__(self, flags):
        return memoryview(b"7")


for f in (int, float, complex, lambda x: int(x, 16), lambda x: int(x, 0), lambda x: complex(x, 1), lambda x: complex(1, x), abs, hash):
    for T in (PlainStr, StrInt, StrBuffer):
        for v in ("5", " -12 ", "x", "", "1_0", "0x1f"):
            show(f"{getattr(f, '__name__', '')} {T.__name__} {v!r}", lambda: f(T(v)) if f is not hash else f(T(v)) == f(v))
    for T in (PlainBytes, BytesInt, BytesIndex, BytesBuffer):
        for v in (b"5", b"x"):
            show(f"{getattr(f, '__name__', '')} {T.__name__} {v!r}", lambda: f(T(v)) if f is not hash else None)


# each buffer held from its taking to the result, which reads it as it is then; the order of takings and releases
class Logged:
    def __init__(self, name, data, on_get=None, on_release=None):
        self.name, self.data, self.on_get, self.on_release = name, bytearray(data), on_get, on_release

    def __buffer__(self, flags):
        LOG.append("get " + self.name)
        if self.on_get:
            self.on_get()
        return memoryview(self.data)

    def __release_buffer__(self, view):
        LOG.append("release " + self.name)
        if self.on_release:
            self.on_release()
        self.data[:] = b"?" * len(self.data)


def logged(what, f):
    LOG.clear()
    show(what, lambda: (f(), list(LOG)))
    show(what + " log", lambda: list(LOG))


LOG = []
FULL = bytes(range(256))
for T in (bytes, bytearray):
    r = T(b"abcab")
    n = T.__name__
    logged(f"{n} translate", lambda: r.translate(Logged("table", FULL), Logged("delete", b"b")))
    logged(f"{n} translate short", lambda: r.translate(Logged("table", b"x"), Logged("delete", b"b")))
    logged(f"{n} translate bad", lambda: r.translate(Logged("table", FULL), 5))
    logged(f"{n} translate late", lambda: r.translate(t := Logged("table", FULL), Logged("delete", b"b", lambda: t.data.__setitem__(97, 65))))
    logged(f"{n} maketrans", lambda: r.maketrans(Logged("from", b"a"), Logged("to", b"b"))[90:100])
    logged(f"{n} maketrans late", lambda: r.maketrans(x := Logged("from", b"a"), Logged("to", b"b", lambda: x.data.__setitem__(0, 98)))[90:100])
    logged(f"{n} maketrans bad", lambda: r.maketrans(Logged("from", b"a"), 5))
    logged(f"{n} maketrans lengths", lambda: r.maketrans(Logged("from", b"a"), Logged("to", b"")))
    logged(f"{n} join", lambda: r.join([Logged("1", b"x"), b"q", Logged("2", b"y"), bytearray(b"z")]))
    logged(f"{n} join late", lambda: r.join([x := Logged("1", b"x"), Logged("2", b"y", lambda: x.data.__setitem__(0, 98))]))
    logged(f"{n} join bad", lambda: r.join([Logged("1", b"x"), 5, Logged("2", b"y")]))
    for name in ("replace", "strip", "split", "rsplit", "removeprefix", "removesuffix", "find", "rfind", "index", "count", "startswith", "endswith"):
        rest = (b"_",) if name == "replace" else ()
        logged(f"{n} {name}", lambda: getattr(r, name)(Logged("1", b"ab"), *rest))
        logged(f"{n} {name} absent", lambda: getattr(r, name)(Logged("1", b"zz"), *rest))
    logged(f"{n} replace two", lambda: r.replace(Logged("old", b"a"), Logged("new", b"z"), 1))
    logged(f"{n} replace bad", lambda: r.replace(Logged("old", b"a"), 5, 1))
    logged(f"{n} replace late", lambda: r.replace(x := Logged("old", b"a"), Logged("new", b"z", lambda: x.data.__setitem__(0, 98)), 1))
    logged(f"{n} startswith tuple", lambda: r.startswith((Logged("1", b"x"), Logged("2", b"a"), Logged("3", b"a"))))
    logged(f"{n} partition", lambda: r.partition(Logged("1", b"b"))[::2])
    logged(f"{n} in", lambda: Logged("1", b"b") in r)
    logged(f"{n} add", lambda: r + Logged("1", b"b"))
    # a later argument that writes into, re-sizes or releases an earlier one
    for kind, new in (("bytearray", lambda: bytearray(b"a")), ("memoryview", lambda: memoryview(bytearray(b"a"))), ("array", lambda: array.array("b", b"a")), ("array view", lambda: memoryview(array.array("b", b"a"))), ("subclass", lambda: Logged("x", b"a"))):
        for do in ("write", "resize", "release"):
            for place in (0, 1):
                x = new()
                base = getattr(x, "obj", getattr(x, "data", x))

                def act():
                    if do == "write":
                        base[0] = 98
                    elif do == "resize":
                        base.append(99) if hasattr(base, "append") else None
                    elif isinstance(x, memoryview):
                        x.release()

                args = [b"a", b"-"]
                args[place] = x
                logged(f"{n} replace {kind} {do} {place}", lambda: r.replace(*args, Resizing(5, act)))
                # (a view kept, which CPython counts and Sagebrush does not: design/python-deviations.md)
                if do == "write" or not isinstance(x, memoryview):
                    logged(f"{n} replace {kind} {do} {place} after", lambda: (act(), len(base)))

b = bytearray(b"abc")
show("join holds the receiver", lambda: b.join(b.extend(b"x") or b"q" for i in range(2)))
show("join released it", lambda: b.extend(b"x") or b)


# re.sub: the count, the template, the subject held through every callback, and only then the pieces joined
class Count:
    def __index__(self):
        LOG.append("count")
        return 0


logged("sub order", lambda: re.compile(b"a").sub(Logged("template", b"x"), Logged("subject", b"aba"), count=Count()))
logged("sub callback", lambda: re.sub(b"a", lambda m: LOG.append("call") or Logged("piece", b"q"), Logged("subject", b"aba")))
logged("sub callback error", lambda: re.sub(b"a", lambda m: 1 // 0, Logged("subject", b"aba")))
show("sub errors", lambda: re.compile(b"a").sub(5, 5))
show("sub errors template", lambda: re.compile(b"a").sub("x", 5))
show("sub errors group", lambda: re.compile(b"a").sub(b"\\5", 5))
for name, do in (("append", lambda: b.append(1)), ("clear", lambda: b.clear())):
    b = bytearray(b"aba")
    show(f"sub {name}", lambda: re.sub(b"a", lambda m: do(), b))
    show(f"sub {name} mapped", lambda: re.sub(b"a", lambda m: do(), memoryview(b)))
    show(f"sub {name} after", lambda: (b.append(1), b))
m = memoryview(bytearray(b"aba"))
show("sub release", lambda: re.sub(b"a", lambda k: m.release(), m))
show("sub release after", lambda: m.release())


# memoryviews: the shape, the items and the bytes
class View:
    def __init__(self, view):
        self.view = view

    def __buffer__(self, flags):
        LOG.append("get")
        return self.view

    def __release_buffer__(self, view):
        LOG.append("release")


class Tuple(tuple):
    def __index__(self):
        return 1


scalar = memoryview(b"a").cast("B", [])
nan = array.array("d", [float("nan"), 1.0])
half = memoryview(b"\0<\0|\0~").cast("e")
views = [("a", memoryview(b"a")), ("scalar", scalar), ("ab", memoryview(b"ab")), ("signed", memoryview(b"a").cast("b")), ("char", memoryview(b"a").cast("c")), ("bool", memoryview(b"a").cast("?")), ("true", memoryview(b"\1").cast("?")), ("nan", memoryview(nan)), ("half", half), ("halves", memoryview(array.array("d", [1.0, float("inf")]))), ("half two", half[:2]), ("array", array.array("B", b"a")), ("bytearray", bytearray(b"a")), ("back", memoryview(b"ba")[::-1]), ("ints", memoryview(array.array("i", [1, 2]))), ("shorts", memoryview(array.array("h", [1, 2])))]
for n, x in views:
    if isinstance(x, memoryview):
        show(f"view {n} shape", lambda: (memoryview(View(x)).shape, memoryview(View(x)).ndim, memoryview(View(x)).tolist() if n != "nan" else None))
        logged(f"view {n} equal", lambda: [(k, x == y, x != y, x == View(memoryview(y))) for k, y in views])
        w = memoryview(bytearray(b"zz"))
        logged(f"view {n} assigned", lambda: (w.__setitem__(slice(0, 1), x), bytes(w)))
        logged(f"view {n} assigned by its class", lambda: (w.__setitem__(slice(0, 1), View(x)), bytes(w)))
gone = memoryview(b"a")
gone.release()
logged("released equal", lambda: (gone == gone, gone == View(scalar), gone != 5, memoryview(b"a") == gone))
logged("released set", lambda: gone.__setitem__(slice(None), View(scalar)))
show("tuple key", lambda: (memoryview(b"abc")[Tuple((0,))], (w := memoryview(bytearray(3))).__setitem__(Tuple((0,)), 7), bytes(w)))
show("tuple keys", lambda: memoryview(b"abc")[Tuple((0, 1, 2))])
w = memoryview(bytearray(6)).cast("e")
for v in (1.5, -0.0, 65504, 65520, 1e9, "a", 10**400, float("nan"), float("-inf"), 2**-24, 2**-26, Steps(2)):
    show(f"half set {v if not isinstance(v, Steps) else 'index'}", lambda: (w.__setitem__(1, v), bytes(w)))
# (a float's bits, a signaling NaN's too, go as they are)
bits = array.array("Q", [0x7FF0000000000001, 0xFFF8000000000123, 0x3FF0000000000000])
source = memoryview(bits).cast("B").cast("d")
target = array.array("d", [0.0] * 3)
memoryview(target)[:] = source
show("bits", lambda: [hex(v) for v in array.array("Q", target.tobytes())])
memoryview(target)[::-1] = source
show("bits reversed", lambda: [hex(v) for v in array.array("Q", target.tobytes())])
w = memoryview(bytearray(b"\2\3")).cast("?")
w[:] = memoryview(b"\5\6").cast("?")
show("bools", lambda: bytes(w))
w = memoryview(bytearray(b"abcdef"))
w[1:] = w[:-1]
show("overlap", lambda: bytes(w))
w[::2] = w[::-2]
show("overlap strides", lambda: bytes(w))
base = bytearray(b"ab")
logged("slice order", lambda: (memoryview(bytearray(b"zz")).__setitem__(slice(Resizing(0, lambda: LOG.append("index")), None), Logged("source", b"ab"))))
show("source re-sized", lambda: memoryview(bytearray(b"zz")).__setitem__(slice(Resizing(0, lambda: base.append(1)), None), base))
source = memoryview(b"ab")
show("source released", lambda: memoryview(bytearray(b"zz")).__setitem__(slice(Resizing(0, source.release), None), source))
w = memoryview(bytearray(b"zz"))
show("target released", lambda: w.__setitem__(slice(Resizing(0, w.release), None), b"ab"))
w = memoryview(bytearray(b"zz"))
show("target released by the value", lambda: w.__setitem__(0, Resizing(5, w.release)))


# array items: append, insert and extend convert twice, the second to be stored; the index of insert first
class Twice:
    def __init__(self, *values, do=None):
        self.values, self.do, self.calls = list(values), do, 0

    def __index__(self):
        self.calls += 1
        LOG.append("value")
        if self.do:
            self.do(self.calls)
        v = self.values[min(self.calls, len(self.values)) - 1]
        if isinstance(v, Exception):
            raise v
        return v


class TwiceFloat(Twice):
    __float__ = lambda self: float(self.__index__())


for tc in "bBhiIlLqQfd":
    a = array.array(tc, [1, 2, 3])
    for name, f in (("append", lambda v: a.append(v)), ("insert", lambda v: a.insert(1, v)), ("insert end", lambda v: a.insert(99, v)), ("insert back", lambda v: a.insert(-1, v)), ("extend", lambda v: a.extend([v])), ("extend iterator", lambda v: a.extend(iter([v]))), ("fromlist", lambda v: a.fromlist([v])), ("item", lambda v: a.__setitem__(0, v))):
        logged(f"array {tc} {name}", lambda: (f(TwiceFloat(5, 6)), a))
        logged(f"array {tc} {name} bad", lambda: (f("x"), a))
        show(f"array {tc} {name} bad after", lambda: a)
    for name, f in (("list", lambda v: array.array(tc, [v])), ("tuple", lambda v: array.array(tc, (v,))), ("iterator", lambda v: array.array(tc, iter([v]))), ("dict", lambda v: array.array(tc, {v: 1}))):
        logged(f"array {tc} from {name}", lambda: f(TwiceFloat(5, 6)))
a = array.array("i", [1, 2, 3])
logged("insert order", lambda: (a.insert(Resizing(1, lambda: LOG.append("index")), Twice(7)), a))
logged("insert bad order", lambda: a.insert("x", Twice(7)))
logged("insert range", lambda: (a.insert(0, Twice(1, 2**40)), a))
show("insert range after", lambda: (len(a), a[1:]))
a = array.array("i", [1, 2, 3, 4])
show("insert popping", lambda: (a.insert(1, Twice(7, do=lambda k: a.pop() if k == 2 else None)), a))
a = array.array("i", [1, 2, 3, 4])
show("insert cut", lambda: (a.insert(3, Twice(7, do=lambda k: a.__delitem__(slice(1, None)) if k == 2 else None)), a))
show("insert cut after", lambda: a)
a = array.array("i", [1, 2, 3, 4])
show("insert grown", lambda: (a.insert(1, Twice(7, do=lambda k: a.extend([8, 9]) if k == 1 else None)), a))
a = array.array("i", [1, 2, 3, 4])
show("append grown", lambda: (a.append(Twice(7, do=lambda k: a.extend([8, 9]) if k == 1 else None)), a))
show("append grown after", lambda: a)


# a subclass's own __buffer__, everywhere a buffer is read
class OwnArray(array.array):
    def __buffer__(self, flags):
        return memoryview(b"9")


class OwnBytearray(bytearray):
    def __buffer__(self, flags):
        return memoryview(b"9")


class OwnBytes(bytes):
    def __buffer__(self, flags):
        return memoryview(b"9")


for x in (OwnArray("b", b"5"), OwnBytearray(b"5"), OwnBytes(b"5")):
    n = type(x).__name__
    for name, f in (("int", int), ("float", float), ("str", lambda x: str(x, "ascii")), ("bytes", bytes), ("bytearray", bytearray), ("equal 9", lambda x: memoryview(b"9") == x), ("equal 5", lambda x: memoryview(b"5") == x), ("assigned", lambda x: ((w := memoryview(bytearray(1))).__setitem__(slice(None), x), bytes(w))), ("join", lambda x: b"-".join([x, x])), ("find", lambda x: b"59".find(x)), ("startswith", lambda x: b"59".startswith(x)), ("replace", lambda x: b"59".replace(x, b"-")), ("translate", lambda x: b"59".translate(None, x))):
        show(f"{n} {name}", lambda: f(x))


# int() of what has several ways: __int__, __index__, a str's or buffer's text; never __trunc__ before them
class TruncStr(str):
    def __trunc__(self):
        return 4


class TruncArray(array.array):
    def __trunc__(self):
        return 4


class OnlyTrunc:
    def __trunc__(self):
        return 4


class IndexArray(array.array):
    def __index__(self):
        return 6


class IntArray(IndexArray):
    def __int__(self):
        return 8


for f in (int, float):
    show(f"{f.__name__} ways", lambda: f(TruncStr("9")))
    show(f"{f.__name__} ways none", lambda: f(OnlyTrunc()))
    show(f"{f.__name__} ways array", lambda: f(TruncArray("b", b"9")))
    show(f"{f.__name__} ways index", lambda: f(IndexArray("b", b"9")))
    show(f"{f.__name__} ways int", lambda: f(IntArray("b", b"9")))
    logged(f"{f.__name__} logged", lambda: f(Logged("text", b" 12 ")))
    show(f"{f.__name__} strided", lambda: f(memoryview(b"1_2_")[::2]))
    show(f"{f.__name__} released", lambda: f(gone))


# __index__ of an array's item that gives no int; a replacement read after the subject's buffer is taken
for tc in "biQ":
    a = array.array(tc, [1])
    show(f"array {tc} float index", lambda: a.append(Steps(1.5)))
    show(f"array {tc} second float index", lambda: a.append(Steps(1, 1.5)))
    show(f"array {tc} text index", lambda: a.__setitem__(0, Steps("x")))
for new in (bytearray, lambda b: memoryview(bytearray(b)), lambda b: array.array("b", b)):
    y = new(b"1")
    show(f"sub replacement {type(y).__name__}", lambda: re.sub(b"a", y, Logged("subject", b"1,a", lambda: y.__setitem__(0, 99))))
    show(f"sub replacement {type(y).__name__} again", lambda: (re.sub(b"a", y, b"aba"), re.subn(b"a*", y, b"baac"), re.sub(b"a", new(b"[\\g<0>]"), b"aba")))
