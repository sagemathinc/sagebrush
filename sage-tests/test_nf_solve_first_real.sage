# the first numerical use of a session's number field: a solve against RDF
K = QuadraticField(2, 'a'); A = matrix(K, [[K.gen()]]); b = vector(RDF, [1])
x = A.solve_right(b); print([round(float(c), 9) for c in x], x.base_ring())
x = A.solve_left(vector(RR, [1])); print([round(float(c), 9) for c in x], x.base_ring())
