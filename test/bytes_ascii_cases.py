# bytes and bytearray methods by ASCII rules, as CPython 3.14's (the Codex audit EN12b F9): only A-Z and a-z
# are letters and change case, 0-9 digits, space \t \n \r \v \f whitespace, \n \r \r\n line ends; every other byte,
# 0x80-0xff too, is none of them and stays as it is; and a bytearray's repr.  Every byte value through each method, for bytes and
# bytearray, and multi-byte cases.  Compared with CPython line for line by bytes-ascii.test.ts
def show(t, f):
    try:
        print(t, "|", repr(f()))
    except Exception as e:
        print(t, "| !!", type(e).__name__)
CASE = ("upper", "lower", "swapcase", "title", "capitalize")
PRED = ("isdigit", "isalpha", "isalnum", "isspace", "islower", "isupper")
for T in (bytes, bytearray):
    # each byte alone: one line per method, the 256 results joined
    for m in CASE:
        print(T.__name__, m, "|", b"".join(bytes(getattr(T([v]), m)()) for v in range(256)).hex())
    for m in PRED:
        print(T.__name__, m, "|", "".join("1" if getattr(T([v]), m)() else "0" for v in range(256)))
    for m in ("strip", "lstrip", "rstrip"):
        print(T.__name__, m, "|", "".join(str(len(getattr(T([v, 65, v]), m)())) for v in range(256)))
    print(T.__name__, "split", "|", "".join(str(len(T([65, v, 66]).split())) for v in range(256)))
    print(T.__name__, "rsplit", "|", "".join(str(len(T([65, v, 66]).rsplit())) for v in range(256)))
    print(T.__name__, "splitlines", "|", "".join(str(len(T([65, v, 66]).splitlines())) for v in range(256)))
    print(T.__name__, "splitlines keep", "|", "".join(str(len(T([65, v, 66]).splitlines(True))) for v in range(256)))
    for s in (b"hello World", b"HELLO", b"Hello World", b"Hello world", b"hELLO wORLD", b"\xdf\xe9 abc", b"a1b2 C3d4", b"", b"123",
              b"Ab Cd", b"AB", b"A b", b"\xc0Bc", b"Ab\xe9Cd", b"  a b  c  ", b"\ta\x0bb\x0cc\rd\ne", b"a\x1cb\x1dc\x85d\xa0e",
              b"x\r\ny\rz\nw\x0bv\x0cu\x1cq", b"\xb5", b"'s", b"o'neil Dz", b"x\xc0\xdfY", b"\xe9A"):
        o = T(s)
        for m in CASE + PRED:
            show(f"{T.__name__} {m} {s!r}", lambda: getattr(o, m)())
        for m in ("strip", "lstrip", "rstrip", "split", "rsplit", "splitlines"):
            show(f"{T.__name__} {m} {s!r}", lambda: getattr(o, m)())
        for n in (0, 1, 2):
            show(f"{T.__name__} split max {n} {s!r}", lambda: o.split(None, n))
            show(f"{T.__name__} rsplit max {n} {s!r}", lambda: o.rsplit(None, n))
        show(f"{T.__name__} splitlines keep {s!r}", lambda: o.splitlines(keepends=True))
        show(f"{T.__name__} strip chars {s!r}", lambda: o.strip(b" a"))
        show(f"{T.__name__} split sep {s!r}", lambda: o.split(b" "))
    show(f"{T.__name__} type", lambda: type(T(b"ab").upper()).__name__)
    show(f"{T.__name__} isupper arg", lambda: T(b"Ab").isupper(1))
# a bytearray's repr escapes ' whichever quote it chose, as CPython's
for v in (b"'s", b"'\"", b"\\", b"a\"b", b"", b"\x00'\x7f\xff"):
    show(f"repr {v!r}", lambda: (repr(v), repr(bytearray(v))))
# many words: a bounded split's pieces (the rest one piece), and the predicates over a long input
big = b"a " * 1_000_000 + b"tail  "
for T in (bytes, bytearray):
    o = T(big)
    show(f"{T.__name__} big split 1", lambda: [len(p) for p in o.split(None, 1)])
    show(f"{T.__name__} big rsplit 1", lambda: [len(p) for p in o.rsplit(None, 1)])
    show(f"{T.__name__} big split 3", lambda: [bytes(p) for p in o.split(None, 3)[:3]] + [len(o.split(None, 3)[3])])
    show(f"{T.__name__} big rsplit 3", lambda: [len(o.rsplit(None, 3)[0])] + [bytes(p) for p in o.rsplit(None, 3)[1:]])
    show(f"{T.__name__} big split all", lambda: len(o.split()))
    show(f"{T.__name__} big predicates", lambda: (o.isalpha(), o.islower(), o.isupper(), o.isspace(), o.strip()[-4:], T(b"x" * 1_000_000).islower()))
