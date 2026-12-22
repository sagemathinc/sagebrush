# Sage 10.10. Include the parent, since a real root in CC prints as in RR.
import sys
sys.tracebacklimit = 0

def check(f, K, bits=False, default=False):
    for mult in [True, False]:
        try:
            if default:
                roots = f.roots(multiplicities=mult)
            else:
                roots = f.roots(ring=K, multiplicities=mult)
            values = [r for r, m in roots] if mult else roots
            parents = all(r.parent() is K and K(r) == r for r in values)
            if K is CC:
                parents = parents and all(r.real().parent() is RR and r.imag().parent() is RR for r in values)
            if bits:
                # Distinguish adjacent numbers even when their displays agree.
                print(parents, [r.real().exact_rational() for r in values], [m for r, m in roots] if mult else [])
            elif K is QQbar:
                print(parents, [(r.real(), r.imag()) for r in values], [m for r, m in roots] if mult else [])
            else:
                print(parents, roots)
        except TypeError as e:
            print(type(e).__name__)
        except Exception as e:
            print(type(e).__name__, str(e))

x = polygen(QQ)
z = polygen(ZZ)
h = QQ(1)/2**53
for K in [RR, CC]:
    print("zero", K)
    check(x*(3*x-1), K)
    check(z**2*(5*z+1), K)
    check(x*(x**2-2), K)
    print("range", K)
    check(x-2**1100, K)
    check(2**1100*z-1, K)
    check((x+2**1100)*(x-1), K)
    check(x**2+2**2200, K)
    print("rounding", K)
    for a in [1+h, 1+3*h, -1-3*h, 1+5*h]:
        check(x-a, K, bits=True)
    print("merge", K)
    check((x-1)*(x-1-h), K)
    check((x-1)**2*(x-1-h), K)
    check((x-1)*(x-1-4*h), K, bits=True)
    check((x**2+1)*(x**2+1+h), K)

for K in [RR, CC, QQbar]:
    print("promoted", K)
    check(x+I, K)
    check((x-I)**2, K)
    check((x+I)*(x-1), K)
    check(x+1+2*I, K)
    check((x+I)**3*(x-I), K)

for K in [RR, CC]:
    print("inexact", K)
    t = polygen(K)
    check(t-1, K, default=True)
    check((3*t-1)**2, K, default=True)
    check((t+1)**2*(t-3), K, default=True)
    check((t-2)**3, K, default=True)
    for L in [RR, CC]:
        check(t**2+1, L)
        check((t-3)*(t**2+2*t+2), L)
        check(t**3-2, L)
        check((t-K(QQ(1)/10))**2, L)

u = polygen(CC)
for K in [RR, CC]:
    print("complex coefficients", K)
    check((u+CC.gen())**2*(u-1), K)
    check(u**2+CC.gen(), K)

for K in [RR, CC]:
    print("rounded coefficients", K)
    check((x-1)*(x-1-2*h), K)
    check((x-1)**2*(x-1-h)**3, K)
    check(2**2200*z**2-1, K)
    check(2**2201*z**2-1, K)
    check(x**2+2**2201, K)
    check((x-QQ(1)/10)**2, K)
    # sqrt(1 + 2^-52) is just below the midpoint.
    check(x**2-1-2*h, K, bits=True)
    # At 25 decimal digits this one falls on the wrong side.
    check(x**2-1-34*h, K, bits=True)
    # (Sage 10.10 rounds the tiny constant of x - 2^-125, x^2 - 2^-187 and x^2 - 2^-2200 to zero; the exact
    # roots are kept here, a known difference documented in numeric_roots)
    check(x-QQ(1)/2**124, K)
    # Two distinct simple roots round to the same field element.
    check(x**4-2*(2**30*x-1)**2, K, bits=True)
    check(x**2-QQ(1)/2**186, K)
    check(x**5*(x**2-2)**2*(3*x-1), K)
    check((u+CC.gen())**3*(u-CC.gen()), K)

check(x**9+I, CC)
check(u**9+CC.gen(), CC, default=True)
check(u**3+CC(2,3)*u+CC(1,2), CC, default=True)
try:
    rr = (x**9+I).roots(ring=QQbar)
    print(len(rr), all(r.parent() is QQbar and r**9 == -QQbar(I) and e == 1 for r, e in rr))
except Exception as e:
    print(type(e).__name__, str(e))

for K in [RR, CC]:
    # Distinguish intermediate rounding from a direct square root.
    check(x**2-1-6*h, K, bits=True)
    # The larger roots straddle a 64-bit rounding boundary closely
    # enough that 25 decimal digits put each on the wrong side.
    for j in [4194302, 4194310]:
        check(x**2-2*x-2*j*h, K, bits=True)
