# Edges of the inputs of test_discrete_inputs: every row is the output of Sage 10.10 (an exception by its type).
import sys, operator
sys.tracebacklimit = int(0)
def T(n, f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__)
R = GF(3)['t']; Q = R.quotient(R.gen()); S = GF(2)['t']; t = S.gen(); V = VectorSpace(GF(7), 3)
# the order 0 before the ring of the points
for b in [(Q, 0), (Q, 1), (GF(3), 0), (GF(3), 1), (GF(3), -1), (QQ, 0), (Zmod(4), 0), (Zmod(4), 2)]: T("Hamming", lambda: codes.HammingCode(*b).parity_check_matrix().dimensions())
# a subfield is a field: Zmod(4) has 4 elements, and Zmod(1) never reached 4
for q in (16, 4, 2, 9):
    for s in [Zmod(4), Zmod(1), Zmod(2), GF(4, 'b'), GF(16, 'c'), GF(8, 'b'), GF(3), ZZ, QQ, Zmod(6), Zmod(16), S.quotient(t), S.quotient(t^2), S.quotient(t^2 + t + 1), None, GF(1024, 'd')]: T("rank code %d" % q, lambda: codes.LinearRankMetricCode(matrix(GF(q, 'a'), [[1]]), s).extension_degree())
for s in [Zmod(4), ZZ, QQ, GF(2), Zmod(2)]: T("rank code over", lambda: codes.LinearRankMetricCode(matrix(s, [[1]]), GF(2)).extension_degree())
# symbolic numbers are integers or refused
W = [SR(3/2), SR(2), SR(2.0), SR(2.5), SR(pi), SR(sqrt(4)), SR.var('v'), SR(I), sqrt(2)^2, SR(-2), SR(5/2), cos(0*SR(1)), SR(infinity)]
K = crystals.KirillovReshetikhin
for name, F in [("fibonacci", fibonacci), ("symmetric", lambda x: SymmetricGroup(x).degree()), ("alternating", lambda x: AlternatingGroup(x).degree()), ("dihedral", lambda x: DihedralGroup(x).degree()), ("autocorrelation", lambda x: lfsr_autocorrelation([1,0,1], x, 0)), ("KR r", lambda x: K(['A',2,1], x, 1).cardinality()), ("catalan", catalan_number)]:
    for x in W: T(name, lambda: F(x))
for x in W: T("KR s", lambda: K(['A',2,1], 1, x).cardinality())
for x in [1/2, 3/2, 2.5, SR(3/2), AA(3/2), SR(2), None, '2']: T("bernoulli", lambda: bernoulli(x))
# counts of errors: a residue is none, a list stays a list, and a third entry stays
for x in [GF(7)(2), Mod(1, 4), SR(2), 2.0, 2, True, -1, 4, [0, 1], (0, 1), (0, 1, 2), [0, 1, 2], (1, 0), [1], (), (0, 9), (0, Mod(1, 4)), range(2)]:
    T("errors", lambda: channels.StaticErrorRateChannel(V, x).number_errors())
    T("erasures", lambda: channels.ErrorErasureChannel(V, 0, x).number_erasures())
    T("both", lambda: channels.ErrorErasureChannel(V, x, 1).number_errors())
for x in [[0, 1], (0, 1, 2), 2]: T("transmit", lambda: len(channels.StaticErrorRateChannel(V, x).transmit(V([1, 2, 3]))))
for s in ['(1,2)()', '()()', '()', '', '( )', '(1,2)(3)', '(1)(2)', '()(1,2)', '(1,2)()(3,4)', '(1,,2)', '(1,2,)', '(,1)', '(1,2)(2,3)', '(1 2)', '(1,2))', '((1,2)', '(0,1)', '(10,1)']: T(s, lambda: Permutation(s))
# the integer 0 is the zero vector
Z = [0, int(0), False, float(0), 1, QQ(0), GF(3)(0), 0.0, '0', [0]]
for v in [vector(GF(3), [1]), vector(GF(3), [0]), vector(GF(2), [0, 1]), vector(GF(9, 'a'), [1]), vector(Zmod(6), [1]), vector(QuadraticField(2, 'a'), [1]), vector(GF(3), [])]:
    for z in Z: T(v, lambda: [(op(v, z), op(z, v)) for op in (operator.lt, operator.le, operator.gt, operator.ge)])
for a in [(['E',6,1],1), (['E',6,1],6), (['A',2,1],1), (['B',3,1],3), (['C',3,1],3), (['D',4,1],1), (['A',4,2],1), (['D',3,2],2)]: T(a, lambda: K(a[0], a[1], 0).cardinality())
# near the diagonal: S(n, n - d) by second-order Eulerian numbers
for a in [(10^12, 10^12), (10^12, 10^12 - 1), (10^12, 1), (1000, 2), (1, 1), (5, 5)]: T(a, lambda: stirling_number2(*a))
T("S", lambda: [stirling_number2(n, k) for n in range(12) for k in range(n + 1)]); T("c", lambda: [stirling_number1(n, k) for n in range(12) for k in range(n + 1)])
for d in (3, 7, 20): T(d, lambda: [hash(str(stirling_number2(100, 100 - d))) != 0, stirling_number2(100, 100 - d), stirling_number1(100, 100 - d)])
# a complex float is no integer, and a symbolic float that is one counts
key, fill = [GF(2)(1), GF(2)(0), GF(2)(0), GF(2)(1)], [GF(2)(1), GF(2)(1), GF(2)(0), GF(2)(1)]; L = lfsr_sequence(key, fill, 20)
for x in [SR(3 + 2.0*I), SR(CDF(2, 1)), SR(2.0*I), SR(2.0), SR(2.5), SR(0.0)]:
    for name, F in [("fibonacci", fibonacci), ("catalan", catalan_number), ("bernoulli", bernoulli), ("dihedral", lambda x: DihedralGroup(x).degree()), ("symmetric", lambda x: SymmetricGroup(x).degree()), ("KR r", lambda x: K(['A',3,1], x, 1).cardinality()), ("KR s", lambda x: K(['A',2,1], 1, x).cardinality()), ("lfsr", lambda x: lfsr_sequence(key, fill, x)), ("period", lambda x: lfsr_autocorrelation(L, x, 0))]:
        T(name, lambda: F(x))
for x in [SR(2.0), SR(0.0)]: T("shift", lambda: lfsr_autocorrelation(L, 15, x))
