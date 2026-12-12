# Codex's narrow check of #9918: GRS multipliers given as a generator, rank-metric vector form relative to
# the matrix's field, and Zmod vectors in GF(4)^n
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
GRS = codes.GeneralizedReedSolomonCode
F = GF(5)
show("3 generator multipliers", lambda: GRS([F(0), F(1)], 1, (F(i) for i in [1, 2])).column_multipliers())
show("3 list multipliers", lambda: GRS([F(0), F(1)], 1, [F(1), F(2)]).column_multipliers())
R16 = codes.LinearRankMetricCode(matrix(GF(16), [[1, 0]]))
show("8 GF(4) 2 rows", lambda: R16.vector_form_of_matrix(matrix(GF(4), [[0, 1], [1, 0]])))
show("8 GF(4) 4 rows", lambda: R16.vector_form_of_matrix(matrix(GF(4), [[0, 1], [1, 0], [0, 1], [1, 0]])))
show("8 GF(2) 4 rows", lambda: R16.vector_form_of_matrix(matrix(GF(2), [[0, 1], [1, 0], [0, 1], [1, 0]])))
show("8 GF(2) 2 rows", lambda: R16.vector_form_of_matrix(matrix(GF(2), [[0, 1], [1, 0]])))
V = VectorSpace(GF(4, 'a'), 2)
show("11 Zmod2 in", lambda: vector(Zmod(2), [0, 1]) in V)
show("11 Zmod4 in", lambda: vector(Zmod(4), [0, 1]) in V)
show("11 Zmod3 in", lambda: vector(Zmod(3), [0, 1]) in V)
show("11 Zmod6 in", lambda: vector(Zmod(6), [0, 1]) in V)
