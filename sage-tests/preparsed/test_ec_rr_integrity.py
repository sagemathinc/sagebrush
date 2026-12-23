# Generated from ../test_ec_rr_integrity.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_7 = Integer(7); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_1p1 = RealNumber('1.1'); _sage_const_2p3 = RealNumber('2.3'); _sage_const_1p7 = RealNumber('1.7'); _sage_const_5p3 = RealNumber('5.3'); _sage_const_7p9 = RealNumber('7.9'); _sage_const_11 = Integer(11); _sage_const_13 = Integer(13); _sage_const_64 = Integer(64); _sage_const_100 = Integer(100); _sage_const_255 = Integer(255); _sage_const_1000 = Integer(1000); _sage_const_2p0 = RealNumber('2.0'); _sage_const_199 = Integer(199); _sage_const_422 = Integer(422); _sage_const_16 = Integer(16); _sage_const_10 = Integer(10); _sage_const_53 = Integer(53); _sage_const_200 = Integer(200); _sage_const_120 = Integer(120); _sage_const_30 = Integer(30); _sage_const_341 = Integer(341); _sage_const_1077 = Integer(1077); _sage_const_600 = Integer(600); _sage_const_2p5 = RealNumber('2.5'); _sage_const_607 = Integer(607); _sage_const_12345 = Integer(12345); _sage_const_6364136223846793005 = Integer(6364136223846793005); _sage_const_1442695040888963407 = Integer(1442695040888963407); _sage_const_12 = Integer(12); _sage_const_311 = Integer(311); _sage_const_1p0 = RealNumber('1.0'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_1024 = Integer(1024); _sage_const_4065 = Integer(4065); _sage_const_60 = Integer(60); _sage_const_225 = Integer(225); _sage_const_47 = Integer(47); _sage_const_48 = Integer(48); _sage_const_53p0 = RealNumber('53.0'); _sage_const_53p7 = RealNumber('53.7'); _sage_const_201 = Integer(201); _sage_const_84 = Integer(84); _sage_const_2024 = Integer(2024); _sage_const_128 = Integer(128)# Elliptic curves over RR against Sage: scalar multiplication's addition
# chain, the period of the model itself (scaled models, cancelling AGM
# inputs, precision), lift_x past the doubles, the invariants' rounding,
# singular reductions, coefficient inference, the plot's range at a root,
# and the identity, coordinates, multipliers and parents of the points.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# n*P: P + 2P + 4P + ..., with 3P = 2P + P
E = EllipticCurve([_sage_const_0 , _sage_const_1 , _sage_const_0 , -_sage_const_1 , _sage_const_0 ]).base_extend(RR)
P = E.lift_x(RR("1.000000000000001"))
print(_sage_const_7 *P, [n*P for n in [_sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_8 , _sage_const_9 ]])
E2 = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).base_extend(RR)
E3 = EllipticCurve([_sage_const_1 , -_sage_const_1 , _sage_const_1 , -_sage_const_3 , _sage_const_2 ]).base_extend(RR)
for Q in [E2.lift_x(RR(_sage_const_1p1 )), E.lift_x(RR(_sage_const_2p3 )), E3.lift_x(RR(_sage_const_1p7 )), E3.lift_x(RR(_sage_const_5p3 )), E2.lift_x(RR(_sage_const_7p9 ))]:
    print([tuple(c.exact_rational() for c in (n*Q)) for n in [_sage_const_3 , _sage_const_5 , _sage_const_7 , _sage_const_11 , _sage_const_13 , _sage_const_64 , _sage_const_100 , _sage_const_255 , _sage_const_1000 ]])
    print((-_sage_const_7 )*Q == (-Q)*_sage_const_7 , [tuple(c.exact_rational() for c in (n*Q)) for n in [-_sage_const_3 , -_sage_const_7 , -_sage_const_100 ]], _sage_const_0 *Q, Q*_sage_const_7  == _sage_const_7 *Q, QQ(_sage_const_4 )*Q == _sage_const_4 *Q, Mod(_sage_const_3 , _sage_const_7 )*Q == _sage_const_3 *Q, GF(_sage_const_7 )(_sage_const_3 )*Q == _sage_const_3 *Q, True*Q == Q)
