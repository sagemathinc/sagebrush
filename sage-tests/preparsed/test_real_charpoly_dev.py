# Generated from ../test_real_charpoly_dev.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_1e10 = RealNumber('1e10'); _sage_const_0 = Integer(0); _sage_const_1e8 = RealNumber('1e8'); _sage_const_1en8 = RealNumber('1e-8'); _sage_const_1en16 = RealNumber('1e-16'); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1en17 = RealNumber('1e-17'); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_2en16 = RealNumber('2e-16'); _sage_const_4 = Integer(4); _sage_const_1e200 = RealNumber('1e200'); _sage_const_1en200 = RealNumber('1e-200'); _sage_const_2026 = Integer(2026); _sage_const_6364136223846793005 = Integer(6364136223846793005); _sage_const_1442695040888963407 = Integer(1442695040888963407); _sage_const_64 = Integer(64); _sage_const_20 = Integer(20); _sage_const_19 = Integer(19); _sage_const_9 = Integer(9); _sage_const_100 = Integer(100); _sage_const_50 = Integer(50); _sage_const_30 = Integer(30); _sage_const_10 = Integer(10); _sage_const_17 = Integer(17); _sage_const_40 = Integer(40); _sage_const_199 = Integer(199); _sage_const_99 = Integer(99); _sage_const_81 = Integer(81); _sage_const_24 = Integer(24); _sage_const_53 = Integer(53); _sage_const_45 = Integer(45); _sage_const_540 = Integer(540); _sage_const_61 = Integer(61); _sage_const_60 = Integer(60); _sage_const_600 = Integer(600); _sage_const_1000 = Integer(1000); _sage_const_400 = Integer(400); _sage_const_80 = Integer(80); _sage_const_49 = Integer(49); _sage_const_11 = Integer(11); _sage_const_2e200 = RealNumber('2e200'); _sage_const_12 = Integer(12); _sage_const_5000 = Integer(5000); _sage_const_4000 = Integer(4000); _sage_const_3000 = Integer(3000); _sage_const_6000 = Integer(6000); _sage_const_2500 = Integer(2500); _sage_const_20000 = Integer(20000); _sage_const_13 = Integer(13); _sage_const_1500 = Integer(1500); _sage_const_2p0 = RealNumber('2.0'); _sage_const_300 = Integer(300); _sage_const_14 = Integer(14); _sage_const_530 = Integer(530); _sage_const_1p7 = RealNumber('1.7'); _sage_const_535 = Integer(535); _sage_const_1p1 = RealNumber('1.1'); _sage_const_532 = Integer(532); _sage_const_1p3 = RealNumber('1.3'); _sage_const_534 = Integer(534); _sage_const_531 = Integer(531); _sage_const_538 = Integer(538); _sage_const_537 = Integer(537); _sage_const_1p9 = RealNumber('1.9'); _sage_const_15 = Integer(15); _sage_const_1022 = Integer(1022); _sage_const_545 = Integer(545)# charpoly, minpoly and adjugate of real and complex matrices are those of the stored numbers, rounded once
for F in (RR, RDF, CC, CDF):
    print(_sage_const_1 , matrix(F, [[_sage_const_1e10 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]).charpoly(), '|', matrix(F, [[_sage_const_1e8 , _sage_const_1 ], [_sage_const_1 , _sage_const_1en8 ]]).charpoly(), '|', matrix(F, [[_sage_const_1en16 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 /_sage_const_3 ]]).charpoly())
    print(_sage_const_2 , matrix(F, [[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [_sage_const_1en17 , _sage_const_5 , _sage_const_6 ], [_sage_const_7 , _sage_const_8 , _sage_const_1e10 ]]).charpoly())
    print(_sage_const_3 , matrix(F, [[_sage_const_1en16 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]).charpoly().list(), matrix(F, [[_sage_const_2en16 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]).charpoly().list())
print(_sage_const_4 , matrix(RDF, [[_sage_const_1e200 , _sage_const_1 ], [_sage_const_1 , _sage_const_1e200 ]]).charpoly(), '|', matrix(RDF, [[_sage_const_1en200 , _sage_const_0 ], [_sage_const_0 , _sage_const_1en200 ]]).minpoly())
print(_sage_const_4 , matrix(RR, [[_sage_const_2 , _sage_const_0 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_5 ]]).minpoly(), '|', matrix(CC, [[_sage_const_1 /_sage_const_3 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 /_sage_const_3 ]]).minpoly())
print(_sage_const_5 , matrix(RR, [[_sage_const_1e8 , _sage_const_1 ], [_sage_const_1 , _sage_const_1en8 ]]).adjugate().list(), matrix(RDF, _sage_const_2 , _sage_const_2 ).adjugate().list())
# the exact polynomials and cofactors, over QQ and Q(I)
state = [_sage_const_2026 ]
def rand(n):
    state[_sage_const_0 ] = (state[_sage_const_0 ]*_sage_const_6364136223846793005  + _sage_const_1442695040888963407 ) % _sage_const_2 **_sage_const_64
    return (state[_sage_const_0 ] >> _sage_const_20 ) % n
def number(kind):
    k = rand(_sage_const_8 ) if kind else _sage_const_1
    if k == _sage_const_0 : return QQ(_sage_const_0 )
    if k < _sage_const_3 : return QQ(rand(_sage_const_19 ) - _sage_const_9 )
    if k == _sage_const_3 : return QQ(rand(_sage_const_100 ) - _sage_const_50 )/_sage_const_2 **_sage_const_30
    if k == _sage_const_4 : return QQ(rand(_sage_const_100 ))/_sage_const_10 **_sage_const_17
    if k == _sage_const_5 : return QQ(rand(_sage_const_100 ))*_sage_const_10 **_sage_const_10
    if k == _sage_const_6 : return QQ(rand(_sage_const_2 **_sage_const_40 ))/_sage_const_2 **_sage_const_40
    return QQ(rand(_sage_const_199 ) - _sage_const_99 )/_sage_const_100 *QQ(_sage_const_10 )**(rand(_sage_const_81 ) - _sage_const_40 )
def exact(x):
    return QQ(x.exact_rational()) if hasattr(x, 'exact_rational') else QQ(float(x).as_integer_ratio()[_sage_const_0 ])/QQ(float(x).as_integer_ratio()[_sage_const_1 ])
K = QuadraticField(-_sage_const_1 , 'i')
for F in (RR, RDF, RealField(_sage_const_100 ), RealField(_sage_const_24 ), RealField(_sage_const_53 , rnd='RNDU'), CC, CDF, ComplexField(_sage_const_100 )):
    G = {CC: RR, CDF: RDF, ComplexField(_sage_const_100 ): RealField(_sage_const_100 )}.get(F, F); cx = G is not F; done = [_sage_const_0 , _sage_const_0 , _sage_const_0 ]; count = _sage_const_20  if cx else _sage_const_45
    for t in range(count):
        n = _sage_const_1  + rand(_sage_const_4  if cx else _sage_const_7  if t % _sage_const_9  else _sage_const_8 ); kind = t % _sage_const_5
        a = [[number(kind) if j <= i or kind != _sage_const_2  else QQ(_sage_const_0 ) for i in range(n)] for j in range(n)]
        b = [[number(kind) if cx and t % _sage_const_3  else QQ(_sage_const_0 ) for i in range(n)] for j in range(n)]
        if kind == _sage_const_3  and n > _sage_const_1 : a[-_sage_const_1 ], b[-_sage_const_1 ] = a[_sage_const_0 ], b[_sage_const_0 ]
        A = matrix(F, n, n, [F(G(x), G(y)) if cx else F(x) for r, s in zip(a, b) for x, y in zip(r, s)])
        E = matrix(K, n, n, [exact(x.real()) + exact(x.imag())*K.gen() for x in A.list()]) if cx else matrix(QQ, n, n, [exact(x) for x in A.list()])
        near = lambda c: F(*(G(u) for u in c.list())) if cx else F(c)
        done[_sage_const_0 ] += A.charpoly().list() == [near(c) for c in E.charpoly().list()]
        done[_sage_const_1 ] += A.minpoly().list() == [near(c) for c in E.minpoly().list()]
        done[_sage_const_2 ] += A.adjugate().list() == [near(c) for c in E.adjugate().list()]
    print(_sage_const_6 , F, done == [count]*_sage_const_3 , done)
# what is decided from these polynomials is decided before rounding, though coefficients round to 0
t, h = RDF('1e-200'), _sage_const_2 **(-_sage_const_540 )
for F in (RDF, CDF):
    for A in (matrix(F, [[t, _sage_const_0 , _sage_const_0 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 , _sage_const_0 ], [_sage_const_0 , -_sage_const_1 , -_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_0 , -t]]), matrix(F, [[_sage_const_0 , t], [t, _sage_const_0 ]]), matrix(F, [[t, _sage_const_0 ], [_sage_const_0 , t]]), matrix(F, [[t, _sage_const_1 ], [_sage_const_0 , -t]]), matrix(F, [[_sage_const_0 , t], [-t, _sage_const_0 ]]), diagonal_matrix(F, [_sage_const_1 , _sage_const_1 , h, -h]), matrix(F, [[t, t], [-t, -t]])):
        print(_sage_const_7 , A.is_nilpotent(), '|', A.fcp(), '|', A.minpoly().degree())
# a negative number that rounds to 0 gives -0
def parts(x):
    return [float(y).hex() for y in ((x.real(), x.imag()) if hasattr(x, 'imag') else (x,))]
for F in (RDF, CDF):
    A = diagonal_matrix(F, [_sage_const_1 , _sage_const_1 , h, -h])
    print(_sage_const_8 , parts(A.adjugate()[_sage_const_0 , _sage_const_0 ]), parts(A.adjugate()[_sage_const_0 , _sage_const_1 ]), parts(A.charpoly()[_sage_const_0 ]), parts(A.minpoly()[_sage_const_0 ]), parts(A.minpoly()[_sage_const_1 ]))
print(_sage_const_8 , parts(diagonal_matrix(CDF, [_sage_const_1 , CDF(_sage_const_0 , h), -h]).adjugate()[_sage_const_0 , _sage_const_0 ]), parts(diagonal_matrix(CDF, [CDF(h, _sage_const_1 ), h]).charpoly()[_sage_const_0 ]))
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    F = RealField(_sage_const_40 , rnd=rnd); w = F(_sage_const_2 )**(-_sage_const_2 **_sage_const_61  - _sage_const_5 ); A = diagonal_matrix(F, [_sage_const_1 , w, -w]); B = diagonal_matrix(F, [w, _sage_const_1 , w])
    print(_sage_const_8 , rnd, A.adjugate()[_sage_const_0 , _sage_const_0 ], (-w)*w, B.adjugate()[_sage_const_1 , _sage_const_1 ], w*w, A.charpoly()[_sage_const_1 ], A.minpoly()[_sage_const_1 ], B.charpoly()[_sage_const_0 ], A.is_nilpotent())
# against the exact numbers, zeros with their signs
from fractions import Fraction
def double(q):
    return float(Fraction(int(q.numerator()), int(q.denominator()))).hex()
done = [_sage_const_0 ]*_sage_const_4
for t in range(_sage_const_60 ):
    n, k = _sage_const_2  + rand(_sage_const_4 ), rand(_sage_const_3 )
    A = matrix(RDF, n, n, [RDF((rand(_sage_const_7 ) - _sage_const_3 )*_sage_const_2 **(-rand([_sage_const_600 , _sage_const_1000 , _sage_const_400 ][k]))) for _ in range(n**_sage_const_2 )])
    if t % _sage_const_3  == _sage_const_0 : A[n - _sage_const_1 ] = A[_sage_const_0 ]
    E = matrix(QQ, n, n, [exact(x) for x in A.list()]); f = E.charpoly()
    done[_sage_const_0 ] += [float(x).hex() for x in A.charpoly().list()] == [double(c) for c in f.list()]
    done[_sage_const_1 ] += [float(x).hex() for x in A.minpoly().list()] == [double(c) for c in E.minpoly().list()]
    done[_sage_const_2 ] += [float(x).hex() for x in A.adjugate().list()] == [double(c) for c in E.adjugate().list()]
    done[_sage_const_3 ] += A.is_nilpotent() == (f == f.parent().gen()**n)
print(_sage_const_9 , done == [_sage_const_60 ]*_sage_const_4 , done)
# powers of 2 very far apart
F = RealField(_sage_const_64 ); z = F(_sage_const_2 )**(-(_sage_const_2 **_sage_const_53 )); C = ComplexField(_sage_const_64 )
A = matrix(F, _sage_const_9 , _sage_const_9 , lambda i, j: z if (i, j) == (_sage_const_0 , _sage_const_1 ) else int(i == j))
print(_sage_const_10 , A.minpoly(), matrix(F, _sage_const_9 , _sage_const_9 , lambda i, j: z if i == j else _sage_const_1 ).minpoly(), diagonal_matrix(F, [z, z, _sage_const_1 ]).minpoly().list())
print(_sage_const_10 , matrix(C, _sage_const_9 , _sage_const_9 , lambda i, j: C(_sage_const_0 , z) if (i, j) == (_sage_const_0 , _sage_const_1 ) else C(_sage_const_0 , _sage_const_1 )*int(i == j)).minpoly())
print(_sage_const_10 , matrix(F, _sage_const_9 , _sage_const_9 , lambda i, j: z if (i, j) == (_sage_const_0 , _sage_const_1 ) else (i*j) % _sage_const_5  + int(i == j)).minpoly())
M = matrix(RealField(_sage_const_80 ), _sage_const_10 , _sage_const_10 , lambda i, j: RealField(_sage_const_80 )(_sage_const_2 )**(_sage_const_10 **_sage_const_6 ) if i == j else i - j)
print(_sage_const_10 , M.minpoly().list(), M.adjugate()[_sage_const_0 , _sage_const_0 ], M.adjugate()[_sage_const_0 , _sage_const_1 ])
M = matrix(F, _sage_const_10 , _sage_const_10 , lambda i, j: (z if (i + j) % _sage_const_3  else _sage_const_1 /z) if j >= i else _sage_const_0 )
print(_sage_const_10 , M.charpoly().list()[:_sage_const_3 ], M.adjugate()[_sage_const_0 , _sage_const_0 ], M.adjugate()[_sage_const_0 , _sage_const_9 ], M.is_nilpotent())
M = matrix(F, _sage_const_9 , _sage_const_9 , lambda i, j: F(_sage_const_3 )**i*F(_sage_const_2 )**((_sage_const_7 **(i + _sage_const_9 *j)) % _sage_const_2 **_sage_const_50  - _sage_const_2 **_sage_const_49 ))
print(_sage_const_10 , M.charpoly()[_sage_const_8 ], M.trace(), M.charpoly()[_sage_const_0 ] == (-_sage_const_1 )**_sage_const_9 *M.det(), M.adjugate().nrows())
# coefficients above all doubles
print(_sage_const_11 , matrix(RDF, [[_sage_const_1e200 , _sage_const_0 ], [_sage_const_0 , _sage_const_2e200 ]]).fcp())
# against coefficients and cofactors from Python's integers and fractions (Faddeev and LeVerrier's recursion), rounded here
def fraction(x):
    q = exact(x)
    return Fraction(int(q.numerator()), int(q.denominator()))
def near(q, p):
    if q == _sage_const_0 : return q
    a, b = abs(q.numerator), q.denominator
    e = a.bit_length() - b.bit_length() - p
    if a*_sage_const_2 **max(-e, _sage_const_0 ) >= b*_sage_const_2 **max(e, _sage_const_0 )*_sage_const_2 **p: e += _sage_const_1
    m, r = divmod(a*_sage_const_2 **max(-e, _sage_const_0 ), b*_sage_const_2 **max(e, _sage_const_0 ))
    if _sage_const_2 *r > b*_sage_const_2 **max(e, _sage_const_0 ) or _sage_const_2 *r == b*_sage_const_2 **max(e, _sage_const_0 ) and m % _sage_const_2 : m += _sage_const_1
    return Fraction(m)*Fraction(_sage_const_2 )**e*(_sage_const_1  if q > _sage_const_0  else -_sage_const_1 )
def exactly(A):
    n = int(A.nrows()); a = [[fraction(x) for x in r] for r in A.rows()]
    d = max(x.denominator for r in a for x in r)  # (a power of 2)
    a = [[int(x*d) for x in r] for r in a]
    M, cs = [[int(i == j) for j in range(n)] for i in range(n)], [int(_sage_const_1 )]
    for k in range(_sage_const_1 , n + _sage_const_1 ):
        adj = M
        M = [[sum(x*M[l][j] for l, x in enumerate(r) if x) for j in range(n)] for r in a]
        cs.append(-sum(M[i][i] for i in range(n))//int(k))
        for i in range(n): M[i][i] += cs[-_sage_const_1 ]
    return [Fraction(c, d**k) for k, c in enumerate(cs)][::-_sage_const_1 ], [Fraction(x if n % _sage_const_2  else -x, d**(n - _sage_const_1 )) for r in adj for x in r]
def agrees(A):
    cs, adj = exactly(A); p = int(A.base_ring().precision())
    return [[fraction(x) for x in A.charpoly().list()] == [near(c, p) for c in cs], [fraction(x) for x in A.adjugate().list()] == [near(c, p) for c in adj], sum(_sage_const_1  for i, c in enumerate(adj) if c and (i//int(A.nrows()) + i) % int(_sage_const_2 ))]
# exponents thousands apart, below and above 8 x 8; the last number counts cofactors of odd places that aren't 0
two = RR(_sage_const_2 )
print(_sage_const_12 , agrees(matrix(RR, _sage_const_3 , [_sage_const_3 *two**_sage_const_5000 , _sage_const_1 , two**(-_sage_const_4000 ), _sage_const_5 , _sage_const_7 *two**_sage_const_3000 , two**(-_sage_const_6000 )/_sage_const_3 , two**_sage_const_2500 , _sage_const_1 /_sage_const_3 , _sage_const_11 *two**(-_sage_const_5000 )])))
print(_sage_const_12 , agrees(matrix(RR, _sage_const_3 , [two**_sage_const_20000 , _sage_const_1 , _sage_const_0 , _sage_const_1 , two**(-_sage_const_20000 )*(_sage_const_1  - two**(-_sage_const_40 )), _sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_2 ])), matrix(RR, [[two**_sage_const_20000 , _sage_const_1 ], [_sage_const_1 , two**(-_sage_const_20000 )*(_sage_const_1  - two**(-_sage_const_40 ))]]).charpoly()[_sage_const_0 ] == -two**(-_sage_const_40 ))
print(_sage_const_12 , agrees(matrix(RR, _sage_const_4 , _sage_const_4 , lambda i, j: (_sage_const_3 *i - _sage_const_2 *j + _sage_const_1 )*two**(_sage_const_3000 *((i*i + _sage_const_2 *j) % _sage_const_5 ) - _sage_const_6000 ))))
for n in (_sage_const_9 , _sage_const_10 ):
    print(_sage_const_12 , n, agrees(matrix(RR, n, n, lambda i, j: (i + _sage_const_2 *j + _sage_const_1 )*two**(_sage_const_3000 *((i + j) % _sage_const_3 ) - _sage_const_3000 ) if j in (i, i + _sage_const_1 ) or (i, j) == (n - _sage_const_1 , _sage_const_0 ) else _sage_const_0 )))
# a coefficient that the first pass, with the entries cut off, gets wrong
print(_sage_const_13 , agrees(matrix(RR, _sage_const_3 , [two**_sage_const_1500 , _sage_const_1 , _sage_const_0 , _sage_const_1 , two**(-_sage_const_1500 )*(_sage_const_1  + two**(-_sage_const_40 )), _sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 ])))
A = matrix(RDF, _sage_const_9 , _sage_const_9 , lambda i, j: {(_sage_const_0 , _sage_const_0 ): _sage_const_2p0 **_sage_const_300 , (_sage_const_0 , _sage_const_1 ): _sage_const_1 , (_sage_const_1 , _sage_const_0 ): _sage_const_1 , (_sage_const_1 , _sage_const_1 ): _sage_const_2p0 **(-_sage_const_300 )*(_sage_const_1  + _sage_const_2p0 **(-_sage_const_40 ))}.get((int(i), int(j)), int(i == j)))
print(_sage_const_13 , [float(x) for x in A.charpoly().list()] == [float(near(c, _sage_const_53 )) for c in exactly(A)[_sage_const_0 ]], A.charpoly()[_sage_const_0 ], A.minpoly()[_sage_const_0 ], A.adjugate()[_sage_const_8 , _sage_const_8 ])
# above the largest double with either sign
A = diagonal_matrix(RDF, [_sage_const_1e200 , -_sage_const_1e200 , _sage_const_1 ]); B = diagonal_matrix(CDF, [CDF(_sage_const_0 , _sage_const_1e200 ), CDF(_sage_const_1e200 , _sage_const_0 ), _sage_const_1 ])
print(_sage_const_14 , A.charpoly().list(), A.minpoly().list(), A.adjugate().list()); print(_sage_const_14 , [float(x).hex() for x in (B.adjugate()[_sage_const_2 , _sage_const_2 ].imag(), B.charpoly()[_sage_const_0 ].imag())], diagonal_matrix(RDF, [_sage_const_1e200 , _sage_const_2e200 ]).charpoly().list())
# results that are subnormal doubles; 3*(1 - 2^(-60))/2 of the least one is rounded down
A = matrix(RDF, _sage_const_3 , [_sage_const_2p0 **(-_sage_const_530 )/_sage_const_3 , _sage_const_1p7 *_sage_const_2p0 **(-_sage_const_535 ), _sage_const_2p0 **(-_sage_const_540 ), -_sage_const_1p1 *_sage_const_2p0 **(-_sage_const_532 ), _sage_const_1p3 *_sage_const_2p0 **(-_sage_const_534 ), _sage_const_2p0 **(-_sage_const_531 ), _sage_const_2p0 **(-_sage_const_538 ), _sage_const_2p0 **(-_sage_const_537 )/_sage_const_7 , _sage_const_1p9 ])
cs, adj = exactly(A)
print(_sage_const_15 , [float(x).hex() for x in A.charpoly().list()] == [float(c).hex() for c in cs], [float(x).hex() for x in A.adjugate().list()] == [float(c).hex() for c in adj], sum(_sage_const_1  for c in cs + adj if _sage_const_0  < abs(c) < Fraction(_sage_const_2 )**(-_sage_const_1022 )), A.adjugate()[_sage_const_2 , _sage_const_2 ])
A = diagonal_matrix(RDF, [_sage_const_3 *(_sage_const_1  + _sage_const_2p0 **(-_sage_const_30 ))*_sage_const_2p0 **(-_sage_const_530 ), (_sage_const_1  - _sage_const_2p0 **(-_sage_const_30 ))*_sage_const_2p0 **(-_sage_const_545 ), -_sage_const_1 ]); cs, adj = exactly(A)
print(_sage_const_15 , [float(x).hex() for x in A.charpoly().list()] == [float(c).hex() for c in cs], [float(x).hex() for x in A.adjugate().list()] == [float(c).hex() for c in adj], A.charpoly()[_sage_const_0 ], A.minpoly()[_sage_const_0 ], A.adjugate()[_sage_const_2 , _sage_const_2 ])