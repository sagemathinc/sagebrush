# Residues of characteristic 2 with matrices over QQ, where Sage 10.10 has a ZeroDivisionError: every line is a
# recorded deviation (test_residue_scalars_better.deviations.md)
a = GF(4, 'a').gen(); b = GF(8, 'b').gen()
for c in (GF(2)(1), GF(2)(0), Zmod(2)(1), a, b):
    for m in (matrix(QQ, [[1/3]]), matrix(QQ, [[2]]), matrix(QQ, [[1/3, 2], [5, 3/7]])):
        r = m*c
        print(r.list(), r.base_ring(), r == c*m, r.rows() == [v*c for v in m.rows()], c == 0 or (m/c)*c == m*(c/c))
