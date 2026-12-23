# Text read by the standard library, each result CPython 3.14.10's (python3 -I test/text_inputs_cases.py): base64's
# base-32 and base-85 functions, re's global flags after a comment or blanks, and input() from the sys.stdin of the
# moment (#22455).
import base64
import binascii
import io
import random
import re
import sys
from contextlib import redirect_stdout


def show(l, f):
    try: print(l, "->", ascii(f()))
    except BaseException as e: print(l, "->", type(e).__name__, ascii(str(e))[:200])


print("== base 32 and base 85")
ENC = ["b32encode", "b32hexencode", "a85encode", "b85encode", "z85encode"]
DEC = ["b32decode", "b32hexdecode", "a85decode", "b85decode", "z85decode"]
rnd = random.Random(5)
DATA = [b"", b"a", b"ab", b"abc", b"abcd", b"abcde", b"\0", b"\0" * 4, b"\0" * 9, b" " * 4, b" " * 6, b"\xff" * 8, bytearray(b"hello world"), memoryview(b"xyz"), bytes(range(256)), "str", None, 5, [1]]
for f in ENC:
    for d in DATA:
        show(f + " " + ascii(d if not isinstance(d, memoryview) else "view"), lambda: getattr(base64, f)(d))
for f, g in zip(ENC, DEC):
    ok = 0
    for k in range(300):
        d = bytes(rnd.choice([0, 32, 255, rnd.randrange(256)]) for _ in range(rnd.randrange(30)))
        ok += getattr(base64, g)(getattr(base64, f)(d)) == d
    print(g, "gives back", ok)
TEXT = [b"", "", "MFRGG===", b"MFRGG===", "mfrgg===", "MFRGG", "MFRGG==", "M=======", "MF======", "MFR=====", "MFRG====", "MFRGGZA=", "MFRGGZDF", "MFRGGZDFM", "========", "MF==RG==", "M1RGG0==", "\xe9", b"\xe9" * 8, "00000000", "0", "00", "000", "~~~~~", "|NsC0", "|NsC1", "{{{{{", "ab cd", "ab\ncd", "z", "az", "zz!", "y", "yy", "ay", "<~87cUR~>", "87cUR~>", "<~87cUR", "s8W-!", "s8W-\"", "uuuuu", "!!", "!", "~", "v", "\x7f", "HelloWorld", "nm=QNzY&b1A+]nf", None, 5, bytearray(b"MFRGG===")]
for g in DEC:
    for t in TEXT:
        show(g + " " + ascii(t), lambda: getattr(base64, g)(t))
for t in ["mfrgg===", "MFRGG===", "M1RGG0==", "\u0131======="]:
    show("casefold " + ascii(t), lambda: base64.b32decode(t, True)); show("hex casefold " + ascii(t), lambda: base64.b32hexdecode(t, casefold=True))
    for m in ["I", "L", b"L", "IL", "\xe9", 1]:
        show("map01 " + ascii((t, m)), lambda: base64.b32decode(t, map01=m))
for d in [b"", b"a", b"\0" * 5, b" " * 9, bytes(range(40))]:
    for kw in [{"foldspaces": True}, {"wrapcol": 1}, {"wrapcol": 7}, {"pad": True}, {"adobe": True}, {"adobe": True, "wrapcol": 1}, {"adobe": True, "wrapcol": 10, "pad": True, "foldspaces": True}]:
        show("a85encode " + ascii((d, kw)), lambda: base64.a85encode(d, **kw))
    show("b85 pad " + ascii(d), lambda: base64.b85encode(d, pad=True))
for t, kw in [("<~87cUR~>", {"adobe": True}), ("87cUR~>", {"adobe": True}), ("87cUR", {"adobe": True}), ("yy", {"foldspaces": True}), ("!y", {"foldspaces": True}), ("8.7", {"ignorechars": b"."}), ("8 7", {"ignorechars": b""})]:
    show("a85decode " + ascii((t, kw)), lambda: base64.a85decode(t, **kw))
for d in [b"", b"abc", bytes(range(200))]:
    e, f = io.BytesIO(), io.BytesIO()
    base64.encode(io.BytesIO(d), e); base64.decode(io.BytesIO(e.getvalue()), f)
    print(e.getvalue(), f.getvalue() == d)
print(sorted(base64.__all__))
print([(f, getattr(base64, f).__module__, getattr(base64, f).__qualname__, bool(getattr(base64, f).__doc__)) for f in ENC + DEC], all(f in dir(base64) for f in base64.__all__))
ns = {}
exec("from base64 import *; from base64 import b32encode as e", ns)
print(ns["a85decode"] is base64.a85decode, ns["e"] is base64.b32encode, hasattr(base64, "b64"))
show("missing", lambda: base64.b33encode)
encode = base64.b32encode
del base64.b32encode
print(hasattr(base64, "b32encode"))
base64.b32encode = encode

