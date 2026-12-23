# an imaginary quadratic field against RDF, as the session's first solve
K = QuadraticField(-1, 'i'); A = matrix(K, [[K.gen()]]); b = vector(RDF, [1])
print(A.solve_right(b), A.solve_right(b).base_ring())
print(A.solve_left(b), A.solve_right(matrix(RDF, [[1, 2]])), A.solve_left(matrix(RR, [[1], [2]])).base_ring())
C = CyclotomicField(3); z = C.gen(); M = matrix(C, [[1, z], [z, 3]])
for F in (RDF, CDF, RR, CC, RealField(40), ComplexField(70)):
    for c in (vector(F, [1, 2]), vector(F, [0.5, F(2).sqrt()]), matrix(F, [[1, 2], [3, 4.5]])):
        x = M.solve_right(c); y = M.solve_left(c)
        print(x.base_ring(), y.base_ring(), max(abs(CC(e)) for e in (M*x - c).list()) < 1e-10, max(abs(CC(e)) for e in (y*M - c).list()) < 1e-10)
