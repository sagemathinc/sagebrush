# Generated from ../test_coding_validation.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_16 = Integer(16); _sage_const_1024 = Integer(1024); _sage_const_10 = Integer(10); _sage_const_5 = Integer(5); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4)# Coding-theory contracts pinned with Sage 10.10.
import sys
sys.tracebacklimit = _sage_const_0
if "sagebrush.sage" in sys.modules:
    # The CPython package's Sage import shim is opt-in.
    from _sage_shim import install
    install()

F = GF(_sage_const_7 )
C = codes.GeneralizedReedSolomonCode(vector(F, [_sage_const_1 , _sage_const_2 , _sage_const_3 ]), _sage_const_1 )
L = LinearCode(matrix(F, [[_sage_const_1 , _sage_const_1 ]]))
V = C.ambient_space()
E = C.decoder("ErrorErasure")
K = GF(_sage_const_16 , 'a')
S, inclusion = K.subfields(_sage_const_2 )[_sage_const_0 ]
a = K.gen()
R = codes.LinearRankMetricCode(matrix(K, [[_sage_const_1 , a]]), sub_field=S)
t = polygen(GF(_sage_const_2 ))
T = GF(_sage_const_1024 , 'b', modulus=t**_sage_const_10  + t**_sage_const_3  + _sage_const_1 )

def steiner_blocks():
    from sage.combinat.designs.bibd import steiner_triple_system
    return steiner_triple_system(_sage_const_7 ).blocks()

def matrix_matroid():
    from sage.matroids.constructor import Matroid
    M = Matroid(groundset=["x", "y", "z"], matrix=matrix(F, [[_sage_const_1 , _sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 ]]))
    return M.rank(), M.rank(["x", "y"]), M.rank(["x", "z"]), sorted(M.groundset())

def nontrivial_bch():
    B = codes.BCHCode(GF(_sage_const_5 ), _sage_const_8 , _sage_const_3 )
    return B.dimension(), B.generator_polynomial(), B.defining_set()

def subfield_data():
    return [(S.order(), S.modulus(), f(S.gen())) for S, f in T.subfields(_sage_const_2 )]

def set_entry(encoder=False):
    M = L.encoder().generator_matrix() if encoder else L.generator_matrix()
    M[_sage_const_0 , _sage_const_0 ] = _sage_const_0
    return M

def rank_coordinates():
    A = R.matrix_form_of_vector(vector(K, [inclusion(S.gen()), a]))
    return A, R.vector_form_of_matrix(A)

def minimum_distance():
    L.minimum_distance()
    return L.minimum_distance(algorithm="bogus")

def bounded_transmit():
    W = VectorSpace(F, _sage_const_2 )
    r, e = channels.ErrorErasureChannel(W, (_sage_const_1 , _sage_const_1 ), [_sage_const_1 , _sage_const_1 ]).transmit(W.zero())
    return r.hamming_weight(), e.hamming_weight()

