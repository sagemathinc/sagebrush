# Generated from ../test_sweep_basics.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_275 = Integer(275); _sage_const_3 = Integer(3); _sage_const_45 = Integer(45); _sage_const_10 = Integer(10); _sage_const_742 = Integer(742); _sage_const_100 = Integer(100); _sage_const_20 = Integer(20); _sage_const_0 = Integer(0); _sage_const_31 = Integer(31); _sage_const_2 = Integer(2); _sage_const_16 = Integer(16); _sage_const_8 = Integer(8); _sage_const_1 = Integer(1); _sage_const_18 = Integer(18); _sage_const_23 = Integer(23); _sage_const_5 = Integer(5); _sage_const_12 = Integer(12); _sage_const_864 = Integer(864); _sage_const_7 = Integer(7); _sage_const_120 = Integer(120); _sage_const_48 = Integer(48); _sage_const_175 = Integer(175); _sage_const_60 = Integer(60); _sage_const_49 = Integer(49); _sage_const_27 = Integer(27); _sage_const_4 = Integer(4); _sage_const_987 = Integer(987); _sage_const_610 = Integer(610); _sage_const_14 = Integer(14); _sage_const_11 = Integer(11); _sage_const_0p001 = RealNumber('0.001'); _sage_const_1p1 = RealNumber('1.1'); _sage_const_40 = Integer(40); _sage_const_32 = Integer(32); _sage_const_64 = Integer(64); _sage_const_0p6 = RealNumber('0.6'); _sage_const_0p8 = RealNumber('0.8'); _sage_const_9 = Integer(9); _sage_const_6 = Integer(6); _sage_const_17 = Integer(17); _sage_const_63 = Integer(63); _sage_const_53 = Integer(53); _sage_const_257 = Integer(257); _sage_const_2p0 = RealNumber('2.0'); _sage_const_1en12 = RealNumber('1e-12'); _sage_const_1p00000000000001en12 = RealNumber('1.00000000000001e-12'); _sage_const_2en12 = RealNumber('2e-12'); _sage_const_3p0 = RealNumber('3.0'); _sage_const_1600 = Integer(1600); _sage_const_101 = Integer(101); _sage_const_269 = Integer(269); _sage_const_0p1 = RealNumber('0.1')# Sage 10.10 sweep rows and neighbours. Preserve repr, including line breaks.
def check(label, f):
    try:
        print(label, repr(f()))
    except Exception as err:
        print(label, type(err).__name__, str(err))

check("Z05", lambda: ZZ(-_sage_const_275 ).digits(_sage_const_3 ))
check("Z09", lambda: ZZ(-_sage_const_45 ).bits())
check("Z45", lambda: sum(d*_sage_const_10 **i for i,d in enumerate(ZZ(-_sage_const_742 ).digits())))
check("Z46", lambda: ZZ(-_sage_const_100 ).digits())
check("digits", lambda: [ZZ(n).digits(b) for n in [-_sage_const_20 ,_sage_const_0 ,_sage_const_31 ] for b in [_sage_const_2 ,_sage_const_10 ,_sage_const_16 ]])
check("bits", lambda: [ZZ(n).bits() for n in [-_sage_const_8 ,_sage_const_0 ,_sage_const_1 ,_sage_const_18 ]])
check("padding", lambda: ZZ(-_sage_const_23 ).digits(_sage_const_10 , padto=_sage_const_5 ))
check("symbols", lambda: (ZZ(-_sage_const_23 ).digits(_sage_const_10 , digits="0123456789"), ZZ(-_sage_const_5 ).digits(_sage_const_2 , digits="abc")))
check("list alphabet", lambda: ZZ(-_sage_const_12 ).digits(_sage_const_10 , digits=list(range(_sage_const_12 ))))
check("bad base", lambda: ZZ(-_sage_const_5 ).digits(_sage_const_1 ))
check("Z17", lambda: ZZ(-_sage_const_864 ).odd_part())
check("odd", lambda: [ZZ(n).odd_part() for n in [-_sage_const_3 ,_sage_const_0 ,_sage_const_1 ,_sage_const_12 ,_sage_const_7 *_sage_const_2 **_sage_const_120 ]])
check("Z37", lambda: (_sage_const_48 /_sage_const_175 ).prime_to_S_part([_sage_const_2 ,_sage_const_5 ]))
check("remove", lambda: [QQ(q).prime_to_S_part([_sage_const_2 ,_sage_const_7 ]) for q in [_sage_const_0 ,-_sage_const_60 /_sage_const_49 ,_sage_const_7 /_sage_const_16 ,_sage_const_1 /_sage_const_5 ]])
check("Z38", lambda: (_sage_const_10 /_sage_const_27 ).additive_order())
check("orders", lambda: [QQ(q).additive_order() for q in [_sage_const_0 ,_sage_const_1 ,-_sage_const_2 /_sage_const_3 ]])
check("Z42", lambda: (_sage_const_10 /_sage_const_3 ).mod_ui(_sage_const_7 ))
check("mod", lambda: [QQ(q).mod_ui(_sage_const_5 ) for q in [-_sage_const_12 ,_sage_const_3 /_sage_const_2 ,_sage_const_0 ,-_sage_const_2 /_sage_const_3 ]])
check("nonunit", lambda: (_sage_const_1 /_sage_const_10 ).mod_ui(_sage_const_4 ))
check("unsigned", lambda: (_sage_const_4 /_sage_const_5 ).mod_ui(-_sage_const_7 ))
check("N42", lambda: (_sage_const_987 /_sage_const_610 ).continued_fraction().value())
check("cf", lambda: [(QQ(q).continued_fraction(),QQ(q).continued_fraction().value()) for q in [-_sage_const_7 /_sage_const_3 ,_sage_const_0 ,_sage_const_5 ,_sage_const_1 /_sage_const_7 ]])

