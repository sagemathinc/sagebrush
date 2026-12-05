# Generated from ../test_coding_audit.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_6 = Integer(6); _sage_const_40 = Integer(40); _sage_const_1000000007 = Integer(1000000007); _sage_const_2p0 = RealNumber('2.0')# Sage 10.10 coding regressions. Each failing case records the exception type and message.
import sys
sys.tracebacklimit = int(_sage_const_0 )

F2, F5 = GF(_sage_const_2 ), GF(_sage_const_5 )
rep = LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_1 ]]))
G = codes.GeneralizedReedSolomonCode([F2(_sage_const_0 ), _sage_const_1 ], _sage_const_1 )
point = codes.GeneralizedReedSolomonCode([F2(_sage_const_0 )], _sage_const_1 )
key = codes.GeneralizedReedSolomonCode([F5(i) for i in (_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 )], _sage_const_1 ).decoder("KeyEquationSyndrome")
binary_hamming = codes.HammingCode(F2, _sage_const_5 )
V = lambda F, *entries: vector(F, entries)

def hamming_index():
    word = binary_hamming[_sage_const_1 ]
    return word[_sage_const_0 ], len(word), word.hamming_weight()

def hamming_metadata():
    C = codes.HammingCode(F2, _sage_const_12 )
    return C.length(), C.dimension(), C.minimum_distance()

def syndrome_keys():
    table = rep.decoder().syndrome_table()
    return all(key == V(F2, key[_sage_const_0 ]) for key in table), all(key.is_immutable() for key in table)

