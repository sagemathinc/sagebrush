# Buffers, bytes subclasses, integer ranges and source file names whose answers once differed from CPython's: memoryview's
# count and index, re.sub with a buffer its callback writes into again, NaN bits, array's OverflowErrors.
# python3 -I test/bytes_rest_cases.py > test/bytes_rest_cases.out  (CPython 3.14.10)
import array, ast, random, re, struct, warnings
def t(name, f):
    try: r = f()
    except BaseException as e: r = f"{type(e).__name__}: {e}"
    print(name, "->", repr(r))
for c in "bBhHiIlLqQ":
    for v in (-1, 1<<7, 1<<8, 1<<15, 1<<16, 1<<31, 1<<32, 1<<63, 1<<64, -(1<<63)-1, -(1<<70)):
        t(f"array {c} {v}", lambda: array.array(c, [v])[0])
t("mv.count", lambda: memoryview(b"abca").count(97))
t("mv.index", lambda: memoryview(b"abca").index(99))
class B(bytes): pass
for m, a in [("lstrip", (b"x",)), ("rstrip", (b"x",)), ("strip", (b"x",)), ("strip", ()), ("replace", (b"q", b"r")), ("ljust", (0,)), ("center", (0,)), ("zfill", (0,)), ("expandtabs", ()), ("removeprefix", (b"q",)), ("removesuffix", (b"q",)), ("translate", (None,)), ("lower", ())]:
    t(f"B.{m}", lambda: type(getattr(B(b" "), m)(*a)).__name__)
for h in (0x7e01, 0xfe01, 0x7d01, 0x7c01):
    def f():
        a = bytearray(struct.pack("<H", h)); v = memoryview(a).cast("e"); x = v[0]; v[0] = x; return bytes(a).hex(), struct.pack("<e", x).hex()
    t(f"half {h:x}", f)
def ev():
    try: eval(b" '\xe9'")
    except SyntaxError as e: return e.args
t("eval", ev)
class S(str): pass
def sw():
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always"); ast.parse("'\\d'", S("f.py")); compile("'\\d'", S("f.py"), "exec")
        return [type(x.filename).__name__ for x in w]
t("syntaxwarning", sw)
import re
def cb1():
    a = bytearray(b'a')
    class N: __index__ = lambda s: a.__setitem__(slice(None), b'b') or 1
    return b'ab'.replace(memoryview(a), b'z', N())
t("replace stale", cb1)
def cb2():
    r = bytearray(b'x')
    class S:
        __buffer__ = lambda s, f: memoryview(b'a')
        __release_buffer__ = lambda s, v: r.__setitem__(0, 98)
    return re.sub(b'a', r, S())
t("sub release", cb2)
def cb3():
    v = memoryview(b'a'); o = bytearray(b'x')
    class B: __buffer__ = lambda s, f: v
    class I: __index__ = lambda s: v.release() or 0
    m = memoryview(o)
    try: m[I():] = B()
    except BufferError as e: return str(e), bytes(o)
    return bytes(o)
t("mv release", cb3)
M = memoryview
m = M(b"abcabc")
for n, a in [("count", ()), ("count", (1, 2)), ("index", ()), ("index", (97, 1, 4)), ("index", (97, 1)), ("index", (97, -3)), ("index", (97, 0, 100)), ("index", (120,)), ("index", (97, "a")), ("index", (97, 1.0)), ("index", (97, 1<<80)), ("index", (97, -(1<<80))), ("index", (97, None))]:
    t(f"{n}{a}", lambda: getattr(m, n)(*a))
r = M(bytearray(b"abc")); r.release()
t("rel count", lambda: r.count(1)); t("rel index", lambda: r.index(1))
z = M(b"abcd").cast("I").cast("B").cast("I", ())
t("0d count", lambda: z.count(1)); t("0d index", lambda: z.index(1))
f = M(array.array("d", [1.0, float("nan"), 1.0])); n = f[1]
t("float count", lambda: (f.count(1), f.count(n), f.index(1.0, 1), f.count(True)))
t("nan index", lambda: f.index(n))
t("kw", lambda: m.index(value=97)); t("kw2", lambda: m.count(value=97))
t("slice", lambda: (m[::-2].count(99), m[::-1].index(97)))
class E:
    def __init__(s, f): s.f = f
    def __eq__(s, o): s.f(o); return False