rows = [
    ("12 catalog Steiner count", lambda: designs.steiner_triple_system(_sage_const_7 ).num_blocks()),
    ("12 imported Steiner blocks", steiner_blocks),
    ("12 Bose Steiner count", lambda: designs.steiner_triple_system(_sage_const_9 ).num_blocks()),
    ("12 nonexistent Steiner order", lambda: designs.steiner_triple_system(_sage_const_6 )),
    ("13 uniform rank", lambda: matroids.Uniform(_sage_const_2 , _sage_const_4 ).rank()),
    ("13 matrix matroid ranks", matrix_matroid),
    ("13 positional matroid", lambda: Matroid(matrix(F, [[_sage_const_1 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]])).rank()),
    ("14 BCH dimension", lambda: codes.BCHCode(GF(_sage_const_5 ), _sage_const_4 , _sage_const_2 ).dimension()),
    ("14 BCH splitting field", nontrivial_bch),
    ("14 cyclic generator", lambda: codes.CyclicCode(generator_pol=polygen(GF(_sage_const_5 )) + _sage_const_2 , length=_sage_const_4 ).generator_matrix()),
    ("14 punctured generator", lambda: codes.PuncturedCode(C, [_sage_const_1 , _sage_const_1 ]).generator_matrix()),
    ("14 extended generator", lambda: codes.ExtendedCode(C).generator_matrix()),
    ("15 proper subfield rank", lambda: R.rank_weight_of_vector(vector(K, [_sage_const_1 , a]))),
    ("15 proper subfield coordinates", rank_coordinates),
    ("16 explicit modulus subfield", subfield_data),
    ("17 invalid divisor", lambda: codes.LinearRankMetricCode(matrix(GF(_sage_const_8 ), [[_sage_const_1 ]]), sub_field=GF(_sage_const_4 )).extension_degree()),
    ("17 invalid characteristic", lambda: codes.LinearRankMetricCode(matrix(GF(_sage_const_8 ), [[_sage_const_1 ]]), sub_field=GF(_sage_const_3 )).extension_degree()),
    ("18 Gao short", lambda: C.decode_to_code(vector(F, []))),
    ("18 Gao long", lambda: C.decode_to_code(vector(F, [_sage_const_1 , _sage_const_1 , _sage_const_1 , _sage_const_1 ]))),
    ("18 Gao integer vector", lambda: C.decode_to_code(vector(ZZ, [_sage_const_1 , _sage_const_1 , _sage_const_1 ]))),
    ("19 key-equation failure", lambda: C.decoder("KeyEquationSyndrome").decode_to_code(vector(F, [_sage_const_1 , _sage_const_2 , _sage_const_3 ]))),
    ("19 key-equation correction", lambda: C.decoder("KeyEquationSyndrome").decode_to_code(vector(F, [_sage_const_1 , _sage_const_2 , _sage_const_1 ]))),
    ("20 erasure mask field", lambda: E.decode_to_code((V([_sage_const_1 , _sage_const_1 , _sage_const_1 ]), vector(F, [_sage_const_2 , _sage_const_0 , _sage_const_0 ])))),
    ("20 erasure mask length", lambda: E.decode_to_code((V([_sage_const_1 , _sage_const_1 , _sage_const_1 ]), vector(GF(_sage_const_2 ), [_sage_const_0 ])))),
    ("20 valid erasure mask", lambda: E.decode_to_code((V([_sage_const_0 , _sage_const_1 , _sage_const_1 ]), vector(GF(_sage_const_2 ), [_sage_const_1 , _sage_const_0 , _sage_const_0 ])))),
    ("21 erasure radius", lambda: [E.decoding_radius(i) for i in range(_sage_const_3 )]),
    ("21 too many erasures", lambda: E.decoding_radius(_sage_const_3 )),
    ("22 immutable generator", set_entry),
    ("22 immutable encoder generator", lambda: set_entry(True)),
    ("23 integer generator", lambda: LinearCode(matrix(ZZ, [[_sage_const_1 ]])).dimension()),
    ("23 rational generator", lambda: LinearCode(matrix(QQ, [[_sage_const_1 ]])).dimension()),
    ("24 Hamming nonfield", lambda: codes.HammingCode(Zmod(_sage_const_4 ), _sage_const_2 ).dimension()),
    ("24 Hamming nonfinite field", lambda: codes.HammingCode(QQ, _sage_const_2 ).dimension()),
    ("25 Golay invalid flag", lambda: codes.GolayCode(GF(_sage_const_2 ), extended=None).length()),
    ("25 Golay explicit flags", lambda: [codes.GolayCode(GF(_sage_const_2 ), extended=flag).length() for flag in (True, False)]),
    ("26 static channel bound", lambda: channels.StaticErrorRateChannel(VectorSpace(F, _sage_const_1 ), _sage_const_2 ).number_errors()),
    ("26 static channel interval", lambda: channels.StaticErrorRateChannel(V, (_sage_const_1 , _sage_const_3 )).number_errors()),
    ("27 error-erasure interval", lambda: channels.ErrorErasureChannel(VectorSpace(F, _sage_const_1 ), (_sage_const_0 , _sage_const_1 ), _sage_const_0 ).number_errors()),
    ("27 error-erasure bound", lambda: channels.ErrorErasureChannel(VectorSpace(F, _sage_const_1 ), _sage_const_1 , _sage_const_1 ).number_errors()),
    ("27 error-erasure transmission", bounded_transmit),
    ("28 polynomial encoder wrong field", lambda: C.encoder("EvaluationPolynomial", polynomial_ring=QQ['u']).encode(_sage_const_1 )),
    ("28 polynomial encoder right field", lambda: C.encoder("EvaluationPolynomial", polynomial_ring=F['u']).encode(F['u'](_sage_const_1 ))),
    ("29 empty multipliers", lambda: codes.GeneralizedReedSolomonCode([F(_sage_const_1 )], _sage_const_1 , []).column_multipliers()),
    ("30 unknown distance algorithm", minimum_distance),
    ("30 gap distance", lambda: L.minimum_distance(algorithm='gap')),
    ("31 syndrome bound", lambda: L.decoder("Syndrome", maximum_error_weight=_sage_const_2 ).decoding_radius()),
    ("31 syndrome boundary", lambda: L.decoder("Syndrome", maximum_error_weight=_sage_const_1 ).decoding_radius()),
    ("32 negative sequence length", lambda: lfsr_sequence([F(_sage_const_1 ), F(_sage_const_1 )], [F(_sage_const_1 ), F(_sage_const_0 )], -_sage_const_1 )),
    ("33 zero period", lambda: lfsr_autocorrelation([], _sage_const_0 , _sage_const_0 )),
    ("34 list message", lambda: L.encode([_sage_const_2 ])),
    ("34 integer vector message", lambda: L.encode(vector(ZZ, [_sage_const_2 ]))),
    ("35 integer dot product parent", lambda: (vector(ZZ, [_sage_const_1 ]) * vector(ZZ, [_sage_const_2 ])).parent()),
    ("35 integer dot method parent", lambda: vector(ZZ, [_sage_const_1 ]).dot_product(vector(ZZ, [_sage_const_2 ])).parent()),
]

for label, fn in rows:
    try:
        print(label, "->", repr(fn()))
    except Exception as exc:
        print(label, "->", type(exc).__name__, str(exc))
