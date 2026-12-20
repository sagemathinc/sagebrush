# The ZZ/QQ matrix interfaces of B38 F3-F7: image/row_space/column_space, minpoly, jordan_form, LU and
# hermite_form(transformation=True) over ZZ.  Each row is `label | value | parent` (a refusal `label | type | message`),
# as Sage 10.10 gives it.  Omitted as known parent-model gaps (B22): the parents of dimension()/rank()/degree() (int
# here, Integer in Sage) and LU's P (a sparse matrix in Sage, dense here): their values are printed alone.
def show(l, f):
    try:
        r = f()
        if hasattr(r, "dimensions"):
            print(l, "|", r.dimensions(), r.list(), "|", r.parent())
        else:
            print(l, "|", r, "|", parent(r))
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

def val(l, f):
    try:
        print(l, "|", f())
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

# small dense "random" matrices from a fixed linear congruential sequence (the same in both systems)
seed = [12345]
def rnd(lo, hi):
    seed[0] = (seed[0] * 1103515245 + 12345) % 2147483648
    return lo + (seed[0] >> 8) % (hi - lo + 1)

def rand_rows(r, c, lo=-5, hi=5):
    return [[rnd(lo, hi) for j in range(c)] for i in range(r)]

shapes = [(0, 0, []), (0, 3, []), (3, 0, []), (1, 1, [[5]]), (1, 1, [[0]]), (2, 2, [[1, 2], [0, 0]]), (2, 2, [[2, 4], [6, 8]]),
          (2, 2, [[0, 0], [0, 0]]), (2, 2, [[1, 2], [2, 4]]), (2, 2, [[-2, 3], [4, -6]]), (2, 3, [[2, 4, 6], [3, 5, 7]]),
          (3, 2, [[1, 2], [3, 4], [5, 6]]), (2, 3, [[0, 0, 4], [0, 6, 2]]), (3, 3, [[1, 2, 3], [4, 5, 6], [7, 8, 9]]),
          (3, 3, [[4, 6, 8], [6, 9, 12], [2, 3, 4]]), (3, 1, [[3], [5], [7]]), (1, 3, [[3, 5, 7]]),
          (4, 4, [[2, 1, 0, 0], [0, 2, 0, 0], [0, 0, 3, 0], [0, 0, 0, 3]]), (3, 4, [[1, 2, 3, 4], [2, 4, 6, 8], [0, 1, 0, 1]])]
shapes += [(r, c, rand_rows(r, c)) for r, c in [(2, 2), (3, 3), (4, 4), (2, 4), (4, 2), (3, 4), (4, 3)]]

print("-- F3 image / row_space / column_space")
for R in [ZZ, QQ]:
    for r, c, L in shapes:
        A = matrix(R, r, c, L)
        lab = "%s %s" % (R, L if L else (r, c))
        show("image %s basis_matrix" % lab, lambda: A.image().basis_matrix())
        val("image %s repr" % lab, lambda: repr(A.image()).replace("\n", "\\n"))
        val("image %s dimension rank degree" % lab, lambda: (A.image().dimension(), A.image().rank(), A.image().degree()))
        val("image %s base_ring" % lab, lambda: A.image().base_ring())
        val("row_space %s == image" % lab, lambda: repr(A.row_space()) == repr(A.image()))
        show("column_space %s basis_matrix" % lab, lambda: A.column_space().basis_matrix())

