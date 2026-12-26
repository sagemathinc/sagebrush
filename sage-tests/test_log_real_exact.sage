# log and log_gamma of RR, RealField(p) and CC: the values with 200 more bits,
# rounded once in the field's rounding mode; the last lines count the field's
# own values that differ from these.
import hashlib, random
random.seed(int(66))
def dig(t):
    return hashlib.sha256(t.encode()).hexdigest()[:10]
def x_of(R):
    return R(random.randint(1, 2 ** 80)) / R(2) ** random.randint(0, 160)
off = {}
def check(name, v, w):
    n = off.setdefault(name, [0, 0])
    n[1] += 1
    n[0] += int(not (v == w and v.parent() is w.parent()))
    return str(w.exact_rational())
for p in [2, 24, 53, 100, 500]:
    for rnd in ['RNDN', 'RNDZ', 'RNDU', 'RNDD', 'RNDA']:
        R = RealField(p, rnd=rnd); H = RealField(p + 200)
        N = RealField(p + 150)  # (a quotient that is exactly 3/2 is 3/2 again)
        out = []
        for _ in range(12):
            x = x_of(R); b = x_of(R)
            if x == 1 or b == 1:
                continue
            out.append(check("log", x.log(), R(H(x).log())))
            for q in (2, 10, 7):
                out.append(check("log to 2, 10, 7", x.log(q), R(N(H(x).log() / H(10 if q == 10 else R(q)).log()))))  # (10 is exact)
            out.append(check("log to a number of the field", x.log(b), R(N(H(x).log() / H(b).log()))))
            if x not in ZZ or x > 2:
                out.append(check("log_gamma", x.log_gamma(), R(H(x).log_gamma())))
        print(p, rnd, dig(" ".join(out)))
# doubles: over the whole range, next to 1, subnormal, and exact powers
H = RealField(300)
xs = [RR(random.uniform(0.5, 2)) * RR(2)^random.randint(-1070, 1020) for _ in range(300)]
xs += [1 + s*RR(2)^-k for k in range(1, 53) for s in (1, -1)] + [RR(2)^-1074, RR(2)^-1060, RR(10)^20, RR(10)^-5, RR(2)^1023]
xs += [RR(random.uniform(0.99, 1.01)) for _ in range(100)]
out = []
for x in xs:
    out.append(check("log of a double", x.log(), RR(H(x).log())))
    for q in (2, 10):
        out.append(check("log to 2, 10 of a double", x.log(q), RR(N(H(x).log() / H(R(q)).log()))))
print(dig(" ".join(out)))
print(RR(2)^-1074 == RR(5e-324), [RR(2^k).log(2) == k for k in (-1074, -1, 0, 5, 1023)], [RR(10^k).log(10) == k for k in (1, 5, 22)])
for name in sorted(off):
    print("%s: values that differ from the exact one rounded once: %s of %s" % (name, off[name][0], off[name][1]))
# zeros, infinities, NaN and negative numbers
inf = float('inf'); nan = float('nan')
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as err:
        print(label, "|", type(err).__name__)
for F in (RR, RealField(100)):
    for a in (0, -0.0, inf, -inf, nan, -8, -1, 1, 8):
        show("%s log(%s)" % (F.prec(), a), lambda: [F(a).log(), F(a).log(2), F(a).log(10), F(a).log(F(1)), F(a).log(F(0)), F(a).log2(), F(a).log10()])
        show("%s log_gamma(%s)" % (F.prec(), a), lambda: F(a).log_gamma())
        show("%s log(%s) to -2" % (F.prec(), a), lambda: F(a).log(-2))
    for a in (-5/2, -7/2, 1/2, 3):
        show("%s log_gamma(%s)" % (F.prec(), a), lambda: [log_gamma(F(a)), F(a).log_gamma()])