log = []; t("eq order", lambda: (m.count(E(log.append)), log))
x = M(b"abc"); t("release in eq", lambda: x.count(E(lambda o: x.release())))
x = M(b"abc"); t("release in eq idx", lambda: x.index(E(lambda o: x.release())))
def boom(o): 1/0
t("eq raises", lambda: m.count(E(boom)))
class EB:
    def __eq__(s, o): return []
t("eq falsy", lambda: m.count(EB()))
class BA(bytearray): pass
class B(bytes): pass
for C in (B, BA):
    for v in (b"", b"a", b"ab c"):
        o = C(v)
        for q, a in [("strip", ()), ("lstrip", (b"z",)), ("rstrip", (b"z",)), ("ljust", (0,)), ("rjust", (0,)), ("center", (0,)), ("zfill", (0,)), ("removeprefix", (b"z",)), ("removesuffix", (b"z",)), ("expandtabs", ()), ("replace", (b"z", b"")), ("replace", (b"a", b"b", 0)), ("replace", (b"", b"b", 0)), ("translate", (None,)), ("translate", (None, b"")), ("upper", ()), ("lower", ()), ("title", ()), ("capitalize", ()), ("swapcase", ()), ("join", ([b"q"],)), ("__add__", (b"",)), ("__mul__", (1,)), ("__getitem__", (slice(None),)), ("partition", (b"z",)), ("rpartition", (b"z",)), ("split", (b"z",)), ("splitlines", ()), ("rsplit", ())]:
            def g():
                r = getattr(o, q)(*a)
                return [type(p).__name__ + "=" * (p is o) for p in r] if isinstance(r, (list, tuple)) else type(r).__name__ + "=" * (r is o)
            t(f"{C.__name__}{v}.{q}{a}", g)
for h in (0x7c01, 0x7e01, 0xfe01, 0xffff, 0x7dff):
    b = struct.pack("<H", h); y = struct.unpack("<e", b)[0]
    t(f"nan {h:x}", lambda: (struct.pack("<d", y).hex(), struct.pack("<f", y).hex(), struct.pack("<e", y).hex()))
for s in ("f87f010000000000", "f8ff000000000100", "7ff0000000000001", "fff4000000000000", "7ff8040000000000"):
    y = struct.unpack(">d", bytes.fromhex(s if s[0] in "7f" and len(s) == 16 else s))[0]
    t(f"pack e {s}", lambda: struct.pack(">e", y).hex())
for s in [b" '\xe9'", b"  \xe9", b"'\xe9'", b"\t'\xe9'", b"\n '\xe9'", b" 1 + '\xe9'", b" \t 1\n+'\xe9'", b" # \xe9", b"  '\xc3\xa9' '\xe9'"]:
    for md in ("eval", "exec"):
        def h():
            try:
                compile(s, "f", md)
            except SyntaxError as e: return e.args
        t(f"src {s} {md}", h)
    def h2():
        try: eval(s)
        except SyntaxError as e: return e.args
    t(f"eval {s}", h2)

for fm, sz in (("e",2),("f",4),("d",8)):
    for hx in ("7c01","fe01","7dff","7f800001","ffc00001","7ff0000000000001","fff8000000000001","7ff4000000000000"):
        b = bytes.fromhex(hx)
        if len(b) != sz: continue
        w = M(bytearray(b[::-1])).cast(fm); o = M(bytearray(sz)).cast(fm)
        def g():
            x = w[0]; o[0] = x
            return struct.pack(">d", x).hex(), o.tobytes()[::-1].hex(), struct.pack(">d", w.tolist()[0]).hex(), struct.pack(">d", next(iter(w))).hex()
        t(f"mv {fm} {hx}", g)
        if fm == "f":
            ar = array.array(fm); ar.frombytes(b[::-1])
            def g2():
                x = ar[0]; ar2 = array.array(fm, [x]); return struct.pack(">d", x).hex(), ar2.tobytes()[::-1].hex()
            t(f"array {fm} {hx}", g2)
