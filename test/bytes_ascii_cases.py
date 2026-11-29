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
