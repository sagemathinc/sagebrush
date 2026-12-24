# Generated from ../test_residues_beside_polynomials.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p2 = RealNumber('0.2'); _sage_const_10 = Integer(10); _sage_const_100 = Integer(100); _sage_const_1e400 = RealNumber('1e400'); _sage_const_1en400 = RealNumber('1e-400'); _sage_const_0p3 = RealNumber('0.3'); _sage_const_7 = Integer(7)# (vectors over residues and over polynomials; a decimal in an interval; numbers in strings: #23518's review)
for S in (QQ, ZZ):
    P = PolynomialRing(S, 'x'); Q = P.quotient(P.gen()**_sage_const_2  + _sage_const_1 ); q = Q.gen()
    for B in (RDF, CDF, CC, RR, QQbar, QuadraticField(_sage_const_2 , 'a'), Zp(_sage_const_5 ), QQ, ZZ):
        r = []
        for R in (PolynomialRing(B, 'x'), PolynomialRing(B, 'y')) + (() if B is Zp(_sage_const_5 ) else (PolynomialRing(B, 'x, y'), PolynomialRing(B, 'u, v'))):
            g = R.gen(_sage_const_0 )
            r += [vector(Q, [_sage_const_1 , _sage_const_2 ]) == vector(R, [_sage_const_1 , _sage_const_2 ]), vector(R, [g, _sage_const_1 ]) == vector(Q, [q, _sage_const_1 ]),
                  vector(Q, [-_sage_const_1 , _sage_const_1 ]) == vector(R, [g**_sage_const_2 , _sage_const_1 ]), vector(Q, [_sage_const_1 , _sage_const_2 ]) == vector(R, [_sage_const_1 , _sage_const_3 ])]
        print(S, B, ''.join(str(t)[_sage_const_0 ] for t in r))
P = GF(_sage_const_5 )['x']; Q = P.quotient(P.gen()**_sage_const_2  + _sage_const_2 ); R = ZZ['x, y']
print(vector(Q, [Q.gen(), -_sage_const_2 ]) == vector(R, [R.gen(_sage_const_0 ), _sage_const_3 ]), vector(Q, [_sage_const_1 , _sage_const_1 ]) == vector(R, [R.gen(_sage_const_1 ), _sage_const_1 ]))
R = QQ['y, z']['x']; P = QQ['x']; Q = P.quotient(P.gen()**_sage_const_2  + _sage_const_1 )
print(vector(Q, [-_sage_const_1 , _sage_const_1 ]) == vector(R, [R.gen()**_sage_const_2 , _sage_const_1 ]), vector(Q, [-_sage_const_1 , _sage_const_1 ]) == vector(R, [R.gen(), _sage_const_1 ]))

for R in (QQ['x, y']['t'], QQ['x']['t'], RDF['x']['t']):
    g = R(R.base_ring().gen(_sage_const_0 ))
    print(vector(Q, [Q.gen(), _sage_const_1 ]) == vector(R, [g, _sage_const_1 ]), vector(Q, [-_sage_const_1 , _sage_const_1 ]) == vector(R, [g**_sage_const_2 , _sage_const_1 ]), vector(Q, [_sage_const_1 , _sage_const_2 ]) == vector(R, [_sage_const_1 , R.gen()]))
R = QQ['y, z']['x']; P = QQ['z']; Q = P.quotient(P.gen()**_sage_const_2  + _sage_const_1 )
for I in (RIF(_sage_const_0p1 ), RIF(_sage_const_0 , _sage_const_0p1 ), RIF(_sage_const_0p1 , _sage_const_0p2 ), RIF(_sage_const_1 /_sage_const_10 ), RealIntervalField(_sage_const_100 )(_sage_const_0p1 ), RIF(_sage_const_1e400 ), RIF(_sage_const_1en400 )):
    print([x in I for x in (_sage_const_0p1 , RR(_sage_const_0p1 ), _sage_const_1 /_sage_const_10 , RDF(_sage_const_0p1 ), _sage_const_0p3 , _sage_const_1e400 , _sage_const_1en400 , _sage_const_0 )])

def attempt(f):
    try:
        return f()
    except (TypeError, SyntaxError):
        return 'refused'

for R in (QQ['x, y'], ZZ['x, y'], GF(_sage_const_7 )['x, y'], RR['x, y'], Frac(QQ['x, y'])):
    print([attempt(lambda: R(s)) for s in ('0x10', '0b101*x', '0o17', '1_000*x', 'x^0x2', 'x^1_0', '0x1e3', '0x1e+3', '017', '0_7', '1__0 + x')])
print(RR['x, y']('1_0.5*x + 1e1_0'))

# (fields of one size with other generators, after the merge of master)
A, B, C = GF(_sage_const_5 , modulus='conway'), GF(_sage_const_5 , modulus='first_lexicographic'), GF(_sage_const_5 )
print([X == Y for X in (A, B, C) for Y in (A, B, C, GF(_sage_const_5 , modulus='conway'))], hash(A) == hash(GF(_sage_const_5 , modulus='conway')))
print([(X(_sage_const_2 ) + Y(_sage_const_1 )).parent() is X for X in (A, B, C) for Y in (A, B, C, Zmod(_sage_const_5 ))], (Zmod(_sage_const_5 )(_sage_const_2 ) + A(_sage_const_1 )).parent() is A)

# (beside numbers)
P = QQ['x']; (x,) = P._first_ngens(1)
for Q in (P.quotient(x**_sage_const_2  + _sage_const_1 ), P.quotient(x**_sage_const_3  - _sage_const_2 , 'c')):
    print([''.join(str(b)[_sage_const_0 ] for b in (vector(Q, [_sage_const_1 , _sage_const_2 ]) == vector(F, e), vector(F, e) == vector(Q, [_sage_const_1 , _sage_const_2 ]))) for F in (QQ, RR, RDF, CC, CDF, QQbar, AA, QuadraticField(_sage_const_2 , 'a')) for e in ([_sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_3 ])])
c = P.quotient(x**_sage_const_3  - _sage_const_2 , 'c').gen()
print(vector([c, _sage_const_1 ]) == vector(c.parent(), [c, _sage_const_1 ]), vector([c, _sage_const_1 /_sage_const_2 ]) != vector(c.parent(), [c, _sage_const_1 ]))