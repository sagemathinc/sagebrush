# Generated from ../test_symbolic_index.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_16 = Integer(16); _sage_const_6 = Integer(6); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_11 = Integer(11); _sage_const_99 = Integer(99); _sage_const_24 = Integer(24)# A symbolic number that is whole is an index, a count and a size, as in Sage 10.10: the degree and the coefficients of an
# expression and a derivative are elements of SR (here Integers in the browser, where the answers are the same)
import itertools, math, operator
import numpy as np
def show(*fs):
    out = []
    for g in fs:
        try:
            out.append(str(g()))
        except Exception as e:
            out.append(type(e).__name__)
    print('; '.join(out))
x = SR.var('x'); f = _sage_const_3 *x**_sage_const_2  + x + _sage_const_5 ; g = x + _sage_const_1 ; L = list(range(_sage_const_10 )); n = f.degree(x)
show(lambda: range(n+_sage_const_1 ), lambda: [f.coefficient(x,k) for k in range(n+_sage_const_1 )], lambda: range(n), lambda: [k for k in range(n,-_sage_const_1 ,-_sage_const_1 )], lambda: L[n])
show(lambda: L[:n], lambda: [_sage_const_0 ]*n, lambda: 'a'*n, lambda: n in [_sage_const_1 ,_sage_const_2 ], lambda: {_sage_const_2 :'two'}[n], lambda: bool(n==_sage_const_2 ), lambda: bool(n>_sage_const_1 ), lambda: '%d'%n, lambda: '%s'%n)
show(lambda: int(n), lambda: binomial(n,_sage_const_1 ), lambda: factorial(n), lambda: x**n, lambda: _sage_const_2 **n, lambda: QQ['t'].gen()**n, lambda: n/_sage_const_2 )
show(lambda: n.is_integer(), lambda: matrix(ZZ,n,n), lambda: max(n,_sage_const_1 ), lambda: max([n,g.degree(x)]))
show(lambda: min(n,g.degree(x)), lambda: n-g.degree(x), lambda: [f.derivative(x,k) for k in range(n)])
show(lambda: f.coefficient(x,n), lambda: srange(n+_sage_const_1 ), lambda: sum(f.coefficient(x,k)*_sage_const_3 **k for k in range(n+_sage_const_1 )), lambda: list(range(_sage_const_10 ))[n-_sage_const_1 ])
show(lambda: is_prime(n), lambda: gcd(n,_sage_const_4 ), lambda: round(n/_sage_const_3 ,_sage_const_2 ), lambda: bool(n), lambda: not n, lambda: str(np.array([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ])[n]))
show(lambda: [c for c,e in f.coefficients(x)], lambda: [e for c,e in f.coefficients(x)])
show(lambda: [L[e] for c,e in f.coefficients(x)], lambda: range(f.coefficients(x)[-_sage_const_1 ][_sage_const_1 ]+_sage_const_1 ), lambda: sum(c*_sage_const_3 **e for c,e in f.coefficients(x)))
show(lambda: sorted(e for c,e in f.coefficients(x)), lambda: [_sage_const_2 **e for c,e in f.coefficients(x)], lambda: [factor(c) for c,e in f.coefficients(x)])
show(lambda: [gcd(c,_sage_const_2 ) for c,e in f.coefficients(x)], lambda: gcd([c for c,e in f.coefficients(x)]), lambda: lcm([c for c,e in f.coefficients(x)]))
show(lambda: [ZZ(c) for c,e in f.coefficients(x)], lambda: [c/_sage_const_2  for c,e in f.coefficients(x)], lambda: [c%_sage_const_2  for c,e in f.coefficients(x)])
show(lambda: [is_prime(c) for c,e in f.coefficients(x)], lambda: [L[c] for c,e in f.coefficients(x)], lambda: f.coefficients(x,sparse=False)[n])
show(lambda: QQ['t']([c for c in f.coefficients(x,sparse=False)]), lambda: vector(QQ,[c for c in f.coefficients(x,sparse=False)]))
show(lambda: matrix(QQ,_sage_const_1 ,_sage_const_3 ,f.coefficients(x,sparse=False)), lambda: range(diff(_sage_const_5 *x,x)), lambda: L[diff(_sage_const_2 *x,x)], lambda: diff(_sage_const_4 *x,x)/_sage_const_2 )
show(lambda: gcd(diff(_sage_const_4 *x,x),_sage_const_2 ), lambda: is_prime(diff(_sage_const_5 *x,x)), lambda: diff(_sage_const_4 ), lambda: diff(_sage_const_5 ), lambda: derivative(_sage_const_5 )+_sage_const_1 )
show(lambda: matrix(SR,_sage_const_2 ,_sage_const_2 ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]).list()[_sage_const_1 ], lambda: [L[a] for a in identity_matrix(SR,_sage_const_2 ).list()])
# every whole symbolic number, wherever Python and the library want an integer
K = QuadraticField(_sage_const_5 , 'a'); P = K.primes_above(_sage_const_5 )[_sage_const_0 ]; t = QQ['t'].gen(); s = QQ[['s']].gen(); M = matrix(ZZ, _sage_const_4 , _sage_const_4 , range(_sage_const_16 ))
for d in [f.degree(x), f.coefficients(x)[_sage_const_2 ][_sage_const_1 ], f.coefficients(x)[_sage_const_1 ][_sage_const_0 ], f.coefficients(x, sparse=False)[_sage_const_2 ], diff(_sage_const_3 ), diff(_sage_const_3 *x, x), matrix(SR, _sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]).list()[_sage_const_3 ], SR(_sage_const_2 ), sqrt(SR(_sage_const_4 )), _sage_const_2 *sin(pi/_sage_const_6 ), SR(_sage_const_9 )/_sage_const_3 , P.norm(), norm(K(_sage_const_2 )), K(_sage_const_3 ).trace(), list(K(_sage_const_6 ))[_sage_const_0 ], divisors(QQ(_sage_const_12 ))[_sage_const_2 ]]:
    z = d if parent(d) is SR else ZZ(d)  # Sage refuses a rational as a count of a list and as padto; here it is taken in the browser
    show(lambda: operator.index(d), lambda: range(d), lambda: L[d], lambda: L[d:], lambda: L[::d + _sage_const_1 ], lambda: [_sage_const_7 ]*z, lambda: d*'ab', lambda: bytes(d), lambda: hex(d), lambda: L.pop(d - d), lambda: L.insert(_sage_const_0 , _sage_const_0 ), lambda: 'a'.ljust(d + _sage_const_1 , '.'))
    show(lambda: math.factorial(d), lambda: math.gcd(d, _sage_const_4 ), lambda: math.comb(_sage_const_7 , d), lambda: math.floor(d), lambda: len(list(itertools.product([_sage_const_0 , _sage_const_1 ], repeat=d))), lambda: list(itertools.combinations(range(_sage_const_3 ), d)))
    show(lambda: np.zeros(d).tolist(), lambda: np.ones(d, int).tolist(), lambda: np.array([_sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 ]).tolist()[d], lambda: np.zeros((d, _sage_const_2 )).shape, lambda: vector([_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 ])[d], lambda: (_sage_const_1  + _sage_const_2 *t + _sage_const_3 *t**_sage_const_2 )[d], lambda: (_sage_const_1  + s + O(s**_sage_const_9 ))[d], lambda: M[d - d, _sage_const_1 ], lambda: Zmod(d + _sage_const_5 ), lambda: K.gen()**d)
    show(lambda: gcd(d, _sage_const_4 ), lambda: gcd(_sage_const_4 , d), lambda: lcm(d, _sage_const_6 ), lambda: gcd([d, _sage_const_6 , _sage_const_4 ]), lambda: _sage_const_9 .gcd(d), lambda: binomial(_sage_const_9 , d), lambda: factorial(d), lambda: falling_factorial(_sage_const_9 , d), lambda: rising_factorial(_sage_const_9 , d), lambda: fibonacci(d))
    show(lambda: _sage_const_3  << d, lambda: _sage_const_99  >> d, lambda: _sage_const_5 .powermod(d, _sage_const_7 ), lambda: power_mod(_sage_const_3 , d, _sage_const_7 ), lambda: pow(_sage_const_3 , d), lambda: _sage_const_24 .str(d + _sage_const_7 ), lambda: _sage_const_24 .digits(padto=z), lambda: _sage_const_24 .digits(d + _sage_const_2 ), lambda: QuadraticField(d + _sage_const_11 ), lambda: K.primes_above(d + _sage_const_2 )[_sage_const_0 ].norm())
    show(lambda: matrix(ZZ, d, d), lambda: matrix(d).nrows(), lambda: matrix(ZZ, _sage_const_2 , d), lambda: matrix(_sage_const_2 , _sage_const_2 , d), lambda: matrix(QQ, _sage_const_2 , _sage_const_2 , d).det(), lambda: matrix(GF(_sage_const_7 ), _sage_const_2 , _sage_const_2 , d).trace(), lambda: matrix(z + _sage_const_1 , _sage_const_1 , [d]*(z + _sage_const_1 )).dimensions(), lambda: matrix(QQ, d + _sage_const_1 , d + _sage_const_1 , lambda i, j: i + j).trace(), lambda: M**d == prod([M]*z, M**_sage_const_0 ))