rows = [
    ("11 BCH generator", lambda: codes.BCHCode(F2, _sage_const_3 , _sage_const_2 ).generator_matrix().rows()),
    ("11 BCH parameters", lambda: (lambda C: (C.length(), C.dimension(), C.designed_distance(), C.generator_polynomial()))(codes.BCHCode(F2, _sage_const_7 , _sage_const_3 ))),
    ("11 BCH offset", lambda: codes.BCHCode(F2, _sage_const_7 , _sage_const_3 , offset=_sage_const_0 ).generator_polynomial()),
    ("11 BCH jump", lambda: codes.BCHCode(F2, _sage_const_7 , _sage_const_3 , jump_size=_sage_const_2 ).generator_polynomial()),
    ("11 BCH specified root", lambda: codes.BCHCode(F2, _sage_const_7 , _sage_const_3 , primitive_root=GF(_sage_const_8 , "a").gen()**_sage_const_3 ).generator_polynomial()),
    ("11 BCH nonprime base", lambda: codes.BCHCode(GF(_sage_const_4 , "a"), _sage_const_5 , _sage_const_2 ).generator_polynomial()),
    ("11 BCH zero matrix shapes", lambda: (lambda C: (C.generator_matrix().dimensions(), C.parity_check_matrix().dimensions()))(codes.BCHCode(F2, _sage_const_3 , _sage_const_3 , offset=_sage_const_0 ))),
    ("11 BCH invalid length", lambda: codes.BCHCode(F2, _sage_const_6 , _sage_const_3 )),
    ("11 BCH invalid distance", lambda: codes.BCHCode(F2, _sage_const_7 , _sage_const_8 )),
    ("12 weights", lambda: LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_0 , _sage_const_0 ]])).weight_enumerator()),
    ("12 univariate", lambda: rep.weight_enumerator(names="t", bivariate=False)),
    ("13 Hamming index", hamming_index),
    ("13 negative index", lambda: LinearCode(identity_matrix(F2, _sage_const_40 ))[-_sage_const_1 ]),
    ("14 Hamming metadata", hamming_metadata),
    ("15 large-field RS", lambda: (lambda F: codes.ReedSolomonCode(F, _sage_const_1 , _sage_const_1 , F(_sage_const_1 )).evaluation_points())(GF(_sage_const_1000000007 ))),
    ("16 negative dimension", lambda: codes.random_linear_code(F2, _sage_const_1 , -_sage_const_1 )),
    ("16 negative length", lambda: codes.random_linear_code(F2, -_sage_const_1 , _sage_const_0 )),
    ("17 long word", lambda: point.decoder("Gao").decode_to_code(V(F2, _sage_const_1 , _sage_const_0 ))),
    ("17 wrong word field", lambda: point.decoder("BerlekampWelch").decode_to_code(V(F5, _sage_const_1 ))),
    ("17 integer word", lambda: point.decoder("Gao").decode_to_code(V(ZZ, _sage_const_1 ))),
    ("17 wrong erasure field", lambda: G.decoder("ErrorErasure").decode_to_code((V(F2, _sage_const_0 , _sage_const_0 ), V(F5, _sage_const_0 , _sage_const_0 )))),
    ("17 integer erasures", lambda: G.decoder("ErrorErasure").decode_to_code((V(F2, _sage_const_0 , _sage_const_1 ), V(ZZ, _sage_const_0 , _sage_const_1 )))),
    ("18 Gao failure", lambda: G.decoder("Gao").decode_to_code(V(F2, _sage_const_0 , _sage_const_1 ))),
    ("18 Welch failure", lambda: G.decoder("BerlekampWelch").decode_to_code(V(F2, _sage_const_0 , _sage_const_1 ))),
    ("19 odd key equation", lambda: (key.decoding_radius(), key.decode_to_code(V(F5, _sage_const_0 , _sage_const_0 , _sage_const_1 , -_sage_const_1 )))),
    ("19 key equation message", lambda: key.decode_to_message(V(F5, _sage_const_1 , _sage_const_1 , _sage_const_2 , _sage_const_0 ))),
    ("19 key equation within radius", lambda: key.decode_to_code(V(F5, _sage_const_1 , _sage_const_1 , _sage_const_3 , _sage_const_1 ))),
    ("19 key equation failure", lambda: key.decode_to_code(V(F5, _sage_const_0 , _sage_const_0 , _sage_const_1 , _sage_const_1 ))),
    ("19 repeated locator root", lambda: key.decode_to_code(V(F5, _sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_4 ))),
    ("20 erasure radius", lambda: (G.decoder("ErrorErasure").decoding_radius(_sage_const_1 ), G.decoder("ErrorErasure").decoding_radius(-_sage_const_1 ))),
    ("20 erasure radius, odd remainder", lambda: tuple(codes.GeneralizedReedSolomonCode([GF(_sage_const_7 )(i) for i in range(_sage_const_1 , _sage_const_7 )], _sage_const_2 ).decoder("ErrorErasure").decoding_radius(e) for e in (_sage_const_1 , _sage_const_2 , _sage_const_3 ))),
    ("20 too many erasures", lambda: G.decoder("ErrorErasure").decoding_radius(_sage_const_2 )),
    ("21 accessors", lambda: (G.evaluation_points() == V(F2, _sage_const_0 , _sage_const_1 ), G.column_multipliers() == V(F2, _sage_const_1 , _sage_const_1 ))),
    ("22 empty multipliers", lambda: codes.GeneralizedReedSolomonCode([F2(_sage_const_0 )], _sage_const_1 , [])),
    ("23 wrong polynomial ring", lambda: G.encoder("EvaluationPolynomial", polynomial_ring=F5["y"]).message_space()),
    ("23 compatible polynomial ring", lambda: G.encoder("EvaluationPolynomial", polynomial_ring=F2["y"]).message_space().variable_name()),
    ("24 membership", lambda: ([_sage_const_1 , _sage_const_1 ] in rep, V(F2, _sage_const_1 , _sage_const_1 ) in rep, V(ZZ, _sage_const_1 , _sage_const_1 ) in rep)),
    ("25 list encoding", lambda: rep.encode([_sage_const_1 ])),
    ("25 integer encoding", lambda: rep.encode(V(ZZ, _sage_const_1 ))),
    ("25 invalid unencode", lambda: rep.unencode(V(F2, _sage_const_1 , _sage_const_0 ))),
    ("26 callable", lambda: rep(V(F2, _sage_const_1 ))),
    ("27 integer matrix", lambda: LinearCode(matrix(ZZ, [[_sage_const_1 ]])).length()),
    ("27 row space", lambda: LinearCode(rep.generator_matrix().row_space())),
    ("27 ambient space", lambda: LinearCode(F2**_sage_const_2 )),
    ("28 excessive bound", lambda: rep.decoder("Syndrome", maximum_error_weight=_sage_const_2 ).decoding_radius()),
    ("28 missing syndrome", lambda: rep.decoder("Syndrome", maximum_error_weight=_sage_const_0 ).decode_to_code(V(F2, _sage_const_1 , _sage_const_0 ))),
    ("29 syndrome keys", syndrome_keys),
    ("30 distance algorithm", lambda: rep.minimum_distance(algorithm="other")),
    ("30 distribution algorithm", lambda: rep.weight_distribution(algorithm="other")),
    ("30 binary distribution", lambda: rep.weight_distribution(algorithm="binary")),
    ("31 zero distance", lambda: LinearCode(matrix(F2, _sage_const_0 , _sage_const_1 )).minimum_distance()),
    ("32 Hamming real order", lambda: codes.HammingCode(F2, _sage_const_2p0 ).length()),
    ("32 Hamming zero matrix", lambda: codes.HammingCode(F2, _sage_const_0 ).generator_matrix()),
    ("33 invalid Golay extension", lambda: codes.GolayCode(F2, extended="no")),
    ("33 false Golay extension", lambda: codes.GolayCode(F2, extended=False).length()),
    ("34 empty encoder", lambda: rep.encode(V(F2, _sage_const_1 ), "")),
    ("34 empty decoder", lambda: rep.decode_to_code(V(F2, _sage_const_1 , _sage_const_1 ), "")),
    ("35 self dual", lambda: (rep.is_self_dual(), LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_1 ]])).is_self_dual())),
]
for label, fn in rows:
    try:
        print(label, "->", repr(fn()))
    except Exception as e:
        print(label, "->", type(e).__name__, str(e))