# Sage's methods of CC's elements: exp, the trigonometric and hyperbolic
# functions, log, norm and arg, and the functions of an element of CC, which
# are its methods (an element of CC, however real its value).  Each value is
# computed to 400 bits, rounded once and printed in hex, the operands written
# in hex.  One line counts CC's own values that differ from these.
H = ComplexField(400)
off = [0, 0]
def same(a, b):
    return a == b or (a != a and b != b)
def once(v, w, C=CC):
    # w, the value to 400 bits, rounded once to C; and v, C's own value, counted when it differs
    if w in RealField(400):
        w = C(w)
    else:
        w = C(w.real(), w.imag())
    off[1] += 1
    if not (same(C(v).real(), w.real()) and same(C(v).imag(), w.imag())):
        off[0] += 1
    return w
def h(v):
    return float(v.real()).hex() + "," + float(v.imag()).hex()

def high(m, z):
    z = H(z)
    if m in ("sin", "cos", "sinh", "cosh", "exp", "log", "tan", "tanh"):
        return getattr(z, m)()
    if m in ("norm", "arg"):
        return H(getattr(z, m)())
    a, b = {"cot": ("cos", "sin"), "coth": ("cosh", "sinh"), "sec": (None, "cos"), "csc": (None, "sin"), "sech": (None, "cosh"),
            "csch": (None, "sinh")}[m]
    return (getattr(z, a)() if a else H(1)) / getattr(z, b)()

NAN = float("nan")
names = ["exp", "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "coth", "sech", "csch"]
rows = [
    (float.fromhex('0x1.d802db9b6a9c6p-1'), float.fromhex('-0x1.20cbf68c1c088p-8')),
    (float.fromhex('-0x1.f3c0a0f4cb1a8p-5'), float.fromhex('-0x1.2c80a149e2f73p-7')),
    (float.fromhex('-0x1.691ed384e9ca7p-3'), float.fromhex('0x1.8f8d17f9f87dap-5')),
    (float.fromhex('0x1.c93bf9b40970ep+3'), float.fromhex('-0x1.d241492e4456ep-6')),
    (float.fromhex('-0x1.c815d3a0f99f2p-8'), float.fromhex('0x1.5963d9cc5e8d9p+1')),
    (float.fromhex('-0x1.8ce38ffdd0f86p-3'), float.fromhex('0x1.746553b97cf06p+1')),
    (float.fromhex('0x1.70d0cda75d1fap-6'), float.fromhex('0x1.a0ed9bf05552cp+0')),
    (float.fromhex('-0x1.ebf7c6b2365acp-6'), float.fromhex('-0x1.5e7f5bce27506p-5')),
    (float.fromhex('0x1.9edcdb411f304p+2'), float.fromhex('-0x1.78f41c12eb786p+0')),
    (float.fromhex('0x1.25868a5e56d0cp-5'), float.fromhex('0x1.fa4304c8348d3p-7')),
    (float.fromhex('0x1.135a588510a06p-7'), float.fromhex('0x1.940796b3359ffp-7')),
    (float.fromhex('-0x1.405dbfd9c348fp-1'), float.fromhex('0x1.51f97a15720f8p+2')),
    (float.fromhex('0x1.7f4e9f452719ep+1'), float.fromhex('0x1.a2241af2974dap-5')),
    (float.fromhex('0x1.997911995bdf0p-8'), float.fromhex('0x1.72ae651439d78p-2')),
    (float.fromhex('-0x1.e83329e1a2de4p-1'), float.fromhex('-0x1.971f9f36beabep-1')),
    (float.fromhex('-0x1.0f22edaf59369p-4'), float.fromhex('0x1.b419e7c270bcep+0')),
    (float.fromhex('0x1.f1b842d589d6ap-8'), float.fromhex('0x1.9dbdbce48dbbcp+1')),
    (float.fromhex('0x1.61018cc20f9f6p-4'), float.fromhex('0x1.d011dd8a1cf1ep-2')),
    (float.fromhex('-0x1.39d2f19abd673p-7'), float.fromhex('-0x1.a0fbe6bcd15b6p-7')),
    (float.fromhex('-0x1.e4521ba82d9d4p-8'), float.fromhex('0x1.6f8284e3b4bb3p+3')),
    (float.fromhex('0x0.0p+0'), float.fromhex('0x1.0000000000000p+0')),
    (float.fromhex('0x1.0000000000000p-1'), float.fromhex('0x1.8000000000000p+1')),
    ]
for a, b in rows:
    z = CC(a, b)
    print(" ".join(m + "=" + h(once(getattr(z, m)(), high(m, z))) for m in names + ["log", "norm", "arg"]))
    print("  f:", all(same(globals()[m](z), getattr(z, m)()) and parent(globals()[m](z)) is CC for m in names))
print("values that differ from the exact one rounded once: %s of %s" % tuple(off))

# on the real line, zeros, a tiny part, infinities and NaN: CC's own values
for a, b in [(1, 0), (0, 1), (-1, 0), (0, 0), (-0.0, 0), (1, 1e-300), (oo, 0), (1, NAN), (0.5, 3)]:
    z = CC(a, b)
    print(a, b, " ".join("%s=(%s)" % (m, getattr(z, m)()) for m in names + ["log", "norm", "arg"]))

# the tests of an element
inf, nan = float("inf"), float("nan")
for a, b in [(1, 2), (1, 0), (0, 2), (0, 0), (-0.0, 0), (inf, 0), (-inf, 0), (inf, 1), (1, inf), (nan, 0), (0, nan)]:
    z = CC(a, b)
    print(a, b, [getattr(z, p)() for p in ["is_real", "is_imaginary", "is_zero", "is_one", "is_NaN", "is_infinity", "is_positive_infinity", "is_negative_infinity", "prec"]])
print(CC(1, 2).argument() == CC(1, 2).arg())