for c, vs in (("b",(-129,-32768,-32769,-(1<<31)-1,-(1<<63))),("B",(-200,-(1<<63))),("h",(-32769,-(1<<31)-1,-(1<<63))),("H",(-(1<<31),-(1<<31)-1,(1<<31)-1,1<<62)),("i",(-(1<<31)-1,-(1<<63))),("I",((1<<64)-1,))):
    for v in vs:
        def g():
            a = array.array(c, [0]); a[0] = v
        t(f"arr {c} {v}", g)
def reuse():
    buf = bytearray(b"0")
    def f(m): buf[0] += 1; return buf
    return re.sub(b"a", f, b"a-a-a"), re.subn(b"a", f, b"a-a")
t("sub reuse", reuse)
def reuse2():
    ar = array.array("B", b"0")
    def f(m): ar[0] += 1; return memoryview(ar)
    return re.sub(b"a", f, b"a-a-a")
t("sub reuse mv", reuse2)
def grow():
    buf = bytearray(b"")
    def f(m): buf.append(65); return buf
    return re.sub(b"a", f, b"a-a-a")
t("sub grow", grow)
def lit():
    r = bytearray(b"x")
    class S:
        __buffer__ = lambda s, f: memoryview(b"a-a")
        def __release_buffer__(s, v): r[:] = b"long"
    return re.sub(b"a", r, S())
t("sub lit", lit)
t("sub bad", lambda: re.sub(b"a", lambda m: "s", b"a"))
t("sub bad2", lambda: re.sub(b"a", lambda m: 5, b"a-a"))
def relv():
    vs = []
    def f(m): v = memoryview(b"q"); vs.append(v); return v
    def f2(m):
        for v in vs: v.release()
        return f(m)
    return re.sub(b"a", f2, b"a-a")
t("sub released", relv)
def selfa():
    a = bytearray(b"abcdef"); a[1:4] = memoryview(a)[2:5]; b = bytes(a); a[2:5] = memoryview(a)[1:4]; return b, bytes(a)
t("self assign", selfa)
class S(str): pass
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    c = compile("x = 1\ndef f(): return '\\d'\n", S("g.py"), "exec"); compile("'\\d'", S("g.py"), "eval"); compile("'\\d'", S("g.py"), "single"); compile("'\\d'", b"g.py", "exec")
    print("warn", [(type(x.filename).__name__, x.lineno) for x in w], type(c.co_filename).__name__)
with warnings.catch_warnings():
    warnings.simplefilter("error")
    for src in ("'\\d'", "1 +", "(", "x = = 1"):
        for md in ("exec", "eval"):
            try: compile(src, S("g.py"), md)
            except SyntaxError as e: print("err", src, md, type(e.filename).__name__, type(e.args[1][0]).__name__, str(e))
    try: compile("'\\d'", S("g.py"), "exec")
    except SyntaxError as e: print("warn err", type(e.filename).__name__, e.args)

rnd = random.Random(7)
for k in range(300):
    st = bytes(rnd.choice(b"ab-") for _ in range(rnd.randrange(12)))
    buf, others = bytearray(b"0"), [b"Q", bytearray(b"RS"), array.array("B", b"T"), memoryview(b"UV")]
    def f(m):
        r = rnd.random()
        if r < 0.2: return None
        if r < 0.5: return rnd.choice(others)
        buf[:] = bytes([48 + rnd.randrange(10)]) * rnd.randrange(3)
        return buf
    t(f"rnd sub {k}", lambda: re.subn(b"a|b*", f, st, count=rnd.randrange(4)))
    v = memoryview(bytes(rnd.choice(b"abc") for _ in range(rnd.randrange(9))))[::rnd.choice((1, 1, 2, -1, -3))]
    a = [rnd.randrange(-10, 11) for _ in range(rnd.randrange(3))]
    t(f"rnd index {k}", lambda: (v.count(97), v.index(97, *a)))
