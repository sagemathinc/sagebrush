# Generated from ../test_mpoly_gcd_gfp.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_32003 = Integer(32003); _sage_const_536870909 = Integer(536870909); _sage_const_10 = Integer(10); _sage_const_126 = Integer(126); _sage_const_70 = Integer(70); _sage_const_69 = Integer(69); _sage_const_9 = Integer(9); _sage_const_65 = Integer(65); _sage_const_30 = Integer(30); _sage_const_24 = Integer(24)# Inputs and expected output pinned from Sage 10.10. Canonicalize Sage's
# lcm by its leading coefficient to test the monic representative.
import sys
sys.tracebacklimit = _sage_const_0 

def monic(f):
    if f:
        return f * (f.lc() ** (-_sage_const_1 ))
    return f

def emit(label, call):
    try:
        print(label, call())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def pair(p, order):
    R = PolynomialRing(GF(p), names=('x', 'y'), order=order)
    x, y = R.gens()
    h = _sage_const_2 *x + _sage_const_3 *y**_sage_const_2  + _sage_const_1 
    f = h*(x + _sage_const_1 )
    g = h*(y + _sage_const_1 )
    emit((p, order, 'gcd'), lambda: f.gcd(g))
    emit((p, order, 'lcm'), lambda: monic(f.lcm(g)))
    emit((p, order, 'coprime'), lambda: (x + y).gcd(x + y + _sage_const_1 ))
    emit((p, order, 'zero lcm'), lambda: R.zero().lcm(f))

pair(_sage_const_7 , 'degrevlex')
pair(_sage_const_32003 , 'lex')
pair(_sage_const_536870909 , 'degrevlex')

R = PolynomialRing(GF(_sage_const_3 ), names=('x', 'y'))
x, y = R.gens()
h = (x + y + _sage_const_1 )**_sage_const_3 
emit('inseparable gcd', lambda: (h*(x + _sage_const_1 )).gcd(h*(y + _sage_const_1 )))
emit('inseparable lcm', lambda: monic((h*(x + _sage_const_1 )).lcm(h*(y + _sage_const_1 ))))

R = PolynomialRing(GF(_sage_const_7 ), names=('x', 'y'))
x, y = R.gens()
h = x**_sage_const_2  + y + _sage_const_1 
f = h*(x + y + _sage_const_1 )
g = h*(x + _sage_const_2 *y + _sage_const_2 )
emit('dense lift gcd', lambda: f.gcd(g))
emit('dense lift lcm', lambda: monic(f.lcm(g)))

R = PolynomialRing(GF(_sage_const_32003 ), _sage_const_10 , 'x')
x, y = R.gen(_sage_const_0 ), R.gen(_sage_const_7 )
h = x**_sage_const_126  + y
f = x**_sage_const_3 *h*(x + _sage_const_1 )
g = x**_sage_const_2 *y*h*(y + _sage_const_1 )
emit('high-degree gcd', lambda: f.gcd(g))
emit('high-degree lcm divides test', lambda: monic(f.lcm(g)) == x**_sage_const_3 *y*h*(x + _sage_const_1 )*(y + _sage_const_1 ))

R = PolynomialRing(GF(_sage_const_7 ), _sage_const_70 , 'x')
x, y = R.gen(_sage_const_3 ), R.gen(_sage_const_69 )
f = x*(x + y)
g = y*(x + y)
emit('many-variable gcd', lambda: f.gcd(g))
emit('many-variable lcm', lambda: monic(f.lcm(g)))

K = GF(_sage_const_9 , 'a')
a = K.gen()
R = PolynomialRing(K, names=('x', 'y'))
x, y = R.gens()
h = x + a*y + _sage_const_1 
f = h*(x + _sage_const_1 )
g = h*(y + a)
emit('extension-field gcd', lambda: f.gcd(g))
emit('extension-field lcm', lambda: monic(f.lcm(g)))

# 65 active variables: past the engine's exponent packing, so the general route answers
R = PolynomialRing(GF(_sage_const_7 ), _sage_const_65 , 'x')
x0, x1 = R.gen(_sage_const_0 ), R.gen(_sage_const_1 )
h = sum(R.gens())
f = h*(x0 + _sage_const_1 )
g = h*(x1 + _sage_const_1 )
emit('packing gcd', lambda: f.gcd(g) == h)
emit('packing lcm', lambda: monic(f.lcm(g)) == monic(h*(x0 + _sage_const_1 )*(x1 + _sage_const_1 )))

# single-term operands, answered without the engine's dense arithmetic
R = PolynomialRing(GF(_sage_const_7 ), _sage_const_30 , 'x')
m = prod(R.gens())
emit('monomial gcd', lambda: m.gcd(_sage_const_2 *m) == m)
emit('monomial lcm', lambda: monic(m.lcm(_sage_const_2 *m)) == m)
R = PolynomialRing(GF(_sage_const_7 ), names=('x', 'y'))
x, y = R.gens()
a = x**(_sage_const_2 **_sage_const_24 )
emit('high power gcd', lambda: a.gcd(a) == a)