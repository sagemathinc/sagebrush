# a consistent system with more equations than unknowns against RDF
K = QuadraticField(2, 'a'); A = matrix(K, [[2, 3], [1, 1], [3, 4]])
x = A.solve_right(vector(RDF, [1, 2, 3])); print([round(float(c), 9) for c in x], x.base_ring())
x = A.transpose().solve_left(vector(RDF, [1, 2, 3])); print([round(float(c), 9) for c in x], x.base_ring())
x = A.solve_right(vector(CC, [1, 2, 3])); print([(round(float(c.real()), 9), abs(c.imag()) < 1e-9) for c in x], x.base_ring())
