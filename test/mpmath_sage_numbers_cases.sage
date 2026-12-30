# Sage's numbers in mpmath (issue #28143): converted when mpmath is called, at the precision it works with then, and
# rounded once. The right answers aren't a table: a rational's are those of mpmath's own quotient of two integers
# (mpf(p)/q rounds once), an interval's ends are compared with the number exactly, an irrational number's float is
# checked by exact arithmetic on its square, and the rest are numbers a double holds.
import mpmath
from mpmath import mp, iv, fp, mpf, mpc

bad = []
def same(name, got, want):
    if type(got) is not type(want) or got != want:
        bad.append(name)
        print("WRONG", name, type(got).__name__, repr(got), "for", repr(want))

def attempt(name, f, want):
    try:
        got = f()
    except Exception as e:
        bad.append(name)
        print("WRONG", name, type(e).__name__, e)
        return
    same(name, got, want)

def exact(m):  # (an mpf as the rational number it is)
    man, ex = m.man_exp
    return QQ(int(mp.sign(m))) * QQ(int(man)) * QQ(2)^int(ex)  # (man_exp has no sign)

rationals = [(1, 20), (-1, 3), (2, 7), (2^70 + 1, 3), (10^400, 3), (1, 3 * 10^400), (2^53 + 1, 2), (5, 1)]

# 1. rational numbers, at several precisions, in every place that takes a number
for prec in [10, 53, 54, 170, 1000]:
    with mp.workprec(prec):
        for p, q in rationals:
            x, w = QQ(p) / q, mpf(int(p)) / int(q)
            at = "%s/%s at %s bits: " % (p, q, prec)
            attempt(at + "mpf", lambda: mpf(x), w)
            attempt(at + "mpc", lambda: mpc(x), mpc(w))
            attempt(at + "mpc re, im", lambda: mpc(x, x), mpc(w, w))
            attempt(at + "mpc im", lambda: mpc(0.5r, x), mpc(0.5r, w))
            attempt(at + "convert", lambda: mp.convert(x), w)
            attempt(at + "matrix", lambda: mp.matrix([[x, 1r]])[0r, 0r], w)
            attempt(at + "+", lambda: x + mpf(1r), w + 1r)
            attempt(at + "-", lambda: mpf(1r) - x, 1r - w)
            attempt(at + "*", lambda: mpc(1r, 1r) * x, mpc(1r, 1r) * w)
            attempt(at + "/", lambda: x / mpf(3r), w / 3r)
            attempt(at + "atan", lambda: mp.atan(x), mp.atan(w))
        attempt("power at %s" % prec, lambda: (1/3)^mpf(2.5r), (mpf(1r) / 3r)**mpf(2.5r))
        attempt("power of mpf at %s" % prec, lambda: mpf(2r)^(1/3), mpf(2r)**(mpf(1r) / 3r))
        attempt("fsum at %s" % prec, lambda: mp.fsum([1/3, 2/7]), mp.fsum([mpf(1r) / 3r, mpf(2r) / 7r]))
        attempt("hyp1f1 at %s" % prec, lambda: mp.hyp1f1(1/3, 2/7, 1/5), mp.hyp1f1(mpf(1r) / 3r, mpf(2r) / 7r, mpf(1r) / 5r))

# 2. the call's precision and rounding, not the one the number was made at
x = 1/20
attempt("workdps(50)", lambda: mp.workdps(50r)(lambda: mpf(x))(), mp.workdps(50r)(lambda: mpf(1r) / 20r)())
attempt("prec=100", lambda: mpf(x, prec=100r), mp.workprec(100r)(lambda: mpf(1r) / 20r)())
for y in [1/3, -1/3, 2/7]:
    down, up = exact(mpf(y, rounding='f')), exact(mpf(y, rounding='c'))
    if not (down < y < up and up - down == 2^(floor(log(abs(y), 2)) - 52)):
        bad.append("floor and ceiling")
        print("WRONG floor and ceiling of", y)
    attempt("toward 0", lambda: mpf(y, rounding='d'), mpf(y, rounding='f' if y > 0 else 'c'))
    attempt("away from 0", lambda: mpf(y, rounding='u'), mpf(y, rounding='c' if y > 0 else 'f'))

# 3. intervals: the ends are the two neighbours of the number, which lies between them
for y in [1/3, -1/3, 1/20, 10^30/7]:
    try:
        z = iv.mpf(y)
        a, b = exact(mpf(z.a._mpi_[0r])), exact(mpf(z.b._mpi_[1r]))
        ok = a < y < b and b - a == 2^(floor(log(abs(y), 2)) - 52)
    except Exception as e:
        ok = False
        print(type(e).__name__, e)
    if not ok:
        bad.append("iv")
        print("WRONG iv.mpf of", y)
attempt("iv, a pair of ends", lambda: iv.mpf([1/20, 1/10]) == iv.mpf([iv.mpf(1/20).a, iv.mpf(1/10).b]), True)
attempt("iv sum", lambda: (iv.mpf(1r) + 1/3) == iv.mpf(1r) + iv.mpf(1r) / 3r, True)
attempt("iv.mpc", lambda: iv.mpc(1/3, 1/7) == iv.mpc(iv.mpf(1/3), iv.mpf(1/7)), True)

# 4. fp's numbers are Python's
attempt("fp.mpf", lambda: fp.mpf(1/20), 0.05r)
attempt("fp.mpc", lambda: fp.mpc(1/20, 1/3), complex(0.05r, 1r/3r))
attempt("fp.sin", lambda: fp.sin(1/2), fp.sin(0.5r))