for m in [_sage_const_1 /_sage_const_2 , RR(_sage_const_2 ), _sage_const_2p0 , CC(_sage_const_2 )]:
    show(lambda: m*P)
    show(lambda: P*m)
show(lambda: float(_sage_const_2 )*P)
for f in [lambda: P*float(_sage_const_2 ), lambda: RDF(_sage_const_2 )*P, lambda: P*RDF(_sage_const_2 ), lambda: P*'a', lambda: P*[_sage_const_1 ]]:
    show(f)

# the period of the model: a scaled model has a scaled period
A = _sage_const_2 **_sage_const_199  + _sage_const_422 
for a in [[-_sage_const_16 , _sage_const_0 ], [-_sage_const_1 , _sage_const_0 ], [_sage_const_0 , -_sage_const_2 *A, _sage_const_0 , A*A + _sage_const_1 , _sage_const_0 ], [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 , -_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_0 , _sage_const_0 , -_sage_const_4 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_16 , _sage_const_64 ], [_sage_const_1 , _sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_2 **_sage_const_64 ]]:
    print(EllipticCurve(a).period_lattice().omega())
L = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).period_lattice()
for p in [_sage_const_100 , _sage_const_10 , _sage_const_2 , _sage_const_53 , _sage_const_200 ]:
    w = L.omega(p)
    print(w, w.parent())
show(lambda: L.omega(_sage_const_0 ))
print(L.omega(prec=_sage_const_100 ), EllipticCurve('11a1').period_lattice().omega(), EllipticCurve('37a1').period_lattice().omega(_sage_const_120 ))
print(E2.period_lattice().omega(), E2.period_lattice(), EllipticCurve(RR, [RR(_sage_const_1 /_sage_const_3 ), _sage_const_1 ]).period_lattice().omega(), EllipticCurve(RR, [RR(_sage_const_2 )**-_sage_const_30 , _sage_const_1 ]).period_lattice().omega())

# lift_x in RR, past the doubles
R = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).base_extend(RR)
print(R.lift_x(RR(_sage_const_2 )**_sage_const_341 ), R.lift_x(-RR(_sage_const_2 )**(-_sage_const_1077 ), all=True), R.lift_x(RR(_sage_const_2 )**_sage_const_600 , all=True))
print(R.lift_x(RR("NaN"), all=True), R.lift_x(RR("NaN")), R.lift_x(RR("inf"), all=True), R.lift_x(RR("-inf"), all=True))
print(R.lift_x(_sage_const_1 /_sage_const_2 , all=True), R.lift_x(_sage_const_2p5 ), R.lift_x(-_sage_const_1 , all=True))
show(lambda: R.lift_x(GF(_sage_const_5 )(_sage_const_1 ), all=True))
show(lambda: R.lift_x(Mod(_sage_const_1 , _sage_const_5 )))
show(lambda: R.lift_x('2'))

# the invariants, rounded as Sage rounds them; singular reductions
T = lambda u: [_sage_const_0 , -_sage_const_3 *u, _sage_const_0 , _sage_const_3 *u**_sage_const_2 , _sage_const_1  - u**_sage_const_3 ]
for u in [_sage_const_607 , _sage_const_5 , _sage_const_1000 , _sage_const_12345 ]:
    try:
        F = EllipticCurve(T(u)).base_extend(RR)
        print(F.discriminant(), F.j_invariant(), F.b_invariants(), F.c_invariants())
    except ArithmeticError as e:
        print("singular", e)