# one that is not whole is refused, and so is an unknown
for d in [SR(_sage_const_5 /_sage_const_2 ), sqrt(SR(_sage_const_2 )), x, pi, SR(I), x == _sage_const_2 ]:
    show(lambda: operator.index(d), lambda: range(d), lambda: L[d], lambda: L[:d], lambda: [_sage_const_7 ]*d, lambda: math.factorial(d), lambda: np.zeros(d), lambda: vector([_sage_const_1 , _sage_const_2 , _sage_const_3 ])[d], lambda: _sage_const_3  << d, lambda: matrix(ZZ, d, d), lambda: _sage_const_5 .powermod(d, _sage_const_7 ))
# gcd and lcm in SR
show(lambda: gcd(SR(_sage_const_6 ), _sage_const_2 /_sage_const_3 ), lambda: gcd(SR(_sage_const_1 /_sage_const_2 ), _sage_const_2 /_sage_const_3 ), lambda: gcd(SR(_sage_const_4 /_sage_const_3 ), SR(_sage_const_0 )), lambda: gcd(SR(-_sage_const_4 ), _sage_const_0 ), lambda: gcd([SR(_sage_const_4 /_sage_const_3 ), _sage_const_0 , _sage_const_2 ]), lambda: gcd(_sage_const_4 /_sage_const_3 , SR(_sage_const_1 )))
show(lambda: lcm(SR(_sage_const_6 ), _sage_const_2 /_sage_const_3 ), lambda: lcm(SR(_sage_const_1 /_sage_const_2 ), _sage_const_2 /_sage_const_3 ), lambda: lcm(SR(-_sage_const_6 ), _sage_const_4 ), lambda: lcm(SR(-_sage_const_6 ), SR(-_sage_const_4 )), lambda: lcm([SR(_sage_const_6 ), _sage_const_4 , _sage_const_10 ]), lambda: lcm(SR(_sage_const_6 ), _sage_const_0 ))
print(parent(gcd(SR(_sage_const_6 ), _sage_const_4 )) is SR, parent(lcm(_sage_const_4 , SR(_sage_const_6 ))) is SR, parent(K.gen()**SR(_sage_const_2 )) is K, parent(falling_factorial(_sage_const_5 , SR(_sage_const_2 ))) is ZZ, _sage_const_24 .digits(padto=sqrt(SR(_sage_const_2 ))))