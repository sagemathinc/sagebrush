# block_matrix over finite fields and number fields (B38 F8): the entries, shape and parent as Sage 10.10 gives them,
# a refusal as its type and message.  (Subdivision lines are not compared: these matrices print without them.)
def show(l, f):
    try:
        r = f()
        print(l, "|", r.dimensions(), r.list(), "|", r.parent())
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

t = polygen(QQ, 't')
for F in [GF(5), GF(101), GF(9, 'c'), NumberField(t^2 - 2, 'a'), NumberField(t^3 - 2, 'b')]:
    print("--", F)
    g = F.gen() if F.degree() > 1 else F(2)
    A = matrix(F, [[1]]); B = matrix(F, [[2], [3]]); C = matrix(F, [[4, g]]); D = matrix(F, 2, 2, [1, g, 3, 4]); E = matrix(F, 0, 2, [])
    grids = [("[[A]]", [[A]]), ("[[A,C],[B,D]]", [[A, C], [B, D]]), ("[[A,0],[0,D]]", [[A, 0], [0, D]]), ("[[D,1],[1,D]]", [[D, 1], [1, D]]),
             ("[[A,B]]", [[A, B]]), ("[[A],[C]]", [[A], [C]]), ("[[E],[D]]", [[E], [D]]), ("[[D,B]]", [[D, B]]), ("[[A,g],[B,D]]", [[A, g], [B, D]])]
    for name, grid in grids:
        for sd in [False, True]:
            show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
    show("block_matrix(F, [[1,2],[3,4]], subdivide=False)", lambda: block_matrix(F, [[1, 2], [3, 4]], subdivide=False))
    show("block_matrix(F, 2, 2, [A, 0, 0, A], subdivide=False)", lambda: block_matrix(F, 2, 2, [A, 0, 0, A], subdivide=False))
    show("block_matrix(2, 2, [D, D, D, D], subdivide=False)", lambda: block_matrix(2, 2, [D, D, D, D], subdivide=False))