check("R05", lambda: RR(-_sage_const_14 /_sage_const_5 ).frac())
check("frac", lambda: [RR(q).frac() for q in [-_sage_const_3 ,_sage_const_0 ,_sage_const_3 /_sage_const_4 ,_sage_const_11 /_sage_const_4 ]])
check("R17", lambda: RR(pi).nearby_rational(max_denominator=_sage_const_100 ))
check("bounded", lambda: [RR(x).nearby_rational(max_denominator=_sage_const_10 ) for x in [-pi,_sage_const_1 /_sage_const_2 ,_sage_const_0 ,sqrt(_sage_const_2 )]])
check("ties", lambda: [RR(x).nearby_rational(max_denominator=_sage_const_1 ) for x in [-_sage_const_3 /_sage_const_2 ,-_sage_const_1 /_sage_const_2 ,_sage_const_1 /_sage_const_2 ,_sage_const_3 /_sage_const_2 ]])
check("error", lambda: RR(pi).nearby_rational(max_error=_sage_const_0p001 ))
check("endpoint", lambda: RR(_sage_const_1p1 ).nearby_rational(max_error=_sage_const_1 /_sage_const_10 ))
check("zero error", lambda: RR(_sage_const_1 /_sage_const_3 ).nearby_rational(max_error=_sage_const_0 ))
check("no bound", lambda: RR(pi).nearby_rational())
check("R25", lambda: RealField(_sage_const_40 )(_sage_const_11 /_sage_const_2 ).str(base=_sage_const_2 ))
check("binary", lambda: [RealField(_sage_const_10 )(x).str(base=_sage_const_2 ) for x in [-_sage_const_1 ,_sage_const_0 ,_sage_const_1 /_sage_const_2 ,_sage_const_1 /_sage_const_32 ,_sage_const_1 /_sage_const_64 ,_sage_const_32 ,_sage_const_64 ,_sage_const_1 /_sage_const_3 ]])
check("round", lambda: [RealField(_sage_const_8 ,rnd=r)(_sage_const_31 /_sage_const_16 ).str(_sage_const_2 ,digits=_sage_const_4 ) for r in ['RNDN','RNDZ','RNDU','RNDD']])
check("scientific", lambda: RR(-_sage_const_3 /_sage_const_2 ).str(_sage_const_2 ,_sage_const_5 ,no_sci=False))
check("short binary", lambda: [RealField(_sage_const_10 )(x).str(_sage_const_2 ,skip_zeroes=True) for x in [-_sage_const_3 /_sage_const_2 ,_sage_const_0 ,_sage_const_64 ,_sage_const_1 /_sage_const_64 ,_sage_const_32 ]])
check("R41", lambda: CC(_sage_const_0 ,-_sage_const_1 ).multiplicative_order())
check("complex", lambda: [CC(x).multiplicative_order() for x in [_sage_const_1 ,-_sage_const_1 ,I,_sage_const_0 ,_sage_const_2 +I]])
check("unknown", lambda: CC(_sage_const_0p6 ,_sage_const_0p8 ).multiplicative_order())

P = ZZ['s']; (s,) = P._first_ngens(1)
check("P23", lambda: (_sage_const_4 *s**_sage_const_3 +_sage_const_8 *s).primitive_part())
Q = QQ['y']; (y,) = Q._first_ngens(1)
check("rational polynomial", lambda: y.primitive_part())
F = GF(_sage_const_8 , names=('a',)); (a,) = F._first_ngens(1)
check("F23", lambda: (a+_sage_const_1 ).vector())
G = GF(_sage_const_9 , names=('b',)); (b,) = G._first_ngens(1)
check("other field", lambda: b.vector())

