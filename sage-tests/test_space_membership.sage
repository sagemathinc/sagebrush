# Which lists, vectors and numbers are in a space over QQ or GF(7) (Sage mode), as Sage gives them.
V = QQ^2; U = V.subspace([[1, 2]]); G = GF(7)^2; E = QQ^0
for nm, M in (("V", V), ("U", U), ("G", G), ("E", E)):
    for x in ([1, 2], (1, 2), [], vector([1, 2]), vector([1, 1]), vector(QQ, [1/2, 1]), vector([1, 2, 3]), vector(GF(7), [1, 2]), vector(RR, [1, 2]), vector(RR, [1.5, 3]), vector(SR, [1, 2]), 0, 1, "ab", None, 1/2):
        print(nm, repr(x), parent(x), x in M, flush=True)