# (a fixed generator: the same coefficients in both systems)
seed = [_sage_const_12345 ]
def rnd(k):
    seed[_sage_const_0 ] = (seed[_sage_const_0 ] * _sage_const_6364136223846793005  + _sage_const_1442695040888963407 ) % _sage_const_2 **_sage_const_64 
    return seed[_sage_const_0 ] % (_sage_const_2  * _sage_const_10 **k + _sage_const_1 ) - _sage_const_10 **k
for k in [_sage_const_3 , _sage_const_6 , _sage_const_9 , _sage_const_12 ]:
    for _ in range(_sage_const_10 ):
        a = [rnd(k) for _ in range(_sage_const_5 )]
        try:
            F = EllipticCurve(RR, a)
        except ArithmeticError as e:
            print("singular", e)
            continue
        print(F.discriminant().exact_rational(), F.j_invariant().exact_rational(), [b.exact_rational() for b in F.b_invariants()], [c.exact_rational() for c in F.c_invariants()])
show(lambda: EllipticCurve(T(_sage_const_311 )).base_extend(RR))
show(lambda: EllipticCurve(RR, [_sage_const_0 , _sage_const_0 ]))
show(lambda: EllipticCurve([RR(_sage_const_0 ), _sage_const_0 ]))

# coefficients in RR give a curve over RR
print(EllipticCurve([RR(-_sage_const_1 ), _sage_const_0 ]), EllipticCurve(RR, [-_sage_const_1 , _sage_const_0 ]), EllipticCurve([-_sage_const_1p0 , _sage_const_0 ]))
print(EllipticCurve([RR(_sage_const_1 /_sage_const_2 ), _sage_const_0 , _sage_const_1 , RR(_sage_const_3 ), _sage_const_1 /_sage_const_3 ]), EllipticCurve(RR, [_sage_const_1 /_sage_const_3 , _sage_const_0 ]))
print(EllipticCurve([RR(-_sage_const_1 ), _sage_const_0 ]) == EllipticCurve(RR, [-_sage_const_1 , _sage_const_0 ]), EllipticCurve([RR(-_sage_const_1 ), _sage_const_0 ]).lift_x(_sage_const_2 ))
show(lambda: EllipticCurve([float(-_sage_const_1 ), _sage_const_0 ]))

# the plot's range ends at a root: no sliver of the other component
G = EllipticCurve([_sage_const_0 , -_sage_const_3 , _sage_const_0 , _sage_const_2 , _sage_const_0 ]).plot(_sage_const_0 , _sage_const_2 , randomize=False, plot_points=_sage_const_3 , adaptive_recursion=_sage_const_0 )
print(len(G), [len(p.xdata) for p in G])
G = EllipticCurve([_sage_const_0 , -_sage_const_3 , _sage_const_0 , _sage_const_2 , _sage_const_0 ]).base_extend(RR).plot(_sage_const_0 , _sage_const_2 , randomize=False, plot_points=_sage_const_3 , adaptive_recursion=_sage_const_0 )
print(len(G), [len(p.xdata) for p in G])
print([len(p.xdata) for p in EllipticCurve([-_sage_const_1 , _sage_const_0 ]).plot(-_sage_const_1 , _sage_const_1 , randomize=False, plot_points=_sage_const_5 , adaptive_recursion=_sage_const_0 )])
show(lambda: EllipticCurve([-_sage_const_1 , _sage_const_0 ]).plot(-_sage_const_2 , -_sage_const_1 , randomize=False, plot_points=_sage_const_6 , adaptive_recursion=_sage_const_0 ))
print(EllipticCurve([-_sage_const_1 , _sage_const_0 ]).plot(-_sage_const_1 , -_sage_const_0p5 , randomize=False, plot_points=_sage_const_6 , adaptive_recursion=_sage_const_0 ))

