# NaN results of the math module as CPython's, bit for bit (audit B1998 items 2 and 3): a signaling NaN quieted
# with its sign and payload where glibc computes x + x (acos, asin, atan, acosh, asinh, atanh, log1p), returned
# unchanged where CPython does (log, log10, pow with an exponent other than 0); atan2(y, x) and fmod(x, y) of two
# NaNs give x's, quieted. On engines that keep NaN payloads (V8); test/math-nan-bits.test.ts compares with CPython.
import math, struct
def f(h): return struct.unpack('>d', bytes.fromhex(h))[0]
def b(x): return struct.pack('>d', x).hex()
ins = {"s+": "7ff0000000000001", "q+": "7ff8000000000003", "s-": "fff0000000000005", "q-": "fff8000000000007"}
one = ["acos","acosh","asin","asinh","atan","atanh","cbrt","ceil","cos","cosh","degrees","erf","erfc","exp","exp2","expm1","fabs","floor","gamma","lgamma","log","log10","log1p","log2","radians","sin","sinh","sqrt","tan","tanh","trunc"]
for name in one:
    fn = getattr(math, name, None)
    if fn is None: continue
    row = []
    for k, h in ins.items():
        try:
            r = fn(f(h)); row.append(k + "=" + (b(r) if isinstance(r, float) else repr(r)))
        except Exception as e: row.append(k + "=" + type(e).__name__)
    print(name, " ".join(row))
two = ["atan2","hypot","pow","fmod","copysign","remainder","log"]
pairs = [("q+","s-"),("s-","q+"),("q+","q-"),("q-","q+"),("q+","1"),("1","q-"),("s+","1"),("1","s-"),("s+","2"),("2","s-"),("q-","2"),("2","q-")]
for name in two:
    fn = getattr(math, name, None)
    if fn is None: continue
    row = []
    for a, c in pairs:
        x = float(a) if a in ("1", "2") else f(ins[a]); y = float(c) if c in ("1", "2") else f(ins[c])
        try:
            r = fn(x, y); row.append(a + "," + c + "=" + b(r))
        except Exception as e: row.append(a + "," + c + "=" + type(e).__name__)
    print(name, " ".join(row))
for name in ["frexp", "modf"]:
    row = []
    for k, h in ins.items():
        r = getattr(math, name)(f(h))
        row.append(k + "=" + ",".join(b(v) if isinstance(v, float) else repr(v) for v in r))
    print(name, " ".join(row))
# an argument converted once: __float__ runs once and its NaN is the result's (the second and third values unseen);
# a float subclass's stored bits as they are
class Once:
    def __init__(self): self.it = iter([f(ins["q-"]), 2.0, 3.0]); self.calls = 0
    def __float__(self): self.calls += 1; return next(self.it)
class Sub(float): pass
for name in ["frexp", "modf"]:
    o = Once(); r = getattr(math, name)(o)
    s = getattr(math, name)(Sub(f(ins["q-"])))
    print(name, "once calls=%d" % o.calls, "nan=" + ",".join(str(v != v) for v in r if isinstance(v, float)),
          "sub=" + ",".join(b(v) if isinstance(v, float) else repr(v) for v in s))
# a __float__ result's NaN bits as returned (a signaling NaN not quieted), and each NaN result its own object
class SNaN:
    def __float__(self): return f(ins["s-"])
for name in ["frexp", "modf"]:
    r = getattr(math, name)(SNaN())
    print(name, "__float__ snan=" + ",".join(b(v) if isinstance(v, float) else repr(v) for v in r))
class QNaN:
    def __float__(self): return math.nan
u, w = math.modf(QNaN()); c = math.frexp(QNaN())[0]
print("nan identity", u is w, u in [w], c is math.nan, c in [u])
# the inventory: every function this file is meant to cover exists and was run
required = set(one) | set(two) | {"frexp", "modf"}
missing = sorted(n for n in required if not hasattr(math, n))
print("inventory", len(required), "missing", missing)
