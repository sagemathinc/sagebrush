# Coding-theory contracts pinned with Sage 10.10.
import sys
sys.tracebacklimit = 0
if "sagebrush.sage" in sys.modules:
    # The CPython package's Sage import shim is opt-in.
    from _sage_shim import install
    install()

F = GF(7)
C = codes.GeneralizedReedSolomonCode(vector(F, [1, 2, 3]), 1)
L = LinearCode(matrix(F, [[1, 1]]))
V = C.ambient_space()
E = C.decoder("ErrorErasure")
K = GF(16, 'a')
S, inclusion = K.subfields(2)[0]
a = K.gen()
R = codes.LinearRankMetricCode(matrix(K, [[1, a]]), sub_field=S)
t = polygen(GF(2))
T = GF(1024, 'b', modulus=t^10 + t^3 + 1)

def steiner_blocks():
    from sage.combinat.designs.bibd import steiner_triple_system
    return steiner_triple_system(7).blocks()

def matrix_matroid():
    from sage.matroids.constructor import Matroid
    M = Matroid(groundset=["x", "y", "z"], matrix=matrix(F, [[1, 1, 0], [0, 0, 1]]))
    return M.rank(), M.rank(["x", "y"]), M.rank(["x", "z"]), sorted(M.groundset())

def nontrivial_bch():
    B = codes.BCHCode(GF(5), 8, 3)
    return B.dimension(), B.generator_polynomial(), B.defining_set()

def subfield_data():
    return [(S.order(), S.modulus(), f(S.gen())) for S, f in T.subfields(2)]

def set_entry(encoder=False):
    M = L.encoder().generator_matrix() if encoder else L.generator_matrix()
    M[0, 0] = 0
    return M

def rank_coordinates():
    A = R.matrix_form_of_vector(vector(K, [inclusion(S.gen()), a]))
    return A, R.vector_form_of_matrix(A)

def minimum_distance():
    L.minimum_distance()
    return L.minimum_distance(algorithm="bogus")

def bounded_transmit():
    W = VectorSpace(F, 2)
    r, e = channels.ErrorErasureChannel(W, (1, 1), [1, 1]).transmit(W.zero())
    return r.hamming_weight(), e.hamming_weight()