# 5. Sage's floating-point numbers and I keep their values, and a complex one with an mpf is an mpc
third = mpf(1r / 3r)
for name, v, w in [("RDF", RDF(1/3), third), ("RealNumber", RR(1/3), third), ("CDF", CDF(1/3, 2), mpc(third, 2r)),
                   ("CC", CC(1/3, 2), mpc(third, 2r)), ("I", I, mpc(0r, 1r)), ("SR(1/3)", SR(1/3), third),
                   ("RealField(200)", RealField(200)(1/3), None)]:
    if w is None:
        with mp.workprec(200r):
            attempt(name, lambda: mpf(v), mpf(1r) / 3r)
        continue
    attempt(name + ": convert", lambda: mp.convert(v), w)
    attempt(name + ": mpc", lambda: mpc(v), mpc(w))
    attempt(name + ": +", lambda: v + mpf(1r), w + 1r)
    attempt(name + ": -", lambda: mpf(1r) - v, 1r - w)
    attempt(name + ": *", lambda: v * mpc(1r, 1r), w * mpc(1r, 1r))
    attempt(name + ": ^", lambda: v^mpf(2r), w**mpf(2r))
    attempt(name + ": matrix", lambda: mp.matrix([[v]])[0r, 0r], w)

# 6. algebraic numbers and elements of an embedded number field: the nearest float, at the call's precision
K.<a> = QuadraticField(2)
for name, v in [("AA", AA(2).sqrt()), ("QQbar", QQbar(2).sqrt()), ("QuadraticField", a)]:
    for prec in [53, 300]:
        with mp.workprec(prec):
            try:
                m = exact(mpf(v))
                h = 2^(-prec)
                ok = (m - h)^2 < 2 < (m + h)^2
            except Exception as e:
                ok = False
                print(type(e).__name__, e)
            if not ok:
                bad.append(name)
                print("WRONG", name, "at", prec)
    try:
        z = iv.mpf(v)
        ok = exact(mpf(z.a._mpi_[0r]))^2 < 2 < exact(mpf(z.b._mpi_[1r]))^2 and z.delta < 1e-15r
    except Exception as e:
        ok = False
        print(type(e).__name__, e)
    if not ok:
        bad.append(name + " iv")
        print("WRONG iv.mpf of", name)
    attempt(name + "^mpf", lambda: v^mpf(2r), mpf(v)**mpf(2r))
attempt("AA's exact values stay exact", lambda: mpf(AA(2).sqrt()^2, rounding='u'), mpf(2r))
attempt("QQbar(-1).sqrt()", lambda: mpc(QQbar(-1).sqrt()), mpc(0r, 1r))

# 7. no number is made of what has no numerical value
x = polygen(QQ, 'x')
L.<b> = NumberField(x^3 - 2)
for name, f in [("no embedding", lambda: mpf(b)), ("no embedding, iv", lambda: iv.mpf(b)), ("a complex number in mpf", lambda: mpf(CC(1, 2)))]:
    try:
        r = f()
        bad.append(name)
        print("WRONG", name, "gave", r)
    except TypeError:
        pass

# 8. == and != are the same from both sides, for mpf, mpc and iv: equal values are equal, and a complex number with an
# imaginary part is no mpf and lies in no real interval
F.<i5> = QuadraticField(-5)
twos = [("CDF", CDF(2)), ("CC", CC(2)), ("ComplexField", ComplexField(100)(2)), ("RDF", RDF(2)), ("RR", RR(2)),
        ("Rational", QQ(2)), ("AA", AA(2)), ("QQbar", QQbar(2)), ("number field", F(2)), ("no embedding", L(2))]
others = [("CDF", CDF(1, 2)), ("CC", CC(1, 2)), ("ComplexField", ComplexField(100)(1, 2)), ("I", I), ("QQbar", QQbar(-1).sqrt()),
          ("number field", i5), ("no embedding", b)]
there = [("mpf", mpf(2r)), ("mpc", mpc(2r)), ("iv.mpf", iv.mpf(2r)), ("iv.mpc", iv.mpc(2r, 0r))]
for rows, equal in [(twos, True), (others, False)]:
    for name, v in rows:
        for kind, m in there:
            attempt("%s == %s" % (name, kind), lambda: bool(v == m), equal)
            attempt("%s == %s" % (kind, name), lambda: bool(m == v), equal)
            attempt("%s != %s" % (name, kind), lambda: bool(v != m), not equal)
            attempt("%s != %s" % (kind, name), lambda: bool(m != v), not equal)
for name, v in others[:3]:
    attempt(name + " == mpc", lambda: (v == mpc(1r, 2r), mpc(1r, 2r) == v, v != mpc(1r, 2r)), (True, True, False))
attempt("I == mpc", lambda: (bool(I == mpc(0r, 1r)), bool(mpc(0r, 1r) == I)), (True, True))
attempt("a wider interval", lambda: (CDF(2) == iv.mpf([1r, 3r]), iv.mpf([1r, 3r]) == CDF(2)), (False, False))
for name, v in twos + others + [("int", 2r), ("mpf", mpf(2r))]:
    A = mp.matrix([[2r]])
    attempt(name + " == matrix", lambda: (v == A, A == v, v != A, A != v), (False, False, True, True))
attempt("matrix == matrix", lambda: (mp.matrix([[1/2]]) == mp.matrix([[0.5r]]), mp.matrix([[1/2]]) == mp.matrix([[1r]])), (True, False))
for name, f in [("iv < CDF", lambda: iv.mpf(1r) < CDF(1, 2)), ("CDF < iv", lambda: CDF(1, 2) < iv.mpf(1r))]:
    try:
        r = f()
        bad.append(name)
        print("WRONG", name, "gave", r)
    except TypeError:
        pass
print("wrong:", len(bad))
