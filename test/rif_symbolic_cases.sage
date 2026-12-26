# RealIntervalField of a symbolic value at the field's own precision
# (CORR-AA4-1): checked by test/rif-symbolic.test.ts. Containment is checked
# exactly, by rational endpoint arithmetic, never by a float of the root.
def ends(v):
    return v.lower().exact_rational(), v.upper().exact_rational()
def width_bits(v):
    lo, hi = ends(v)
    w = hi - lo
    return -100000 if w == 0 else int(w.numerator()).bit_length() - int(w.denominator()).bit_length()
for prec in [53, 128, 1024]:
    F = RealIntervalField(prec)
    lo, hi = ends(F(sqrt(2)))
    assert lo * lo <= 2 <= hi * hi, prec
    lo, hi = ends(F(2^(3/2)))
    assert lo * lo <= 8 <= hi * hi and lo >= 0, prec
    lo, hi = ends(F(1/sqrt(5)))
    assert lo * lo <= QQ(1)/5 <= hi * hi, prec
    lo, hi = ends(F((sqrt(2) + 1)^2))
    assert lo <= 3 + 2*F(sqrt(2)).upper().exact_rational() and hi >= 3, prec
    print(prec, width_bits(F(sqrt(2))) <= -prec + 4, width_bits(F(pi*sqrt(3)/2)) <= -prec + 6, width_bits(F(e^2 - 7)) <= -prec + 6, width_bits(F(sqrt(2) - 14142135623730951/10^16)) <= -prec + 6)
# the direct route, for comparison: the same widths
print(width_bits(RealIntervalField(128)(sqrt(2))) == width_bits(RealIntervalField(128)(2).sqrt()))
# outside the arithmetic: the coarse certified enclosure, as before
v = RealIntervalField(128)(sin(1)); lo, hi = ends(v); print(0.8414 < lo and hi < 0.8415 and lo <= hi)
try:
    RealIntervalField(128)(x + 1)
except Exception as err:
    print(type(err).__name__)
# a deep chain: past 64 levels the coarse enclosure or a refusal, never a
# RecursionError (HARD-33D-1); 20 levels still tight
def chain(n):
    v = SR(2)
    for _ in range(n):
        v = sqrt(v + 1)
    return v
print(width_bits(RealIntervalField(256)(chain(20))) <= -250)
for n in [200, 2000]:
    try:
        v = RealIntervalField(256)(chain(n)); lo, hi = ends(v); print(n, lo <= hi and 1.6 < lo and hi < 1.7)
    except RecursionError:
        print(n, "RecursionError")
    except Exception as err:
        print(n, type(err).__name__)
# the real part and the floor of nested roots: 2^n steps for n levels, or the
# engine's stack, before
for n in [40, 140, 2000]:
    v = chain(n)
    print(n, abs(float(real(v)) - 1.618033988749895) < 1e-14, bool(imag(v) == 0))
v = chain(40)
print(floor(v), v.is_real())
# past 200 levels: a real constant's real part is itself, and never a double,
# which is wrong after 100 steps (Sage 10.10's v.n(1024) gives these digits)
v = pi/5
for i in range(101): v = 2*v^2 - 1
print(v.real_part().n(256).n(53), bool(v.real_part() == v), v.imag_part())
v = SR(1)/7
for i in range(160): v = sin(pi*v)
print(v.real_part().n(512).n(53), (v + I*pi).imag_part(), ((1 + 2*I)*v + 3*I).imag_part().n(512).n(53))
for n in [300, 1100]:
    v = SR(2)
    for i in range(n): v = sqrt(v - 5)
    try:
        print(n, abs(v.real_part().n() - 1/2) < 1e-14)
    except NotImplementedError as err:
        print(n, err)
# beside a variable an interval has no answer yet (Sage gives an equation), so solve() must not find "no solution"
x = var('x')
for f in [lambda: x == RIF(1), lambda: RIF(1) == x, lambda: x + 1 != RIF(1), lambda: RIF(1) != x, lambda: solve(x == RIF(1), x)]:
    try:
        print(f())
    except NotImplementedError as err:
        print(err)
print(RIF(1) == x - x + 1, RIF(1) == I, RIF(1) != I)