rows = [
    ("12 catalog Steiner count", lambda: designs.steiner_triple_system(7).num_blocks()),
    ("12 imported Steiner blocks", steiner_blocks),
    ("12 Bose Steiner count", lambda: designs.steiner_triple_system(9).num_blocks()),
    ("12 nonexistent Steiner order", lambda: designs.steiner_triple_system(6)),
    ("13 uniform rank", lambda: matroids.Uniform(2, 4).rank()),
    ("13 matrix matroid ranks", matrix_matroid),
    ("13 positional matroid", lambda: Matroid(matrix(F, [[1, 0, 1], [0, 1, 1]])).rank()),
    ("14 BCH dimension", lambda: codes.BCHCode(GF(5), 4, 2).dimension()),
    ("14 BCH splitting field", nontrivial_bch),
    ("14 cyclic generator", lambda: codes.CyclicCode(generator_pol=polygen(GF(5)) + 2, length=4).generator_matrix()),
    ("14 punctured generator", lambda: codes.PuncturedCode(C, [1, 1]).generator_matrix()),
    ("14 extended generator", lambda: codes.ExtendedCode(C).generator_matrix()),
    ("15 proper subfield rank", lambda: R.rank_weight_of_vector(vector(K, [1, a]))),
    ("15 proper subfield coordinates", rank_coordinates),
    ("16 explicit modulus subfield", subfield_data),
    ("17 invalid divisor", lambda: codes.LinearRankMetricCode(matrix(GF(8), [[1]]), sub_field=GF(4)).extension_degree()),
    ("17 invalid characteristic", lambda: codes.LinearRankMetricCode(matrix(GF(8), [[1]]), sub_field=GF(3)).extension_degree()),
    ("18 Gao short", lambda: C.decode_to_code(vector(F, []))),
    ("18 Gao long", lambda: C.decode_to_code(vector(F, [1, 1, 1, 1]))),
    ("18 Gao integer vector", lambda: C.decode_to_code(vector(ZZ, [1, 1, 1]))),
    ("19 key-equation failure", lambda: C.decoder("KeyEquationSyndrome").decode_to_code(vector(F, [1, 2, 3]))),
    ("19 key-equation correction", lambda: C.decoder("KeyEquationSyndrome").decode_to_code(vector(F, [1, 2, 1]))),
    ("20 erasure mask field", lambda: E.decode_to_code((V([1, 1, 1]), vector(F, [2, 0, 0])))),
    ("20 erasure mask length", lambda: E.decode_to_code((V([1, 1, 1]), vector(GF(2), [0])))),
    ("20 valid erasure mask", lambda: E.decode_to_code((V([0, 1, 1]), vector(GF(2), [1, 0, 0])))),
    ("21 erasure radius", lambda: [E.decoding_radius(i) for i in range(3)]),
    ("21 too many erasures", lambda: E.decoding_radius(3)),
    ("22 immutable generator", set_entry),
    ("22 immutable encoder generator", lambda: set_entry(True)),
    ("23 integer generator", lambda: LinearCode(matrix(ZZ, [[1]])).dimension()),
    ("23 rational generator", lambda: LinearCode(matrix(QQ, [[1]])).dimension()),
    ("24 Hamming nonfield", lambda: codes.HammingCode(Zmod(4), 2).dimension()),
    ("24 Hamming nonfinite field", lambda: codes.HammingCode(QQ, 2).dimension()),
    ("25 Golay invalid flag", lambda: codes.GolayCode(GF(2), extended=None).length()),
    ("25 Golay explicit flags", lambda: [codes.GolayCode(GF(2), extended=flag).length() for flag in (True, False)]),
    ("26 static channel bound", lambda: channels.StaticErrorRateChannel(VectorSpace(F, 1), 2).number_errors()),
    ("26 static channel interval", lambda: channels.StaticErrorRateChannel(V, (1, 3)).number_errors()),
    ("27 error-erasure interval", lambda: channels.ErrorErasureChannel(VectorSpace(F, 1), (0, 1), 0).number_errors()),
    ("27 error-erasure bound", lambda: channels.ErrorErasureChannel(VectorSpace(F, 1), 1, 1).number_errors()),
    ("27 error-erasure transmission", bounded_transmit),
    ("28 polynomial encoder wrong field", lambda: C.encoder("EvaluationPolynomial", polynomial_ring=QQ['u']).encode(1)),
    ("28 polynomial encoder right field", lambda: C.encoder("EvaluationPolynomial", polynomial_ring=F['u']).encode(F['u'](1))),
    ("29 empty multipliers", lambda: codes.GeneralizedReedSolomonCode([F(1)], 1, []).column_multipliers()),
    ("30 unknown distance algorithm", minimum_distance),
    ("30 gap distance", lambda: L.minimum_distance(algorithm='gap')),
    ("31 syndrome bound", lambda: L.decoder("Syndrome", maximum_error_weight=2).decoding_radius()),
    ("31 syndrome boundary", lambda: L.decoder("Syndrome", maximum_error_weight=1).decoding_radius()),
    ("32 negative sequence length", lambda: lfsr_sequence([F(1), F(1)], [F(1), F(0)], -1)),
    ("33 zero period", lambda: lfsr_autocorrelation([], 0, 0)),
    ("34 list message", lambda: L.encode([2])),
    ("34 integer vector message", lambda: L.encode(vector(ZZ, [2]))),
    ("35 integer dot product parent", lambda: (vector(ZZ, [1]) * vector(ZZ, [2])).parent()),
    ("35 integer dot method parent", lambda: vector(ZZ, [1]).dot_product(vector(ZZ, [2])).parent()),
]

for label, fn in rows:
    try:
        print(label, "->", repr(fn()))
    except Exception as exc:
        print(label, "->", type(exc).__name__, str(exc))