# the identity, coordinates and parents
P = R(_sage_const_1 , _sage_const_0 )
print(_sage_const_0  + P, P + _sage_const_0 , ZZ(_sage_const_0 ) + P, sum([P, P]), P - _sage_const_0 , P == _sage_const_0 , R(_sage_const_0 ) == _sage_const_0 )
show(lambda: _sage_const_1  + P)
show(lambda: P + _sage_const_1 )
for c in [[_sage_const_0 , _sage_const_0 , _sage_const_0 ], [_sage_const_0 , RR("NaN"), _sage_const_0 ], [_sage_const_0 , _sage_const_2 , _sage_const_0 ], [RR("NaN"), _sage_const_0 , _sage_const_1 ], [_sage_const_1 , _sage_const_0 , _sage_const_2 ], [_sage_const_2 , _sage_const_0 , _sage_const_2 ], [_sage_const_1 , _sage_const_0 , _sage_const_0 ], [_sage_const_1 , _sage_const_2 , _sage_const_0 ]]:
    show(lambda: R(c))
Q = EllipticCurve([-_sage_const_1 , _sage_const_0 ])
print(Q.base_ring(), R.base_extend(RR) is R, R.change_ring(RR) is R, R.change_ring(QQ), R.base_ring())
print(EllipticCurve([_sage_const_0 , _sage_const_2 **_sage_const_1024 ]).base_extend(RR))

# an explicit QQ keeps the curve over QQ; precision near the engine's
# interface; roots 2^-111 apart; a plot root just past a binary64 midpoint;
# a multiplier in GF(4)
print(EllipticCurve(QQ, [RR(-_sage_const_1 ), _sage_const_0 ]), EllipticCurve(QQ, [RR(-_sage_const_1 ), _sage_const_0 ]).base_ring())
w = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).period_lattice().omega(_sage_const_4065 )
print(str(w)[:_sage_const_60 ], w.parent())
print(EllipticCurve([_sage_const_0 , -_sage_const_2 **_sage_const_225 , _sage_const_0 , _sage_const_0 , _sage_const_1 ]).period_lattice().omega())
M = _sage_const_2 **_sage_const_100  + _sage_const_2 **_sage_const_47 
print(len(EllipticCurve([_sage_const_0 , -(M**_sage_const_3  + _sage_const_1 )]).plot(_sage_const_2 **_sage_const_100 , _sage_const_2 **_sage_const_100  + _sage_const_2 **_sage_const_48 , randomize=False, plot_points=_sage_const_3 , adaptive_recursion=_sage_const_0 )))
P = EllipticCurve(RR, [-_sage_const_1 , _sage_const_0 ]).lift_x(RR('1.1'))
show(lambda: GF(_sage_const_4 , 'a')(_sage_const_1 ) * P)
show(lambda: P * GF(_sage_const_4 , 'a').gen())

# an explicit QQ with Python floats; precision as int(); the curve check's
# cube rounded once; a plot range ending at a root of 2^-201
print(EllipticCurve(QQ, [float(-_sage_const_1 ), _sage_const_0 ]), EllipticCurve(QQ, [float(_sage_const_2 ), float(_sage_const_0 )]).base_ring())
L = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).period_lattice()
print([(w, w.parent().precision()) for w in [L.omega(QQ(_sage_const_53 )/_sage_const_2 ), L.omega(_sage_const_53p0 ), L.omega(RR(_sage_const_53p7 )), L.omega(int(_sage_const_60 ))]])
show(lambda: L.omega('53'))
show(lambda: L.omega(QQ(-_sage_const_1 )))
x = RR('1.2')
print(EllipticCurve(RR, [_sage_const_0 , -x**_sage_const_3 ])([_sage_const_2 *x, _sage_const_0 , _sage_const_2 ]), EllipticCurve(RR, [_sage_const_0 , -x**_sage_const_3 ])([x, _sage_const_0 ]))
show(lambda: EllipticCurve(RR, [_sage_const_0 , -x*x*x])([x, _sage_const_0 , _sage_const_1 ]))
for v in ['1.3', '0.7', '2.9', '1.1', '3.3', '5.7']:
    y = RR(v)
    r = []
    for C in [EllipticCurve(RR, [_sage_const_0 , -y**_sage_const_3 ]), EllipticCurve(RR, [_sage_const_0 , -y*y*y])]:
        try:
            C([y, _sage_const_0 ])
            r.append('ok')
        except TypeError:
            r.append('no')
    print(v, r)
