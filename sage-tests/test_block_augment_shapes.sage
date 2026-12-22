# block_matrix refuses blocks of mismatched heights or widths instead of truncating them (B38 F1), and a matrix
# with no rows augmented by an empty vector gains its column (B38 F2): each row as Sage 10.10 prints it, a
# refusal as its type and message.
def show(l, f):
    try:
        r = f()
        if hasattr(r, "dimensions"):
            print(l, "|", r.dimensions(), r.list(), "|", r.parent())
        else:
            print(l, "|", r, "|", parent(r))
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for R in [ZZ, QQ]:
    A = matrix(R, [[1]]); B = matrix(R, [[2], [3]]); C = matrix(R, [[4, 5]]); D = matrix(R, 2, 2, [1, 2, 3, 4])
    E = matrix(R, 0, 2, []); F = matrix(R, 2, 0, []); G = matrix(R, 3, 3, range(9)); H = matrix(R, 1, 3, [7, 8, 9])
    grids = [("[[A,B]]", [[A, B]]), ("[[B,A]]", [[B, A]]), ("[[A],[C]]", [[A], [C]]), ("[[A,C],[B,D]]", [[A, C], [B, D]]),
             ("[[A,B],[C,D]]", [[A, B], [C, D]]), ("[[E,A]]", [[E, A]]), ("[[F,B]]", [[F, B]]), ("[[F,A]]", [[F, A]]),
             ("[[D,B]]", [[D, B]]), ("[[A,B,C]]", [[A, B, C]]), ("[[A],[B]]", [[A], [B]]), ("[[C],[D]]", [[C], [D]]),
             ("[[B],[C]]", [[B], [C]]), ("[[A,C],[C,A]]", [[A, C], [C, A]]), ("[[B,D],[C,A]]", [[B, D], [C, A]]),
             ("[[A,0],[0,D]]", [[A, 0], [0, D]]), ("[[A,0],[B,D]]", [[A, 0], [B, D]]), ("[[G,B]]", [[G, B]]), ("[[H],[G]]", [[H], [G]]),
             ("[[D,D],[G]]", [[D, D], [G]])]
    print("--", R)
    for name, g in grids:
        for sd in [False, True]:
            show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(g, subdivide=sd))
    show("block_matrix(2,2,[A,B,C,D])", lambda: block_matrix(2, 2, [A, B, C, D]))
    show("block_matrix(1,2,[A,B])", lambda: block_matrix(1, 2, [A, B]))

for R in [ZZ, QQ, GF(5), GF(9, 'c')]:
    print("--", R)
    for r, c in [(0, 3), (0, 0), (0, 1), (2, 3), (1, 0)]:
        M = matrix(R, r, c, [R(i) for i in range(r * c)])
        v = vector(R, [R(1)] * r)
        show("matrix(%d,%d).augment(vector of %d)" % (r, c, r), lambda: M.augment(v))
        show("matrix(%d,%d).augment(vector of %d).right_kernel().dimension()" % (r, c, r), lambda: M.augment(v).right_kernel().dimension())
        show("matrix(%d,%d).augment(matrix(%d,1))" % (r, c, r), lambda: M.augment(matrix(R, r, 1, [R(1)] * r)))
        show("matrix(%d,%d).augment(matrix(%d,2))" % (r, c, r), lambda: M.augment(matrix(R, r, 2, [R(1)] * (2 * r))))
