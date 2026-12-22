# Generated from ../test_sr_denominator_sums.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_80 = Integer(80); _sage_const_3 = Integer(3)# matrix(SR).denominator() of sums that factor() leaves uncombined, such as 1/x - 1.
var('x y')
for s in [_sage_const_1 /x, -_sage_const_1 /x, _sage_const_2 /x, _sage_const_1 /(_sage_const_2 *x), _sage_const_1 /(x+_sage_const_1 ), -_sage_const_1 /(x+_sage_const_1 ), _sage_const_1 /(x*y), _sage_const_1 /(x**_sage_const_2 -_sage_const_1 ), _sage_const_1 /(x-_sage_const_1 ), y/x, _sage_const_1 /x**_sage_const_2 , _sage_const_1 /(x+y), _sage_const_1 /(y+_sage_const_1 ), _sage_const_1 /sin(x)]:
    d = matrix(SR, [[s - _sage_const_1 ]]).denominator()
    print(s - _sage_const_1 , '|', d, '|', bool((d*(s - _sage_const_1 )).expand().simplify_full() == (d*s - d).simplify_full()))
# The same sums inside a power or product.
for e in [_sage_const_1 /(_sage_const_1 /x - _sage_const_1 ), _sage_const_1 /(y/x - _sage_const_1 ), -_sage_const_1 /(_sage_const_1 /x + _sage_const_1 ), y/(_sage_const_1 /x - _sage_const_1 ), _sage_const_1 /(_sage_const_1 /x - _sage_const_1 )**_sage_const_2 , x/(_sage_const_1 /(x + _sage_const_1 ) - _sage_const_1 ), _sage_const_1 /(x*(_sage_const_1 /y - _sage_const_1 )), _sage_const_1 /(_sage_const_1 /x - _sage_const_1 ) + _sage_const_1 , _sage_const_1 /(_sage_const_1 /sin(x) - _sage_const_1 )]:
    print(e, '|', matrix(SR, [[e]]).denominator())
print(matrix(SR, [[_sage_const_1 /x - _sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]).inverse().denominator())
# Several entries: a common denominator D (D*e a polynomial for every entry e), and the least one.
def minimal(entries):
    D = matrix(SR, [entries]).denominator(); R = PolynomialRing(QQ, 'x,y')
    fr = [e.simplify_rational().numerator_denominator() for e in entries]; fr = [R(n.expand())/R(d.expand()) for n, d in fr]
    q = R(D.expand()) / lcm([R(f.denominator()) for f in fr])
    return D, R(q.numerator()).degree() == _sage_const_0  == R(q.denominator()).degree()
a, b = _sage_const_1 /(y/x - _sage_const_1 ) - _sage_const_1 , _sage_const_1 /(x - y)
print(minimal([a, b])[_sage_const_1 ], minimal([b, a])[_sage_const_1 ], minimal([a])[_sage_const_1 ], minimal([_sage_const_1 /(_sage_const_1 /x - _sage_const_1 ) + _sage_const_1 /y, _sage_const_1 /(x - _sage_const_1 )])[_sage_const_1 ])
import random as rnd
rnd.seed(int(_sage_const_7 )); bad = []
P = [_sage_const_1 , x, y, x + _sage_const_1 , x - y, x*y, _sage_const_2 ]; Q = [x, y, x + _sage_const_1 , x - _sage_const_1 , x - y, _sage_const_2 *x, x*y, x + y]
def entry():
    n, d, m = rnd.choice(P), rnd.choice(Q), rnd.choice(P); c = rnd.choice([_sage_const_1 , -_sage_const_1 , _sage_const_2 , x, _sage_const_0 ]); k = rnd.choice([_sage_const_0 , _sage_const_1 , _sage_const_2 ])
    t = n/d + c
    if k == _sage_const_0  or bool(t == _sage_const_0 ): return t + m
    return m/t + rnd.choice([_sage_const_0 , _sage_const_1 , -_sage_const_1 , y]) if k == _sage_const_1  else m/t**_sage_const_2 
for k in range(_sage_const_80 ):
    v = [entry(), entry()]
    if not minimal(v)[_sage_const_1 ]: bad.append(v)
print(len(bad), bad[:_sage_const_3 ])