A = matrix(ZZ,[[_sage_const_2 ,_sage_const_4 ,-_sage_const_2 ],[_sage_const_1 ,_sage_const_2 ,-_sage_const_1 ],[_sage_const_3 ,_sage_const_0 ,_sage_const_3 ]])
check("M03", lambda: A.kernel().basis())
check("M04", lambda: A.right_kernel().basis())
check("empty basis", lambda: matrix(ZZ,[[_sage_const_1 ]]).kernel().basis())
check("two vectors", lambda: matrix(QQ,[[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]]).right_kernel().basis())
check("M15", lambda: matrix(ZZ,[[_sage_const_4 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]).adjugate())
check("singular", lambda: matrix(QQ,[[_sage_const_1 /_sage_const_2 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]]).adjugate())
check("adjugates", lambda: [matrix(ZZ,k,k).adjugate() for k in [_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]])
check("adjugate3", lambda: A.adjugate())
check("rectangular", lambda: matrix(ZZ,_sage_const_2 ,_sage_const_3 ).adjugate())
check("M23", lambda: matrix(QQ,[[_sage_const_1 /_sage_const_2 ,_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 /_sage_const_3 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_0 ,-_sage_const_1 ]]).denominator())
check("denominators", lambda: [M.denominator() for M in [matrix(QQ,_sage_const_0 ,_sage_const_3 ),matrix(ZZ,[[_sage_const_1 ,_sage_const_2 ]]),matrix(QQ,[[_sage_const_1 /_sage_const_4 ,_sage_const_1 /_sage_const_6 ]])]])
check("M31", lambda: matrix(GF(_sage_const_7 ),[[_sage_const_2 ,_sage_const_3 ,_sage_const_1 ],[_sage_const_4 ,_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]]).eigenvalues())
check("quadratics", lambda: [matrix(GF(p),[[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]).eigenvalues() for p in [_sage_const_3 ,_sage_const_7 ]])
# Use fresh matrices, since Sage caches eigenvalues.
rows = [[_sage_const_0 ,-_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_0 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_0 ,_sage_const_4 ]]
check("mixed", lambda: matrix(GF(_sage_const_7 ),rows).eigenvalues())
check("ground field", lambda: matrix(GF(_sage_const_7 ),rows).eigenvalues(extend=False))
check("repeated", lambda: matrix(GF(_sage_const_7 ),[[_sage_const_0 ,-_sage_const_1 ,_sage_const_0 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_0 ,_sage_const_0 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_0 ,_sage_const_0 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]).eigenvalues())
B = matrix(RDF,[[_sage_const_4 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_3 ]])
check("M41", lambda: B.charpoly())
check("M43", lambda: B.is_positive_definite())
check("M44", lambda: B.cholesky())
check("unit coefficient", lambda: matrix(RDF,[[_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_0 ]]).charpoly())
check("positive", lambda: matrix(RDF,[[_sage_const_9 ,-_sage_const_3 ],[-_sage_const_3 ,_sage_const_5 ]]).cholesky())
check("monic", lambda: [matrix(RDF,k,k).charpoly() for k in [_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]])
for C in [matrix(RDF,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_0 ,_sage_const_1 ]]),matrix(RDF,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_1 ]]),matrix(RDF,_sage_const_2 ,_sage_const_3 ),matrix(RDF,_sage_const_0 ,_sage_const_0 )]:
    check("definite", lambda: C.is_positive_definite())
    check("factor", lambda: C.cholesky())

check("bad curve algorithm", lambda: EllipticCurve(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_1 ]).cardinality(algorithm="bogus"))
E = EllipticCurve(GF(_sage_const_17 ),[_sage_const_2 ,_sage_const_2 ])
check("E42", lambda: E.cardinality(extension_degree=_sage_const_2 ))
check("extensions", lambda: [E.order(extension_degree=k) for k in [_sage_const_1 ,_sage_const_3 ,_sage_const_4 ,_sage_const_1 ]])
check("another curve", lambda: EllipticCurve(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_1 ]).cardinality(extension_degree=_sage_const_3 ))
R = PowerSeriesRing(QQ,default_prec=_sage_const_8 , names=('t',)); (t,) = R._first_ngens(1)
check("T08", lambda: (t+O(t**_sage_const_8 )).sin())
check("T09", lambda: (t+O(t**_sage_const_8 )).cos())
for f in [_sage_const_2 *t**_sage_const_2 +O(t**_sage_const_7 ),t+t**_sage_const_2 +O(t**_sage_const_6 ),O(t**_sage_const_4 ),_sage_const_1 +t]:
    check("sin", lambda: f.sin())
    check("cos", lambda: f.cos())
