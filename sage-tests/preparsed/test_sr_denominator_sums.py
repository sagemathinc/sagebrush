# Generated from ../test_sr_denominator_sums.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_80 = Integer(80); _sage_const_3 = Integer(3); _sage_const_1p5 = RealNumber('1.5'); _sage_const_20 = Integer(20); _sage_const_8 = Integer(8); _sage_const_60 = Integer(60); _sage_const_5 = Integer(5); _sage_const_23 = Integer(23); _sage_const_12 = Integer(12); _sage_const_24 = Integer(24); _sage_const_6 = Integer(6); _sage_const_22 = Integer(22); _sage_const_4 = Integer(4)# matrix(SR).denominator() of sums that factor() leaves uncombined, such as 1/x - 1.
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
# A quotient that cancels only after its inner fractions are combined.
for v in [[_sage_const_1 /(_sage_const_1 /x - _sage_const_1 ) + _sage_const_1 /(x - _sage_const_1 )], [_sage_const_1 /(_sage_const_1 /x - _sage_const_1 ) + _sage_const_1 /(x - _sage_const_1 ), _sage_const_1 /(x - _sage_const_1 )], [y/(y/x - y) + _sage_const_1 /x], [y/(y/x - y)], [(x*(x + _sage_const_1 ) - x**_sage_const_2  - x)/x], [_sage_const_1 /(_sage_const_1 /sin(x) - _sage_const_1 ) + _sage_const_1 /(sin(x) - _sage_const_1 )], [I/_sage_const_2 ], [_sage_const_1 /(_sage_const_2 *I*x)], [(y + _sage_const_1 /x)/(x - y)], [_sage_const_1 /(x*((x + I)*(x - I) - _sage_const_1 )), _sage_const_1 /(x**_sage_const_2 *y)], [_sage_const_1 /(_sage_const_2 *x + I) + _sage_const_1 /_sage_const_2 ], [_sage_const_1 /x**_sage_const_1p5 ], [(x + y + _sage_const_1 )**_sage_const_20  + _sage_const_1 /x]]:
    print(v, '|', matrix(SR, [v]).denominator())
# Random nested sums, quotients and powers, compared with fractions over QQ[x,y].
R = PolynomialRing(QQ, 'x,y'); K = R.fraction_field(); X, Y = R.gens()
L = [(x, X), (y, Y), (_sage_const_1 , _sage_const_1 ), (_sage_const_2 , _sage_const_2 ), (x + _sage_const_1 , X + _sage_const_1 ), (x - _sage_const_1 , X - _sage_const_1 ), (x - y, X - Y), (x**_sage_const_2  - _sage_const_1 , X**_sage_const_2  - _sage_const_1 ), (_sage_const_2 *x + _sage_const_2 , _sage_const_2 *X + _sage_const_2 ), (x*y + x, X*Y + X)]
def tree(k):
    if k == _sage_const_0  or rnd.randrange(_sage_const_8 ) == _sage_const_0 : return tuple(P(t) for P, t in zip((SR, K), rnd.choice(L)))
    op = rnd.choice('+-//*^'); a, b = tree(k - _sage_const_1 ); c, d = tree(rnd.randrange(k)); n = rnd.choice([_sage_const_2 , -_sage_const_1 , -_sage_const_2 ])
    if op == '^' or d == _sage_const_0 : return (a, b) if b == _sage_const_0  else (a**n, b**n)
    return (a + c, b + d) if op == '+' else (a - c, b - d) if op == '-' else (a*c, b*d) if op == '*' else (a/c, b/d)
rnd.seed(int(_sage_const_3 )); bad = []
for k in range(_sage_const_60 ):
    v = [tree(_sage_const_3 ) for j in range(rnd.choice([_sage_const_1 , _sage_const_2 , _sage_const_3 ]))]
    n, d = matrix(SR, [[a for a, b in v]]).denominator().numerator_denominator()
    q = R(n.expand()) / (R(d.expand()) * lcm([R(b.denominator()) for a, b in v]))
    if not R(q.numerator()).degree() == _sage_const_0  == R(q.denominator()).degree(): bad.append(v)
print(len(bad), bad[:_sage_const_3 ])
# Constants: Sage's sign and factor where the coefficients have roots or I, and many different denominators.
for v in [[_sage_const_1 /(sqrt(_sage_const_2 )/x - _sage_const_1 )], [_sage_const_1 /((_sage_const_1  + I)*x + _sage_const_1 )], [_sage_const_1 /(I*x + _sage_const_1 ) + _sage_const_1 /(I*x - _sage_const_1 )], [_sage_const_1 /((_sage_const_2  + I)*x + _sage_const_5 )], [_sage_const_1 /((_sage_const_1  + I)*x + _sage_const_2 )], [_sage_const_1 /x + _sage_const_1 /(I*x + y)], [_sage_const_1 /(x + k) for k in range(_sage_const_1 , _sage_const_23 )]]:
    print(v[:_sage_const_3 ], '|', matrix(SR, [v]).denominator())