# (the number of primitives: the samples' vertices are the plotting core's)
t = RR(_sage_const_2 )**-_sage_const_201 
print(len(EllipticCurve(RR, [-t*t, _sage_const_0 ]).plot(-t, t, randomize=False, plot_points=_sage_const_5 , adaptive_recursion=_sage_const_0 )))

# the curve check on long models: Sage's sum, in its order; a complex
# coefficient with an explicit QQ or ZZ is Sage's TypeError
print(EllipticCurve([_sage_const_0 , -_sage_const_60 , _sage_const_0 , _sage_const_84 , _sage_const_0 ]).base_extend(RR)([RR('58.5657137141714'), _sage_const_0 ]))
seed = [_sage_const_2024 ]
flags = []
for _ in range(_sage_const_600 ):
    a = [RR(rnd(_sage_const_2 )) for _ in range(_sage_const_5 )]
    try:
        F = EllipticCurve(RR, a)
    except ArithmeticError:
        continue
    x = RR(rnd(_sage_const_4 )) / _sage_const_128 
    a1, a2, a3, a4, a6 = a
    b = a1*x + a3
    D = b*b + _sage_const_4 *(x**_sage_const_3  + a2*x**_sage_const_2  + a4*x + a6)
    if D < _sage_const_0 :
        continue
    try:
        F([x, (-b + D.sqrt())/_sage_const_2 ])
        flags.append('1')
    except TypeError:
        flags.append('0')
print(len(flags), flags.count('1'), ''.join(flags))
for t in [CDF(-_sage_const_1 ), CC(-_sage_const_1 ), CC(-_sage_const_1 , _sage_const_1 ), complex(-_sage_const_1 ), RDF(-_sage_const_1 ), RealField(_sage_const_100 )(-_sage_const_1 )]:
    show(lambda: EllipticCurve(QQ, [t, _sage_const_0 ]))
for t in [CDF(-_sage_const_1 ), CC(-_sage_const_1 ), CC(-_sage_const_1 , _sage_const_1 ), complex(-_sage_const_1 )]:
    show(lambda: EllipticCurve(ZZ, [t, _sage_const_0 ]))
# the coefficients in turn: an infinity before a complex one
for R in [QQ, ZZ]:
    for a in [[RDF('+infinity'), CDF(_sage_const_1 )], [CDF(_sage_const_1 ), RDF('+infinity')]]:
        try:
            EllipticCurve(R, a)
        except Exception as e:
            print(type(e).__name__)
for R in [QQ, ZZ]:
    for t in [RDF('+infinity'), RDF('nan'), float('inf'), float('nan')]:
        show(lambda: EllipticCurve(R, [t, _sage_const_1 ]))
# over ZZ, a non-integral value at its place, before a later infinity
for a in [[QQ('1/2'), RDF('+infinity')], [float('0.5'), RDF('+infinity')], [RR(_sage_const_0p5 ), RDF('+infinity')], [RDF(_sage_const_0p5 ), _sage_const_1 ], [QQ(_sage_const_1 )/_sage_const_2 , CDF(_sage_const_1 )]]:
    show(lambda: EllipticCurve(ZZ, a))
from fractions import Fraction as PyFraction
for a in [[RealField(_sage_const_100 )('+infinity'), _sage_const_1 ], [RealField(_sage_const_100 )('NaN'), _sage_const_1 ], [PyFraction(int(_sage_const_2 ), int(_sage_const_3 )), CDF(_sage_const_1 )]]:
    show(lambda: EllipticCurve(ZZ, a))