check("zero", lambda: R(_sage_const_0 ).sin())
check("precision", lambda: (t.sin(_sage_const_5 ), (t+O(t**_sage_const_4 )).cos(prec=_sage_const_3 ), (t**_sage_const_2 ).cos()))
U = PowerSeriesRing(ZZ,default_prec=_sage_const_6 , names=('u',)); (u,) = U._first_ngens(1)
check("promote", lambda: (u.sin(),u.cos()))
V = PowerSeriesRing(GF(_sage_const_5 ), names=('v',)); (v,) = V._first_ngens(1)
check("characteristic", lambda: (v**_sage_const_2 +O(v**_sage_const_7 )).sin())
check("nonunit factorial", lambda: (v+O(v**_sage_const_5 )).sin())
S = LaurentSeriesRing(QQ,default_prec=_sage_const_7 , names=('z',)); (z,) = S._first_ngens(1)
check("T33", lambda: (z**-_sage_const_3 +_sage_const_4 /z+z).residue())
check("residues", lambda: ((z**-_sage_const_2 +z).residue(),(-_sage_const_2 /z+O(z**_sage_const_2 )).residue()))
check("unknown coefficient", lambda: O(z**-_sage_const_1 ).residue())

# Alphabet lookup depends on zero, radix, and whether the alphabet is empty.
check("zero symbols", lambda: (ZZ(_sage_const_0 ).digits(_sage_const_2 ,[_sage_const_1 ]), ZZ(_sage_const_0 ).digits(_sage_const_2 ,"a",padto=_sage_const_3 )))
check("empty binary", lambda: (ZZ(-_sage_const_5 ).digits(_sage_const_2 ,[],padto=_sage_const_4 ), ZZ(_sage_const_5 ).digits(_sage_const_2 ,"")))
check("empty zero", lambda: ZZ(_sage_const_0 ).digits(_sage_const_2 ,[]))
check("empty ternary", lambda: ZZ(-_sage_const_5 ).digits(_sage_const_3 ,[]))
check("short binary", lambda: ZZ(-_sage_const_5 ).digits(_sage_const_2 ,[_sage_const_7 ]))
check("alphabet padding", lambda: [ZZ(-_sage_const_5 ).digits(b,"abcd",padto=_sage_const_4 ) for b in [_sage_const_2 ,_sage_const_3 ]])
check("bad factor", lambda: QQ(_sage_const_4 /_sage_const_3 ).prime_to_S_part([_sage_const_1 ]))
check("string factor", lambda: QQ(_sage_const_4 /_sage_const_3 ).prime_to_S_part(["2"]))
check("string modulus", lambda: QQ(_sage_const_3 /_sage_const_7 ).mod_ui("5"))
check("largest modulus", lambda: QQ(_sage_const_1 ).mod_ui(_sage_const_2 **_sage_const_31 -_sage_const_1 ))
check("modulus overflow", lambda: QQ(_sage_const_1 ).mod_ui(_sage_const_2 **_sage_const_31 ))
check("long overflow", lambda: QQ(_sage_const_1 ).mod_ui(_sage_const_2 **_sage_const_63 ))
check("two bounds", lambda: RR(_sage_const_1 ).nearby_rational(max_error=_sage_const_1 /_sage_const_10 ,max_denominator=_sage_const_10 ))
for rnd in ["RNDN","RNDZ","RNDU","RNDD"]:
    check(rnd, lambda: [RealField(_sage_const_53 ,rnd=rnd)(q).nearby_rational(max_error=_sage_const_1 /_sage_const_10 ) for q in [-_sage_const_11 /_sage_const_10 ,_sage_const_11 /_sage_const_10 ,-_sage_const_9 /_sage_const_10 ,_sage_const_9 /_sage_const_10 ]])
check("special binary", lambda: [RR(q).str(_sage_const_2 ,skip_zeroes=True) for q in ["NaN","+infinity","-infinity"]])
check("complex precision", lambda: ComplexField(_sage_const_100 )(_sage_const_0 ,-_sage_const_1 ).multiplicative_order())

