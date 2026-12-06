# Generated from ../test_coding_contracts.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_9 = Integer(9); _sage_const_1 = Integer(1); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_49 = Integer(49); _sage_const_10 = Integer(10); _sage_const_100 = Integer(100); _sage_const_140 = Integer(140)# Coding theory as Sage 10.10: Reed-Solomon evaluation points, information-set decoding intervals, systematic
# positions, the GRS field and equality, immutable matrices, the distance hint, Guruswami-Sudan list decoding
# and its parameters, codeword order over GF(p^k) (default field), zero-dimensional random codes.
import sys
sys.tracebacklimit = int(_sage_const_0 )

F7 = GF(_sage_const_7 ); F5 = GF(_sage_const_5 ); F2 = GF(_sage_const_2 )
F9 = GF(_sage_const_9 , 'a'); a = F9.gen()
def full(F, n): return LinearCode(identity_matrix(F, n))
def set00(M):
    M[_sage_const_0 , _sage_const_0 ] = int(_sage_const_0 )
    return M
def encoder_mutation():
    C = full(F2, _sage_const_1 )
    try:
        set00(C.encoder().generator_matrix())
    except ValueError as e:
        print(type(e).__name__, str(e))
    return C.encode(vector(F2, (_sage_const_1 ,)))

rep3 = LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_1 , _sage_const_1 ]]))
ISD = codes.decoders.LinearCodeInformationSetDecoder
GS = codes.decoders.GRSGuruswamiSudanDecoder
C61 = codes.GeneralizedReedSolomonCode([F7(i) for i in range(_sage_const_6 )], _sage_const_1 )
C62 = codes.GeneralizedReedSolomonCode([F7(i) for i in range(_sage_const_6 )], _sage_const_2 )
rows = [
    ("RS(7,3,2) encode (0,1)", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 ).encode(vector(F7, (_sage_const_0 , _sage_const_1 )))),
    ("RS(7,3,2) points", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 ).evaluation_points()),
    ("RS(7,3,2,4) points", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 , F7(_sage_const_4 )).evaluation_points()),
    ("RS(7,3,2,2) points", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 , F7(_sage_const_2 )).evaluation_points()),
    ("RS(7,3,2,3)", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 , F7(_sage_const_3 ))),
    ("RS(5,3,2)", lambda: codes.ReedSolomonCode(F5, _sage_const_3 , _sage_const_2 )),
    ("RS(7,7,2)", lambda: codes.ReedSolomonCode(F7, _sage_const_7 , _sage_const_2 )),
    ("RS(7,6,2) points", lambda: codes.ReedSolomonCode(F7, _sage_const_6 , _sage_const_2 ).evaluation_points()),
    ("RS(9,4,2) points", lambda: codes.ReedSolomonCode(F9, _sage_const_4 , _sage_const_2 ).evaluation_points()),
    ("RS(7,3,2) G", lambda: codes.ReedSolomonCode(F7, _sage_const_3 , _sage_const_2 ).generator_matrix()),
    ("ISD full(1) r=1", lambda: ISD(full(F2, _sage_const_1 ), _sage_const_1 ).decode_to_code(vector(F2, (_sage_const_1 ,)))),
    ("ISD rep3 (2,2) 100", lambda: ISD(rep3, (_sage_const_2 , _sage_const_2 )).decode_to_code(vector(F2, (_sage_const_1 , _sage_const_0 , _sage_const_0 )))),
    ("ISD rep3 -1", lambda: ISD(rep3, -_sage_const_1 )),
    ("ISD rep3 1 100", lambda: ISD(rep3, _sage_const_1 ).decode_to_code(vector(F2, (_sage_const_1 , _sage_const_0 , _sage_const_0 )))),
    ("ISD rep3 (0,1) 100", lambda: ISD(rep3, (_sage_const_0 , _sage_const_1 )).decode_to_code(vector(F2, (_sage_const_1 , _sage_const_0 , _sage_const_0 )))),
    ("ISD rep3 (2,2) 111", lambda: ISD(rep3, (_sage_const_2 , _sage_const_2 )).decode_to_code(vector(F2, (_sage_const_1 , _sage_const_1 , _sage_const_1 )))),
    ("ISD rep3 (1,1) 111", lambda: ISD(rep3, (_sage_const_1 , _sage_const_1 )).decode_to_code(vector(F2, (_sage_const_1 , _sage_const_1 , _sage_const_1 )))),
    ("ISD rep3 (2,3)", lambda: repr(ISD(rep3, (_sage_const_2 , _sage_const_3 )))),  # (quoted: Sage's repr ends in a space)
    ("ISD rep3 (1,1) interval", lambda: ISD(rep3, (_sage_const_1 , _sage_const_1 )).decoding_interval()),
    ("ISD rep3 1 interval", lambda: ISD(rep3, _sage_const_1 ).decoding_interval()),
    ("syst (1,)", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 ]])).systematic_generator_matrix(systematic_positions=(_sage_const_1 ,))),
    ("syst encoder (1,)", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 ]])).encoder('Systematic', systematic_positions=(_sage_const_1 ,)).generator_matrix()),
    ("syst default", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 ]])).systematic_generator_matrix()),
    ("syst (1,2)", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]])).systematic_generator_matrix(systematic_positions=(_sage_const_1 , _sage_const_2 ))),
    ("syst (0,2)", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]])).systematic_generator_matrix(systematic_positions=(_sage_const_0 , _sage_const_2 ))),
    ("syst positions", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 ]])).encoder('Systematic', systematic_positions=(_sage_const_1 ,)).systematic_positions()),
    ("syst encode", lambda: LinearCode(matrix(F5, [[_sage_const_1 , _sage_const_2 ]])).encoder('Systematic', systematic_positions=(_sage_const_1 ,)).encode(vector(F5, (_sage_const_1 ,)))),
    ("GRS [0,F5(1)] field order", lambda: codes.GeneralizedReedSolomonCode([_sage_const_0 , F5(_sage_const_1 )], _sage_const_1 ).base_field().order()),
    ("GRS [0,F5(1)]", lambda: codes.GeneralizedReedSolomonCode([_sage_const_0 , F5(_sage_const_1 )], _sage_const_1 )),
    ("GRS []", lambda: codes.GeneralizedReedSolomonCode([], _sage_const_1 )),
    ("GRS [0,1]", lambda: codes.GeneralizedReedSolomonCode([_sage_const_0 , _sage_const_1 ], _sage_const_1 )),
    ("GRS [F5(1),0] field", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_1 ), _sage_const_0 ], _sage_const_1 ).base_field()),
    ("set full(1) G[0,0]", lambda: set00(full(F2, _sage_const_1 ).generator_matrix())),
    ("set Hamming H[0,0]", lambda: set00(codes.HammingCode(F2, _sage_const_2 ).parity_check_matrix())),
    ("G immutable", lambda: full(F2, _sage_const_1 ).generator_matrix().is_immutable()),
    ("Hamming H immutable", lambda: codes.HammingCode(F2, _sage_const_2 ).parity_check_matrix().is_immutable()),
    ("systematic immutable", lambda: LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_1 ]])).systematic_generator_matrix().is_immutable()),
    ("GRS G immutable", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 ).generator_matrix().is_immutable()),
    ("full H immutable", lambda: full(F2, _sage_const_1 ).parity_check_matrix().is_immutable()),
    ("Golay G immutable", lambda: codes.GolayCode(F2).generator_matrix().is_immutable()),
    ("encode after a failed set", lambda: (full(F2, _sage_const_1 ).encode(vector(F2, (_sage_const_1 ,))))),
    ("d=2 hint [1,0]", lambda: LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_0 ]]), d=_sage_const_2 ).minimum_distance()),
    ("d=2 hint [1,1]", lambda: LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_1 ]]), d=_sage_const_2 ).minimum_distance()),
    ("d=5 hint [1,0]", lambda: LinearCode(matrix(F2, [[_sage_const_1 , _sage_const_0 ]]), d=_sage_const_5 ).minimum_distance()),
    ("GS k1 tau1", lambda: (GS(C61, tau=_sage_const_1 ).decoding_radius(), GS(C61, tau=_sage_const_1 ).decode_to_code(vector(F7, [_sage_const_0 ] * _sage_const_6 )))),
    ("GS k1 tau3", lambda: (GS(C61, tau=_sage_const_3 ).decoding_radius(), GS(C61, tau=_sage_const_3 ).decode_to_code(vector(F7, (_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 , _sage_const_1 , _sage_const_1 ))))),
    ("GS k1 tau2", lambda: (GS(C61, tau=_sage_const_2 ).decoding_radius(), GS(C61, tau=_sage_const_2 ).decode_to_code(vector(F7, (_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 , _sage_const_1 ))))),
    ("GS k1 tau1 message", lambda: GS(C61, tau=_sage_const_1 ).decode_to_message(vector(F7, [_sage_const_0 ] * _sage_const_6 ))),
    ("GS k1 tau3 messages", lambda: GS(C61, tau=_sage_const_3 ).decode_to_message(vector(F7, (_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 , _sage_const_1 , _sage_const_1 )))),
    ("GS k1 repr", lambda: [GS(C61, tau=t) for t in (_sage_const_1 , _sage_const_3 , _sage_const_5 )]),
    ("GS k1 parameters", lambda: [GS(C61, tau=t).parameters() for t in (_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 )]),
    ("GS k1 tau6", lambda: GS(C61, tau=_sage_const_6 )),
    ("GS k1 tau0", lambda: GS(C61, tau=_sage_const_0 )),
    ("GS k1 no tau", lambda: GS(C61)),
    ("GS k2 tau2", lambda: (GS(C62, tau=_sage_const_2 ).decoding_radius(), GS(C62, tau=_sage_const_2 ).decode_to_code(vector(F7, (_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_0 , _sage_const_0 ))))),
    ("GS k2 tau3", lambda: GS(C62, tau=_sage_const_3 ).decode_to_code(vector(F7, (_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_0 , _sage_const_0 )))),
    ("GS k2 tau4", lambda: GS(C62, tau=_sage_const_4 )),
    ("GS k2 empty", lambda: GS(C62, tau=_sage_const_1 ).decode_to_code(vector(F7, (_sage_const_1 , _sage_const_1 , _sage_const_2 , _sage_const_2 , _sage_const_3 , _sage_const_3 )))),
    ("GS parameters_given_tau", lambda: GS.parameters_given_tau(_sage_const_3 , C61)),
    ("GS parameters_given_tau 6", lambda: GS.parameters_given_tau(_sage_const_6 , C61)),
    ("GS radius", lambda: GS.guruswami_sudan_decoding_radius(C61)),
    ("GS decoder by name", lambda: C61.decoder("GuruswamiSudan", tau=_sage_const_2 ).decoding_radius()),
    ("GRS == multipliers", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 , [_sage_const_1 , _sage_const_1 ]) == codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 , [_sage_const_2 , _sage_const_2 ])),
    ("GRS == default", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 , [_sage_const_1 , _sage_const_1 ]) == codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 )),
    ("GRS == order", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 ) == codes.GeneralizedReedSolomonCode([F5(_sage_const_1 ), _sage_const_0 ], _sage_const_1 )),
    ("GRS == LinearCode", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 , [_sage_const_2 , _sage_const_2 ]) == LinearCode(codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 ], _sage_const_1 , [_sage_const_2 , _sage_const_2 ]).generator_matrix())),
    ("GF(9) full[3]", lambda: full(F9, _sage_const_1 )[_sage_const_3 ]),
    ("GF(9) full list", lambda: list(full(F9, _sage_const_1 ))),
    ("GF(9) [1,a][5]", lambda: LinearCode(matrix(F9, [[_sage_const_1 , a]]))[_sage_const_5 ]),
    ("GF(4) full list", lambda: list(full(GF(_sage_const_4 , 'b'), _sage_const_1 ))),
    ("random (5,0)", lambda: (codes.random_linear_code(F2, _sage_const_5 , _sage_const_0 ).length(), codes.random_linear_code(F2, _sage_const_5 , _sage_const_0 ).dimension())),
    ("random (5,0) repr", lambda: codes.random_linear_code(F2, _sage_const_5 , _sage_const_0 )),
    ("random (0,0)", lambda: codes.random_linear_code(F2, _sage_const_0 , _sage_const_0 )),
    ("GF7 GRS points*2", lambda: codes.GeneralizedReedSolomonCode([F7(_sage_const_1 ), F7(_sage_const_2 ), F7(_sage_const_3 )], _sage_const_1 ).evaluation_points() * _sage_const_2 ),
    ("GF7 GRS multipliers*2", lambda: codes.GeneralizedReedSolomonCode([F7(_sage_const_1 ), F7(_sage_const_2 ), F7(_sage_const_3 )], _sage_const_1 ).column_multipliers() * _sage_const_2 ),
    ("GF7 GRS [0,F7(1)] order", lambda: codes.GeneralizedReedSolomonCode([_sage_const_0 , F7(_sage_const_1 )], _sage_const_1 ).base_field().order()),
    ("GF7 syst (1,) GF7", lambda: LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_2 ]])).systematic_generator_matrix((_sage_const_1 ,))),
    ("GF7 ISD (2,2) GF7", lambda: ISD(LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 , _sage_const_1 ]])), (_sage_const_2 , _sage_const_2 )).decode_to_code(vector(F7, (_sage_const_1 , _sage_const_0 , _sage_const_0 )))),
    ("GF7 GS D tau1", lambda: (GS(codes.GeneralizedReedSolomonCode([F7(i) for i in range(_sage_const_1 , _sage_const_7 )], _sage_const_2 ), tau=_sage_const_1 ).decode_to_code(vector(F7, [_sage_const_0 ] * _sage_const_6 )), GS(codes.GeneralizedReedSolomonCode([F7(i) for i in range(_sage_const_1 , _sage_const_7 )], _sage_const_2 ), tau=_sage_const_1 ).decoding_radius())),
    ("GF7 last index", lambda: LinearCode(identity_matrix(F7, _sage_const_12 ))[_sage_const_7 **_sage_const_12  - _sage_const_1 ]),
    ("GF7 index -1", lambda: LinearCode(identity_matrix(F7, _sage_const_12 ))[-_sage_const_1 ]),
    ("GF7 index 49", lambda: LinearCode(identity_matrix(F7, _sage_const_2 ))[_sage_const_49 ]),
    ("GF7 index 10, 100", lambda: (LinearCode(identity_matrix(F7, _sage_const_2 ))[_sage_const_10 ], LinearCode(identity_matrix(F7, _sage_const_3 ))[_sage_const_100 ])),
    ("GF7 index 1/2", lambda: LinearCode(identity_matrix(F7, _sage_const_2 ))[QQ(_sage_const_1 )/_sage_const_2 ]),
    ("GF7 d=0", lambda: LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]]), d=_sage_const_0 ).minimum_distance()),
    ("GF7 in GF5", lambda: vector(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ]) in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]]))),
    ("GF7 in", lambda: [vector(F7, [_sage_const_1 , _sage_const_1 ]) in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]])), [_sage_const_1 , _sage_const_1 ] in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]])), vector(QQ, [_sage_const_1 , _sage_const_1 ]) in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]])), vector(ZZ, [_sage_const_1 , _sage_const_1 ]) in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]])), vector(F7, [_sage_const_1 , _sage_const_2 ]) in LinearCode(matrix(F7, [[_sage_const_1 , _sage_const_1 ]]))]),
    ("GF7 rank basis", lambda: [codes.LinearRankMetricCode(matrix(GF(_sage_const_4 , 'c'), [[_sage_const_1 ]]), basis=[GF(_sage_const_4 , 'c').gen(), _sage_const_1 ]).matrix_form_of_vector(vector(GF(_sage_const_4 , 'c'), [x])) for x in (_sage_const_1 , GF(_sage_const_4 , 'c').gen())]),
    ("GF7 random (3,0)", lambda: codes.random_linear_code(F7, _sage_const_3 , _sage_const_0 ).length()),
    ("linear encoder mutation and encode", encoder_mutation),
    ("GRS encoder systematic positions", lambda: codes.GeneralizedReedSolomonCode([F5(_sage_const_0 ), _sage_const_1 , _sage_const_2 ], _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]).encoder("Systematic", systematic_positions=(_sage_const_1 , _sage_const_2 )).generator_matrix()),
    ("GRS evaluation matrix immutable", lambda: C61.encoder("EvaluationVector").generator_matrix().is_immutable()),
]
for label, fn in rows:
    try:
        r = fn()
        print(label, "->", repr(r))
    except Exception as ex:
        print(label, "->", type(ex).__name__, repr(str(ex)[:_sage_const_140 ].replace("\n", " ")))