d = matrix(SR, [[_sage_const_1 /((_sage_const_1  + I)*x + _sage_const_1 ), _sage_const_1 /((_sage_const_1  - I)*x + _sage_const_1 )]]).denominator().expand(); print((d/d.coefficient(x, _sage_const_2 )).expand())
print(matrix(SR, _sage_const_12 , _sage_const_12 , lambda i, j: _sage_const_1 /(x + i + j + _sage_const_1 )).denominator() == prod([x + k for k in range(_sage_const_1 , _sage_const_24 )]))
# The same with many factors, with roots of variables, and a plain rational input's own sign and factor.
var('a b c z')
for v in [[_sage_const_1 /x, _sage_const_1 /x**(_sage_const_3 /_sage_const_2 )] + [_sage_const_1 /(x + k) for k in range(_sage_const_2 , _sage_const_7 )], [_sage_const_1 /sqrt(x), _sage_const_1 /x] + [_sage_const_1 /(x + k) for k in range(_sage_const_2 , _sage_const_7 )], [_sage_const_1 /sqrt(x + y), _sage_const_1 /(x + y)] + [_sage_const_1 /(x + k) for k in range(_sage_const_2 , _sage_const_7 )],
          [_sage_const_1 /(I*x + _sage_const_1 )] + [_sage_const_1 /(x + k) for k in range(_sage_const_2 , _sage_const_8 )], [_sage_const_1 /(x**_sage_const_2  - _sage_const_1 )] + [_sage_const_1 /(x + k) for k in range(_sage_const_2 , _sage_const_7 )], [_sage_const_1 /(_sage_const_1  - x) + _sage_const_1 /x], [y/(y + z) + y/((_sage_const_3  - _sage_const_3 *y)*(x + _sage_const_3 ))], [_sage_const_3 /_sage_const_2 /(x - _sage_const_1 ) + y/((-_sage_const_3 *x - _sage_const_2 )*(x*y - _sage_const_1 ))],
          [sqrt(_sage_const_2 )/a, _sage_const_1 /a**_sage_const_2 ], [_sage_const_1 /a**_sage_const_2 , sqrt(_sage_const_2 )/a], [sqrt(_sage_const_2 )/x, _sage_const_1 /x**_sage_const_2 , _sage_const_1 /(x + _sage_const_1 )], [_sage_const_1 /(sqrt(_sage_const_2 )*x), _sage_const_1 /x**_sage_const_2 ], [_sage_const_1 /(I*x + sqrt(_sage_const_2 )), _sage_const_1 /(x + _sage_const_1 )]]:
    print(matrix(SR, [v]).denominator())
for n in (_sage_const_6 , _sage_const_7 , _sage_const_12 , _sage_const_22 ):
    print(matrix(SR, [[_sage_const_1 /(_sage_const_2 *x + k) for k in range(_sage_const_1 , n + _sage_const_1 )]]).denominator())
for n in (_sage_const_6 , _sage_const_12 ):
    print(matrix(SR, [[_sage_const_1 /(I*x + k) for k in range(_sage_const_1 , n + _sage_const_1 )]]).denominator(), matrix(SR, [[_sage_const_1 /(x*y + k*z) for k in range(_sage_const_1 , n + _sage_const_1 )]]).denominator())
print(matrix(SR, [[_sage_const_1 /(-y) + _sage_const_1 /(-_sage_const_2 *y), y/((-x + _sage_const_1 /_sage_const_2 )*(-_sage_const_2 *x - _sage_const_4 )), _sage_const_1 /(_sage_const_4 *x - _sage_const_2 /_sage_const_3 *y + _sage_const_3 )]]).denominator().expand())
# No factor twice where one entry has a root and another one I.
for v in [[sqrt(_sage_const_2 )/((_sage_const_1  + I)*x + _sage_const_1 ), _sage_const_1 /((_sage_const_1  + I)*x + _sage_const_1 )**_sage_const_2 ], [sqrt(x)/((_sage_const_1  + I)*x + _sage_const_1 ), _sage_const_1 /((_sage_const_1  + I)*x + _sage_const_1 )**_sage_const_2 ], [_sage_const_1 /((_sage_const_1  + I)*x + _sage_const_1 )**_sage_const_2 , sqrt(_sage_const_3 )/((_sage_const_1  + I)*x + _sage_const_1 ), _sage_const_1 /(x + I)]]:
    print(matrix(SR, [v]).denominator().expand().degree(x))
# A quotient inside a quotient: an integer that can be taken out is not left in.
for v in [[-_sage_const_2 /(_sage_const_4 /z + _sage_const_2 )], [-_sage_const_2 /(_sage_const_2 *sqrt(_sage_const_2 )/z + _sage_const_2 )], [_sage_const_4 /(_sage_const_2 *sqrt(_sage_const_2 )/z + _sage_const_2 )], [_sage_const_2 *I/(_sage_const_4 /z + _sage_const_2 )], [_sage_const_2 *I/(I/y + _sage_const_4 *I)], [-_sage_const_2 /(_sage_const_4 *I/z + _sage_const_2 )], [_sage_const_2 /(-sqrt(_sage_const_2 )/(_sage_const_2 *z - _sage_const_1 ) - _sage_const_1 ) - _sage_const_6 *sqrt(_sage_const_2 )/((_sage_const_2 *x - _sage_const_3 )*(_sage_const_2 *y - _sage_const_2 ))]]:
    print(matrix(SR, [v]).denominator())
# With I: what the numerator has in common (an integer, or I in every term) is taken out, nothing else.
for e in [-_sage_const_6 /(_sage_const_6 /(_sage_const_2 *I/(x + _sage_const_1 ) + _sage_const_2 /_sage_const_3 ) + _sage_const_1 ), _sage_const_1 /(_sage_const_4 *I/z + _sage_const_2 *I), _sage_const_4 *sqrt(_sage_const_2 )/(_sage_const_1 /z + _sage_const_8 *I), sqrt(_sage_const_2 )/(I/(x + _sage_const_1 ) + _sage_const_4 *I), _sage_const_2 *I/(I/z + _sage_const_4 *I), _sage_const_2 /(_sage_const_4 *I/z + _sage_const_2 )]:
    print(matrix(SR, [[e]]).denominator())