check("binary pair", lambda: matrix(GF(_sage_const_2 ),[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_1 ]]).eigenvalues())
check("large field pair", lambda: matrix(GF(_sage_const_257 ),[[_sage_const_0 ,-_sage_const_3 ],[_sage_const_1 ,_sage_const_6 ]]).eigenvalues(algorithm="sage"))
check("large field shift", lambda: matrix(GF(_sage_const_257 ),[[_sage_const_0 ,-_sage_const_10 ],[_sage_const_1 ,_sage_const_8 ]]).eigenvalues())
check("binary cubic", lambda: matrix(GF(_sage_const_2 ),[[_sage_const_0 ,_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]).eigenvalues())
check("ternary cubic", lambda: matrix(GF(_sage_const_3 ),[[_sage_const_0 ,_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]).eigenvalues())
check("bad eigen algorithm", lambda: matrix(GF(_sage_const_2 ),[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_1 ]]).eigenvalues(algorithm="bogus"))
check("real degree", lambda: EllipticCurve(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_1 ]).cardinality(extension_degree=_sage_const_2p0 ))
check("integer degree", lambda: EllipticCurve(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_1 ]).cardinality(extension_degree=QQ(_sage_const_2 )))
for delta in [_sage_const_1en12 ,_sage_const_1p00000000000001en12 ,_sage_const_2en12 ]:
    check("near symmetric", lambda: matrix(RDF,[[_sage_const_1 ,_sage_const_0 ],[delta,_sage_const_1 ]]).is_positive_definite())
    check("near factor", lambda: matrix(RDF,[[_sage_const_1 ,_sage_const_0 ],[delta,_sage_const_1 ]]).cholesky().list())
check("immutable factor", lambda: matrix(RDF,[[_sage_const_4 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_5 ]]).cholesky().is_immutable())
check("small coefficient", lambda: [matrix(RDF,[[q,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]]).charpoly().list() for q in [_sage_const_1 /_sage_const_10 **_sage_const_16 ,_sage_const_2 /_sage_const_10 **_sage_const_16 ]])
check("symbolic denominators", lambda: [matrix(SR,[[q,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]]).denominator() for q in [_sage_const_1 ,_sage_const_1 /_sage_const_6 ]])
K = matrix(ZZ,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_4 ]]).kernel()
check("generators", lambda: (K.gens(),matrix(QQ,[[_sage_const_1 ]]).kernel().gens()))
check("immutable basis", lambda: (K.basis().is_immutable(),K.basis().is_mutable(),K.basis()[_sage_const_0 ].is_immutable()))
check("basis slice", lambda: (K.gens()[_sage_const_0 ][:],K.gens()[_sage_const_0 ][:].is_immutable()))
check("append basis", lambda: K.basis().append(K.basis()[_sage_const_0 ]))
def change_vector():
    K.gens()[_sage_const_0 ][_sage_const_0 ] = ZZ(_sage_const_5 )
check("change vector", change_vector)

D = ZZ["a"]
w = PowerSeriesRing(D,"w",default_prec=_sage_const_7 ).gen()
check("polynomial sine", lambda: (w.sin(),w.sin().parent().base_ring()))
check("polynomial cosine", lambda: (w.cos(),w.cos().parent().base_ring()))
check("polynomial coefficient", lambda: (w*D.gen()).sin(_sage_const_5 ))
check("fractional sin", lambda: t.sin(_sage_const_3 /_sage_const_2 ))
check("fractional cos", lambda: t.cos(prec=_sage_const_5 /_sage_const_2 ))
check("integral rational", lambda: t.cos(QQ(_sage_const_4 )))
check("Laurent sine", lambda: z.sin())
check("Laurent cosine", lambda: z.cos())
check("power residue", lambda: t.residue())
check("real precision", lambda: t.sin(_sage_const_3p0 ))
check("clamped precision", lambda: (t+O(t**_sage_const_2 )).cos(_sage_const_5 /_sage_const_2 ))
check("small trace", lambda: matrix(RDF,[[_sage_const_1 /_sage_const_10 **_sage_const_16 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_2 /_sage_const_3 ]]).charpoly().list())
check("symbolic parent", lambda: matrix(SR,[[var("q")/_sage_const_2 ,_sage_const_1 /_sage_const_3 ]]).denominator().parent())
H = matrix(GF(_sage_const_2 ),[[_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_4 ]]).kernel()
check("finite generators", lambda: (H.gens(),H.gens()[_sage_const_0 ].is_immutable(),H.basis().is_mutable()))
check("rational factor", lambda: QQ(_sage_const_4 /_sage_const_3 ).prime_to_S_part([QQ(_sage_const_2 )]))

# Sagebrush-only refusals. Use a small heap figure so a missed guard
# would still allocate only a few symbols. Sage's zero modulus emits a
# native diagnostic as well as the RuntimeError, so check it here too.
try:
    import _capacity