print("-- F4 minpoly")
sq = [[], [[5]], [[2, 0], [0, 2]], [[1, 2], [3, 4]], [[2, 1], [0, 2]], [[0, 0], [0, 0]], [[1, 1, 0], [0, 1, 0], [0, 0, 1]],
      [[0, 1, 0], [0, 0, 1], [0, 0, 0]], [[2, 1, 0, 0], [0, 2, 0, 0], [0, 0, 3, 0], [0, 0, 0, 3]],
      [[0, -1, 0, 0], [1, 0, 0, 0], [0, 0, 0, -1], [0, 0, 1, 0]], [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
      [[3, 1, 0, 0], [0, 3, 1, 0], [0, 0, 3, 0], [0, 0, 0, 3]]]
sq += [rand_rows(n, n, -3, 3) for n in [2, 3, 4]]
for R in [ZZ, QQ]:
    for L in sq:
        A = matrix(R, len(L), len(L), L)
        show("minpoly %s %s" % (R, L), lambda: A.minpoly())
        show("minpoly %s %s var=y" % (R, L), lambda: A.minpoly('y'))
        show("minimal_polynomial %s %s var=t" % (R, L), lambda: A.minimal_polynomial(var='t'))
        val("minpoly %s %s divides charpoly" % (R, L), lambda: A.charpoly() % A.minpoly() == 0)
    show("minpoly %s nonsquare" % R, lambda: matrix(R, 2, 3, range(6)).minpoly())
show("minpoly QQ [[1/2,1],[0,1/2]]", lambda: matrix(QQ, [[1/2, 1], [0, 1/2]]).minpoly())
show("minpoly QQ [[1/3,0],[0,1/3]]", lambda: matrix(QQ, [[1/3, 0], [0, 1/3]]).minpoly())

print("-- F5 jordan_form")
jor = [[], [[5]], [[0]], [[2, 1], [0, 2]], [[2, 0], [0, 2]], [[2, 0], [0, 3]], [[3, 0], [0, 2]], [[-1, 0], [0, 3]],
       [[1, 1], [-1, 3]], [[0, 0], [0, 0]], [[1, 2], [0, 0]], [[1, 1, 0], [0, 1, 0], [0, 0, 2]], [[2, 0, 0], [0, 1, 1], [0, 0, 1]],
       [[0, 1, 0], [0, 0, 1], [0, 0, 0]], [[4, 1, 0], [0, 4, 0], [0, 0, 4]], [[1, 0, 0], [0, 4, 1], [0, 0, 4]],
       [[2, 1, 1], [0, 2, 1], [0, 0, 2]], [[1, 2, 3], [0, 2, 0], [0, 0, 3]], [[1, 1, 1], [0, 1, 1], [0, 0, 2]],
       [[2, 1, 0, 0], [0, 2, 0, 0], [0, 0, 2, 1], [0, 0, 0, 2]], [[3, 1, 0, 0], [0, 3, 1, 0], [0, 0, 3, 0], [0, 0, 0, 3]],
       [[1, 1, 0, 0], [0, 1, 0, 0], [0, 0, 2, 0], [0, 0, 0, 1]], [[0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [0, 0, 0, 0]],
       [[5, 4, 2, 1], [0, 1, -1, -1], [-1, -1, 3, 0], [1, 1, -1, 2]], [[2, -1, 1], [0, 3, -1], [2, 1, 3]],
       [[1, 2], [3, 4]], [[0, -1], [1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]]]
for R in [ZZ, QQ]:
    for L in jor:
        A = matrix(R, len(L), len(L), L)
        lab = "%s %s" % (R, L)
        try:
            J = A.jordan_form()
            print("jordan_form", lab, "|", J.list(), J.subdivisions(), "|", J.parent())
            Js = A.jordan_form(subdivide=False)
            print("jordan_form subdivide=False", lab, "|", Js.list(), Js.subdivisions(), "|", Js.parent())
            J, P = A.jordan_form(transformation=True)
            print("jordan_form transformation", lab, "|", J.list(), J.subdivisions(), P.list(), A * P == P * J, "|", P.parent())
        except Exception as e:
            print("jordan_form", lab, "|", type(e).__name__, "|", e)
    show("jordan_form %s nonsquare" % R, lambda: matrix(R, 2, 3, range(6)).jordan_form())
show("jordan_form QQ [[1/2,1],[0,1/2]]", lambda: matrix(QQ, [[1/2, 1], [0, 1/2]]).jordan_form())
show("jordan_form ZZ base_ring=QQ", lambda: matrix(ZZ, [[2, 1], [0, 2]]).jordan_form(base_ring=QQ))
val("jordan_form repr", lambda: repr(matrix(QQ, [[1, 1, 0], [0, 1, 0], [0, 0, 2]]).jordan_form()).replace("\n", "\\n"))

print("-- F6 LU")
lus = [[[0, 1], [1, 0]], [[1, 2], [3, 4]], [[2, 4], [6, 8]], [[1, 2], [2, 4]], [[0, 0], [0, 0]], [[1, 2, 3], [4, 5, 6]],
       [[1, 2], [3, 4], [5, 6]], [[0, 0, 1], [0, 2, 0], [3, 0, 0]], [[1, 0], [0, 0], [0, 1]], [[0, 1, 2], [0, 2, 4], [1, 1, 1]],
       [[1, 2], [-1, 3]], [[0, 1, 2], [2, 1, 0], [-2, 5, 5]], [[0]], [[3]]]
lus += [rand_rows(r, c) for r, c in [(3, 3), (4, 4), (2, 4), (4, 3)]]
for R in [ZZ, QQ]:
    for L in lus:
        A = matrix(R, L)
        for kw in [{}, {"pivot": "partial"}, {"pivot": "nonzero"}, {"pivot": "nonzero", "format": "plu"}]:
            lab = "LU %s %s %s" % (R, L, sorted(kw.items()))
            try:
                P, Lm, U = A.LU(**kw)
                print(lab, "|", P.list(), Lm.list(), U.list(), P * Lm * U == A, "|", Lm.parent(), "|", U.parent())
            except Exception as e:
                print(lab, "|", type(e).__name__, "|", e)
        for kw in [{"format": "compact"}, {"pivot": "nonzero", "format": "compact"}]:
            val("LU %s %s %s" % (R, L, sorted(kw.items())), lambda: (A.LU(**kw)[0], A.LU(**kw)[1].list(), A.LU(**kw)[1].parent()))
    for r, c in [(0, 0), (0, 3), (2, 0)]:
        A = matrix(R, r, c, [])
        P, Lm, U = A.LU()
        print("LU %s %dx%d" % (R, r, c), "|", P.list(), Lm.list(), U.dimensions(), P * Lm * U == A, "|", U.parent())
    val("LU %s pivot=full" % R, lambda: matrix(R, [[1]]).LU(pivot='full'))
    val("LU %s format=x" % R, lambda: matrix(R, [[1]]).LU(format='x'))
    val("LU %s both bad" % R, lambda: matrix(R, [[1]]).LU(pivot='x', format='y'))

print("-- F7 hermite_form(transformation=True) over ZZ")
her = [[[2, 4], [6, 8]], [[1, 2], [2, 4]], [[1, 2], [3, 4], [5, 6]], [[0, 0], [0, 0]], [[0, 0], [1, 2]], [[2, 3], [4, 6], [1, 1]],
       [[1, 2, 3], [4, 5, 6], [7, 8, 9]], [[-1, -2], [3, 4]], [[3], [5], [7]], [[2], [0], [4]], [[0, 0], [0, 0], [0, 0]],
       [[6, 4], [9, 6]], [[1, 1], [1, 1], [1, 1]], [[4, 6, 8], [6, 9, 12], [2, 3, 4]], [[0, 2], [0, 3], [1, 0]],
       [[4], [6]], [[6], [4]], [[-4], [6]], [[4], [-6]], [[0], [2], [3]], [[0], [1], [0]], [[0], [0], [-2], [-2], [0]],
       [[0], [1], [2], [3]], [[0], [3], [2], [1]], [[2], [0], [3], [0]], [[1, 2], [2, 4], [3, 6]], [[3, 6], [1, 2], [2, 4]],
       [[3, 1, 4, 1], [-6, -2, -8, -2], [-12, -4, -16, -4]], [[1, 2, 3], [4, 5, 6]], [[2, 4, 6], [3, 5, 7]], [[5]], [[-3]]]
her += [rand_rows(r, c, -9, 9) for r, c in [(2, 2), (3, 3), (4, 4), (2, 3), (3, 4), (2, 4)]]
her += [rand_rows(r, 1, -30, 30) for r in [2, 3, 4, 5]]
her += [[[x * y for y in rand_rows(1, c)[0]] for x in rand_rows(1, r)[0]] for r, c in [(3, 2), (4, 3), (3, 3)]]
for L in her:
    A = matrix(ZZ, L)
    lab = "hermite_form(transformation=True) %s" % L
    try:
        H, U = A.hermite_form(transformation=True)
        print(lab, "|", H.list(), U.list(), U * A == H, abs(U.det()), "|", U.parent())
    except Exception as e:
        print(lab, "|", type(e).__name__, "|", e)
# Tall matrices of full column rank with two or more columns: Sage's U is not inferred (sagebrush's is another
# unimodular transformation), so only H and the properties of U are printed.
tall = [[[2, 3], [4, 6], [1, 1]], [[1, 2], [-1, 0], [-1, 1]], [[66, -88], [-82, 37], [-76, -7]]]
tall += [rand_rows(r, c, -9, 9) for r, c in [(3, 2), (4, 2), (4, 3), (5, 3)]]
for L in tall:
    A = matrix(ZZ, L)
    if A.rank() < A.ncols():
        continue
    H, U = A.hermite_form(transformation=True)
    print("hermite_form(transformation=True) tall %s" % L, "|", H.list(), U * A == H, abs(U.det()), "|", U.parent())
for r, c in [(0, 0), (0, 3), (3, 0)]:
    H, U = matrix(ZZ, r, c, []).hermite_form(transformation=True)
    print("hermite_form(transformation=True) %dx%d" % (r, c), "|", H.dimensions(), U.list(), "|", U.parent())
show("hermite_form QQ transformation", lambda: matrix(QQ, [[1, 2], [2, 4]]).hermite_form(transformation=True)[1])