# splitlines' keepends: its truth read once, before the scan, whatever the input; an exception from it propagates
class Raises:
    def __bool__(self):
        raise ValueError("from keepends")
class Flips:
    def __init__(self):
        self.calls = 0
    def __bool__(self):
        self.calls += 1
        return self.calls == 1
for T in (bytes, bytearray):
    for s in (b"\x0b", b"", b"x", b"x\ny", b"x\r\ny\n"):
        show(f"{T.__name__} splitlines raising keepends {s!r}", lambda: T(s).splitlines(Raises()))
        show(f"{T.__name__} splitlines raising keepends= {s!r}", lambda: T(s).splitlines(keepends=Raises()))
        flag = Flips()
        show(f"{T.__name__} splitlines flipping keepends {s!r}", lambda: (T(s).splitlines(flag), flag.calls))
    show(f"{T.__name__} splitlines keepends 2", lambda: T(b"x\ny").splitlines(2))
    show(f"{T.__name__} splitlines keepends []", lambda: T(b"x\ny").splitlines([]))
# a keepends with no __bool__: its truth from __len__, the length through the index protocol (as CPython's
# slot_sq_length; the length's own __bool__ never called), an int subclass its own value, a negative length a ValueError
class Idx:
    def __init__(self, v):
        self.v = v
    def __index__(self):
        return self.v
    def __bool__(self):
        raise ValueError("wrong callback")
    def __repr__(self):
        return f"Idx({self.v})"
class IntSub(int):
    def __bool__(self):
        raise ValueError("wrong callback")
    def __repr__(self):
        return f"IntSub({int(self)})"
class Sized:
    def __init__(self, n):
        self.n = n
    def __len__(self):
        return self.n
for T in (bytes, bytearray):
    for n in (Idx(0), Idx(1), IntSub(0), IntSub(2), -1, 1.0):
        for s in (b"abc", b"x\ny\n"):
            show(f"{T.__name__} splitlines sized keepends {n!r} {s!r}", lambda: T(s).splitlines(keepends=Sized(n)))
for n in (Idx(0), Idx(1), IntSub(0), IntSub(2), -1, 1.0):
    show(f"truth sized {n!r}", lambda: (bool(Sized(n)), not Sized(n), "y" if Sized(n) else "n"))
# excess positional arguments: TypeError, as CPython's, before any is converted
for T in (bytes, bytearray):
    o = T(b" a b \n")
    show(f"{T.__name__} splitlines 2 args", lambda: o.splitlines(False, True))
    show(f"{T.__name__} splitlines 2 args raising", lambda: o.splitlines(Raises(), True))
    for m in ("strip", "lstrip", "rstrip"):
        show(f"{T.__name__} {m} 2 args", lambda: getattr(o, m)(None, None))
        show(f"{T.__name__} {m} 2 args chars", lambda: getattr(o, m)(b" ", b" "))
        show(f"{T.__name__} {m} 1 arg", lambda: getattr(o, m)(None))
    for m in ("split", "rsplit"):
        show(f"{T.__name__} {m} 3 args", lambda: getattr(o, m)(None, 1, None))
        show(f"{T.__name__} {m} 3 args sep", lambda: getattr(o, m)(b" ", 1, None))
        show(f"{T.__name__} {m} 3 args bad", lambda: getattr(o, m)(1.5, "x", None))
        show(f"{T.__name__} {m} 2 args", lambda: getattr(o, m)(None, 1))
    for m in CASE + PRED:
        show(f"{T.__name__} {m} 1 arg", lambda: getattr(o, m)(None))
        show(f"{T.__name__} {m} via type 1 arg", lambda: getattr(T, m)(o, None))
# find and index of one byte (an int, bytes, a bytearray or a memoryview of it) between start and end: negative,
# past either end, reversed, None, bool and huge bounds, a byte past 0x7f; and the longer and empty subjects beside
for T in (bytes, bytearray):
    o = T(b"ab\nc\xff\nd\n")
    for sub in (b"\n", 10, 255, b"\xff", bytearray(b"c"), memoryview(b"d"), b"z", b"", b"\nc", 256, -1):
        for se in ((), (0,), (3,), (-2,), (-100,), (100,), (None,), (True,), (2, 3), (2, 2), (5, 3), (1, -1),
                   (-3, -1), (0, 100), (None, 4), (2**70,), (-2**70, 2**70), (0, False)):
            for m in ("find", "index"):
                show(f"{T.__name__} {m} {sub.tobytes() if isinstance(sub, memoryview) else sub!r} {se!r}", lambda: getattr(o, m)(sub, *se))