except ImportError:
    pass
else:
    def refusal(f, exc):
        try:
            f()
        except exc as err:
            return err
        raise AssertionError("expected refusal")
    assert str(refusal(lambda: QQ(_sage_const_3 /_sage_const_7 ).mod_ui(_sage_const_0 ), RuntimeError)) == "Aborted"
    L = GF(_sage_const_4 ,"c")
    N = matrix(L,[[_sage_const_0 ,L.gen()],[_sage_const_1 ,_sage_const_1 ]])
    assert N.eigenvalues(extend=False) == []
    refusal(lambda: N.eigenvalues(), NotImplementedError)
    heap = _capacity.heap_figure
    try:
        _capacity.heap_figure = lambda: int(_sage_const_1600 )
        assert len(ZZ(_sage_const_1 ).digits(_sage_const_2 ,padto=_sage_const_10 )) == int(_sage_const_10 )
        assert refusal(lambda: ZZ(_sage_const_1 ).digits(_sage_const_2 ,padto=_sage_const_11 ), MemoryError).allowance_for == "one list"
        assert RR(_sage_const_1 ).str(_sage_const_2 ,digits=_sage_const_100 )
        assert refusal(lambda: RR(_sage_const_1 ).str(_sage_const_2 ,digits=_sage_const_101 ), MemoryError).allowance_for == "one string"
    finally:
        _capacity.heap_figure = heap

def clear_kernel_basis():
    basis = matrix(QQ,[[_sage_const_1 ,_sage_const_0 ]]).right_kernel().basis()
    basis.clear()
    return len(basis), basis.is_immutable()
check("kernel clear", clear_kernel_basis)
def replace_basis_vector():
    basis = matrix(ZZ,[[_sage_const_1 ,_sage_const_0 ]]).right_kernel().basis()
    basis[_sage_const_0 ] = basis[_sage_const_0 ]
check("kernel replace", replace_basis_vector)

# Copying a vector, a basis and a pickle exercise separate constructors.
import copy, pickle
for base in [ZZ, QQ, GF(_sage_const_5 ), GF(_sage_const_9 ,"a")]:
    basis = matrix(base,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_4 ]]).kernel().basis()
    vec = basis[_sage_const_0 ]
    def vector_info(v):
        return v, v.is_immutable(), v.base_ring() == base
    check("shallow vector", lambda: vector_info(copy.copy(vec)))
    check("deep vector", lambda: vector_info(copy.deepcopy(vec)))
    if base in [ZZ, QQ]:
        check("pickled vector", lambda: vector_info(pickle.loads(pickle.dumps(vec))))
    check("deep basis", lambda: vector_info(copy.deepcopy(basis)[_sage_const_0 ]))

x, y = var("x y")
for entries in [[x/_sage_const_2 +_sage_const_1 ], [x/_sage_const_2 +_sage_const_1 /_sage_const_3 ], [_sage_const_1 /x], [_sage_const_1 /(_sage_const_2 *x),_sage_const_1 /(_sage_const_3 *x)], [_sage_const_1 /x+_sage_const_1 /y], [_sage_const_1 /x,_sage_const_1 /x**_sage_const_2 ],
                [_sage_const_1 /(x+_sage_const_1 ),_sage_const_1 /(x**_sage_const_2 -_sage_const_1 )], [_sage_const_1 /(x+_sage_const_1 ),_sage_const_1 /(x-_sage_const_1 )], [_sage_const_1 /(_sage_const_2 *x+_sage_const_2 ),_sage_const_1 /(_sage_const_3 *x+_sage_const_3 )]]:
    check("symbolic lcm", lambda: matrix(SR,[entries]).denominator())
