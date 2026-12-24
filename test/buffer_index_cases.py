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
# memoryview (design/python-deviations.md); CPython asks re.sub's strided template once more, and maketrans releases its
# two buffers after taking both)
SKIPPED = {("b.maketrans(x,x)", "flags"), ("b.extend(x)", "grow"), ("memoryview(b).__setitem__(slice(1),x)", "grow"), ("memoryview(b).__setitem__(slice(1),x)", "clear"), ("re.sub(b'b',x,b'b')", "strided")}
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