print("== global flags")
P = ["# c\\\n(?i)a", "(?x)# c\\\n(?i)a", "# \\\n(?i)*", "# \\", "# \\\\\n(?i)a", " (?i)a", "\n\t(?i) a", "# c\n(?i)a", "(?#c)(?i)a", "(?i)(?#c)(?s)a", "(?x) (?i)a", "(?x) # c\n (?i) a # d", "(?x)(?#c) (?i)a", " (?x) a", "a(?i)b", "(?:)(?i)a", "((?i)a)", "a|(?i)b", "(?i)|(?s)a", " (?i)|b", "(?#c", "(?#c)(?", "(?#a\\)b)(?i)a", " (?L)a", "(?#c)(?au)a", " (?z)a", " (?i", " (?i-s)a", " (?i:a)b", "(?#x)(?i:a)b", "# c (?i)a", "\xa0(?i)a", "\x0b\x0c(?i)a", "\x1c(?i)a", " (?i)*", "(?i) *", " (?i) ", "\\ (?i)a", "(?#c)", "[ ](?i)a", " \U0001f600(?i)a", "(?#\U0001f600)(?z)a"]
for p in P:
    for f in 0, re.X, re.X | re.A:
        for q in (p, p.encode("utf-8")):
            def go():
                r = re.compile(q, f); s = "AB aB (Ab" if isinstance(q, str) else b"AB aB (Ab"
                return r.flags, r.pattern, r.groups, [m.span() for m in r.finditer(s)][:9]
            show("%r %d" % (ascii(q), f), go)

print("== input()")


class B(bytes):
    def endswith(self, *a):
        return False

    def __len__(self):
        return 0


class S2(str):
    def endswith(self, *a):
        return False

    def __len__(self):
        return 0


class P2:
    def __str__(self):
        return S2("x")


class Types:
    def write(self, s):
        TYPES.append((type(s).__name__, str.__str__(s)))


TYPES = []
for make in [lambda: B(b"x\n"), lambda: B(b"x"), lambda: B(b""), lambda: B(b"\n"), lambda: bytearray(b"x\n"), lambda: S2("y\n"), lambda: S2("y"), lambda: S2("")]:
    k = sys.stdin, sys.stdout
    sys.stdin, sys.stdout = type("I", (), {"readline": lambda s: make()})(), Types()
    try:
        r = input(P2())
    except Exception as x:
        r = x
    finally:
        sys.stdin, sys.stdout = k
    print(type(r).__name__, r if isinstance(r, Exception) else ascii(bytes.__repr__(r) if isinstance(r, bytes) else str.__str__(r)), TYPES)
    TYPES.clear()
old = sys.stdin
def w(x, *a):
    sys.stdin = x; out, sys.stdout = sys.stdout, io.StringIO()
    try:
        try: r = input(*a)
        finally: t = sys.stdout.getvalue(); sys.stdout = out; sys.stdin = old
    except BaseException as e: return type(e).__name__, str(e), t
    return r, t
class R:
    def __init__(s, v): s.v = v
    def readline(s, *a):
        if isinstance(s.v, BaseException): raise s.v
        return s.v

class NR: pass
class S(str): pass


for l, x in [("two", io.StringIO("ab\ncd\n")), ("no end", io.StringIO("ab")), ("empty", io.StringIO("")), ("blank", io.StringIO("\n")), ("crlf", io.StringIO("a\r\n")), ("bytes", io.BytesIO(b"a\n")), ("none", None), ("int", R(3)), ("bytes2", R(b"q\n")), ("no readline", NR()), ("raises", R(ValueError("v"))), ("eof", R(EOFError())), ("sub", R(S("ab\n"))), ("textio", io.TextIOWrapper(io.BytesIO(b"x y\nz"))), ("empty bytes", R(b""))]:
    print(l, ascii(w(x)), ascii(w(x, "p? ")) if l != "raises" else "once")

class Log:
    def __init__(self, name, error=None):
        self.name, self.error = name, error

    def write(self, s):
        LOG.append((self.name, "write", s))

    def flush(self):
        LOG.append((self.name, "flush"))
        if self.error:
            raise self.error


class Prompt:
    def __str__(self):
        LOG.append("str")
        return "p"


LOG = []
for o, e in [(Log("o"), Log("e")), (Log("o", SystemExit(3)), Log("e", KeyboardInterrupt())), (Log("o", ValueError("v")), Log("e")), (NR(), Log("e"))]:
    k = sys.stdin, sys.stdout, sys.stderr
    sys.stdin, sys.stdout, sys.stderr = io.StringIO("l\n"), o, e
    LOG.clear()
    try:
        r = input(Prompt())
    except BaseException as x:
        r = type(x).__name__ + " " + str(x)
    finally:
        sys.stdin, sys.stdout, sys.stderr = k
    print(ascii(r), LOG)
s = io.StringIO("1\n2\n3\n"); print(w(s, 5), w(s), repr(s.read()), w(s))
def deleted():
    k = sys.stdin; del sys.stdin
    try: return input()
    finally: sys.stdin = k
show("deleted", deleted)
c = io.StringIO("x"); c.close(); print(w(c))
def lost_out():
    k = sys.stdout, sys.stdin; sys.stdin = io.StringIO("z\n"); sys.stdout = None
    try: return input("p")
    finally: sys.stdout, sys.stdin = k
show("no stdout", lost_out); show("two args", lambda: input(1, 2))
sys.stdin = io.StringIO("l1\nl2\n"); f = io.StringIO()
with redirect_stdout(f): v = input("q ")
sys.stdin = old; print(repr(v), repr(f.getvalue()))