check("coarse error", lambda: RealField(_sage_const_20 ,rnd="RNDD")(-_sage_const_11 /_sage_const_10 ).nearby_rational(max_error=RealField(_sage_const_6 )(_sage_const_1 /_sage_const_10 )))
check("double error", lambda: RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ).nearby_rational(max_error=RR("1e-20")))
D = GF(_sage_const_5 )["a"]
w = PowerSeriesRing(D,"t").gen()
check("finite polynomial sine", lambda: w.sin(_sage_const_4 ))
check("finite polynomial cosine", lambda: w.cos(_sage_const_4 ))
check("finite coefficient", lambda: (D.gen()*w).sin(_sage_const_4 ))
check("finite factorial", lambda: w.sin(_sage_const_5 ))
for p in [_sage_const_257 ,_sage_const_269 ]:
    check("large field cubic", lambda: matrix(GF(p),[[_sage_const_0 ,_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]).eigenvalues())
check("prime divisors", lambda: QQ(_sage_const_12 ).prime_to_S_part(ZZ(_sage_const_6 ).prime_divisors()))
check("prime range", lambda: QQ(_sage_const_12 ).prime_to_S_part(prime_range(_sage_const_5 )))
for entries in [[[float("nan")]], [[float("inf")]], [[_sage_const_1 ,float("inf")],[_sage_const_0 ,_sage_const_1 ]]]:
    M = matrix(RDF,entries)
    check("nonfinite definite", lambda: M.is_positive_definite())
    check("nonfinite factor", lambda: M.cholesky())
for padding in [QQ(_sage_const_4 ),RR(_sage_const_4 )]:
    check("padding type", lambda: ZZ(_sage_const_1 ).digits(_sage_const_3 ,padto=padding))
check("unused padding", lambda: ZZ(_sage_const_12 ).digits(_sage_const_3 ,padto=QQ(_sage_const_2 )))
check("zero padding", lambda: ZZ(_sage_const_0 ).digits(_sage_const_3 ,padto=RR(_sage_const_0 )))

# Within one entry, reduce with roots and exponentials as independent terms.
for entry in [sqrt(x)/_sage_const_2 +_sage_const_1 , _sage_const_1 /sqrt(x)+_sage_const_1 , exp(x)/_sage_const_2 +_sage_const_1 /_sage_const_3 , _sage_const_1 /sqrt(x)+_sage_const_1 /x,
              _sage_const_1 /(sqrt(x)/_sage_const_2 +_sage_const_1 ), _sage_const_1 /(_sage_const_2 *sqrt(x))+_sage_const_1 /_sage_const_3 , x**(_sage_const_1 /_sage_const_3 )/_sage_const_2 +_sage_const_1 /_sage_const_6 , sqrt(_sage_const_1 /x)+_sage_const_1 ]:
    check("symbolic entry", lambda: matrix(SR,[[entry]]).denominator())
# Across entries the symbolic LCM distinguishes a sum from a product.
for entries in [[_sage_const_1 /_sage_const_2 ,_sage_const_1 /(_sage_const_2 *x+_sage_const_2 )], [_sage_const_1 /(_sage_const_2 *x+_sage_const_2 ),_sage_const_1 /_sage_const_2 ], [_sage_const_1 /_sage_const_2 ,_sage_const_1 /(_sage_const_2 *x)],
                [_sage_const_1 /(_sage_const_3 *x+_sage_const_3 ),_sage_const_1 /(_sage_const_2 *x+_sage_const_2 )], [_sage_const_1 /(_sage_const_2 *x+_sage_const_2 ),_sage_const_1 /(_sage_const_2 *x+_sage_const_4 )],
                [_sage_const_1 /sqrt(x),_sage_const_1 /x], [_sage_const_1 /x,_sage_const_1 /sqrt(x)], [_sage_const_1 /sqrt(x),_sage_const_1 /x**_sage_const_2 ],
                [_sage_const_1 /(_sage_const_2 *sqrt(x)),_sage_const_1 /(_sage_const_3 *x)], [_sage_const_1 /(_sage_const_2 *sqrt(x)+_sage_const_2 ),_sage_const_1 /(_sage_const_3 *sqrt(x)+_sage_const_3 )]]:
    check("symbolic pair", lambda: matrix(SR,[entries]).denominator())
for rnd in ["RNDD","RNDU","RNDZ"]:
    center = RealField(_sage_const_100 ,rnd=rnd)
    for bound in [RDF(_sage_const_0p1 ),float(_sage_const_0p1 ),RR(_sage_const_0p1 )]:
        check("directed " + rnd, lambda: [center(q).nearby_rational(max_error=bound) for q in [_sage_const_9 /_sage_const_10 ,-_sage_const_9 /_sage_const_10 ,_sage_const_11 /_sage_const_10 ,-_sage_const_11 /_sage_const_10 ]])
check("mixed sum", lambda: matrix(SR,[[_sage_const_1 /(_sage_const_2 *sqrt(x))+_sage_const_1 /(_sage_const_2 *x+_sage_const_2 )]]).denominator())
check("function pair", lambda: matrix(SR,[[_sage_const_1 /(_sage_const_2 *sin(x)+_sage_const_2 ),_sage_const_1 /(_sage_const_2 *cos(x)+_sage_const_2 )]]).denominator())
check("repeated factor", lambda: matrix(SR,[[_sage_const_1 /(x**_sage_const_2 +_sage_const_2 *x+_sage_const_1 ),_sage_const_1 /(x+_sage_const_1 )]]).denominator())
check("three entries", lambda: matrix(SR,[[_sage_const_1 /_sage_const_2 ,_sage_const_1 /(_sage_const_2 *x+_sage_const_2 ),_sage_const_1 /_sage_const_2 ]]).denominator())
if "_capacity" in globals():
    refusal(lambda: matrix(SR,[[x**(-y)]]).denominator(), NotImplementedError)

# Integer content is common to a symbolic LCM only with a shared symbolic factor.
x, y = var('x y')
print(matrix(SR, [[_sage_const_1 /(_sage_const_2 *x), _sage_const_1 /(_sage_const_2 *x*y + _sage_const_2 *x)]]).denominator())
print(matrix(SR, [[_sage_const_1 /(_sage_const_6 *x), _sage_const_1 /(_sage_const_4 *x**_sage_const_2 )]]).denominator(), matrix(SR, [[_sage_const_1 /(x + _sage_const_1 ), _sage_const_1 /(_sage_const_2 *x + _sage_const_2 )]]).denominator())
print(matrix(SR, [[_sage_const_1 /_sage_const_2 , _sage_const_1 /(_sage_const_2 *x + _sage_const_2 )]]).denominator())

# The first column combines two terms inside one entry. The next two
# fold their denominators across a row, then extend the row by 1/(3*x).
def denominator_row(u, v):
    return (matrix(SR, [[u + v]]).denominator(),
            matrix(SR, [[u, v]]).denominator(),
            matrix(SR, [[u, v, _sage_const_1 /(_sage_const_3 *x)]]).denominator())

for a, b in [(_sage_const_2 , _sage_const_2 ), (_sage_const_2 , _sage_const_4 ), (_sage_const_6 , _sage_const_3 ), (_sage_const_1 , _sage_const_6 )]:
    for p, q in [(x, x**_sage_const_2 +x), (x**_sage_const_2 , x**_sage_const_2 +x), (x**_sage_const_2 , x**_sage_const_3 +x**_sage_const_2 ),
                 (x, x*y+x), (x**_sage_const_2 , x*y+x), (x**_sage_const_2 , x**_sage_const_2 *y+x**_sage_const_2 ),
                 (x, x**_sage_const_2 *y+x**_sage_const_2 ), (x*y, x**_sage_const_2 *y+x*y), (x*y, x*y+x),
                 (x, x**_sage_const_2 +x*y), (x*y, x**_sage_const_2 +x), (x, x+_sage_const_1 ), (x, x+y),
                 (x, x**_sage_const_2 ), (x, y), (x, x*(x+_sage_const_1 )), (x*y, x*(y+_sage_const_1 )),
                 (x+_sage_const_1 , x+_sage_const_2 ), (x+_sage_const_1 , y+_sage_const_1 ), (x+_sage_const_1 , x+y), (x+_sage_const_1 , x+_sage_const_1 ),
                 (x*y+x, x*y+x), (x**_sage_const_2 +x, x**_sage_const_3 +x**_sage_const_2 )]:
        u, v = _sage_const_1 /(a*p), _sage_const_1 /(b*q)
        check("forward", lambda: denominator_row(u, v))
        check("reverse", lambda: denominator_row(v, u))
    check("cofactor", lambda: matrix(SR, [[_sage_const_1 /(a*(x**_sage_const_2 +x)) + _sage_const_1 /(b*(x**_sage_const_2 +_sage_const_2 *x))]]).denominator())

check("partial power", lambda: matrix(SR, [[_sage_const_1 /(_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x**_sage_const_3 +_sage_const_4 *x**_sage_const_2 )]]).denominator())
check("linear coefficient", lambda: matrix(SR, [[_sage_const_1 /(_sage_const_2 *x), _sage_const_1 /(_sage_const_4 *x*y+_sage_const_6 *x)]]).denominator())
check("linear coefficient", lambda: matrix(SR, [[_sage_const_1 /(_sage_const_4 *x*y+_sage_const_6 *x), _sage_const_1 /(_sage_const_2 *x)]]).denominator())
check("independent factor", lambda: denominator_row(_sage_const_1 /(_sage_const_2 *x*y), _sage_const_1 /(_sage_const_4 *x*y**_sage_const_2 +_sage_const_4 *x*y)))
check("mixed cofactor", lambda: matrix(SR, [[_sage_const_1 /(_sage_const_2 *x**_sage_const_2 +_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x*y+_sage_const_4 *x)]]).denominator())
check("mixed cofactor", lambda: matrix(SR, [[_sage_const_1 /(_sage_const_2 *x*y+_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x*y+_sage_const_8 *x)]]).denominator())