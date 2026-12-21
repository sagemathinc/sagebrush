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

# Blocks over different fields: Sage finds no common parent; an explicit field converts every block into it.
print("-- mixed fields")
A5 = matrix(GF(5), 2, [1, 2, 3, 4]); A7 = matrix(GF(7), 2, [1, 2, 3, 4])
show("block_matrix([[A5, A7]])", lambda: block_matrix([[A5, A7]]))
show("block_matrix([[A7, A5]])", lambda: block_matrix([[A7, A5]]))
show("block_matrix(2, 2, [A5, A7, A5, A5])", lambda: block_matrix(2, 2, [A5, A7, A5, A5]))
show("block_matrix([[A5], [A7]], subdivide=False)", lambda: block_matrix([[A5], [A7]], subdivide=False))
show("block_matrix(GF(7), [[A5, A5]])", lambda: block_matrix(GF(7), [[A5, A5]]))
show("block_matrix(GF(7), [[A5, 1]])", lambda: block_matrix(GF(7), [[A5, 1]]))
show("block_matrix(GF(25), [[A5, 1]])", lambda: block_matrix(GF(25, 'z'), [[A5, 1]]))
show("block_matrix(GF(5), [[A5, A7]])", lambda: block_matrix(GF(5), [[A5, A7]]))

# A block row or column with no matrix: a nonzero scalar's block is square, so it takes its size across from a known one.
print("-- scalar-only rows and columns")
K = NumberField(t^2 - 2, 'a'); AK = matrix(K, 2, [1, K.gen(), 0, 1]); Z = matrix(ZZ, 2, [1, 2, 3, 4])
show("block_matrix([[A5, 7]])", lambda: block_matrix([[A5, 7]]))
show("block_matrix([[AK, 1/3]])", lambda: block_matrix([[AK, 1/3]]))
show("block_matrix([[A5, 1], [1, 0]])", lambda: block_matrix([[A5, 1], [1, 0]]))
show("block_matrix([[Z, 1], [1, 0]])", lambda: block_matrix([[Z, 1], [1, 0]]))
show("block_matrix([[Z, 1], [1, 0]], subdivide=False)", lambda: block_matrix([[Z, 1], [1, 0]], subdivide=False))
show("block_matrix([[Z, 0]])", lambda: block_matrix([[Z, 0]]))
show("block_matrix([[Z, 0], [0, 1]])", lambda: block_matrix([[Z, 0], [0, 1]]))
show("block_matrix([[Z, 2, 0], [0, 0, 3]])", lambda: block_matrix([[Z, 2, 0], [0, 0, 3]]))
for name, grid in [("[[1,2],[3,4]]", [[1, 2], [3, 4]]), ("[[Z],[0]]", [[Z], [0]]), ("[[1,1],[1,Z]]", [[1, 1], [1, Z]]), ("[[0,1],[1,Z]]", [[0, 1], [1, Z]]), ("[[2]]", [[2]])]:
    for sd in [True, False]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))

# Sizing by block rows and columns first; without subdivisions, a failure there builds each block row by itself
# ([[A, 1], [1, 1]] with A 1 x 3: the bottom row is two 2 x 2 identities, 3 x 4).
print("-- sizing, then block rows by themselves")
A = matrix(ZZ, [[1, 2, 3]]); B1 = matrix(ZZ, [[7]]); Z3 = matrix(ZZ, 3, 3, range(9)); W = matrix(ZZ, 2, 3, range(6))
grids = [("[[A,1],[1,1]]", [[A, 1], [1, 1]]), ("[[A,1],[1,0]]", [[A, 1], [1, 0]]), ("[[A,1],[0,1]]", [[A, 1], [0, 1]]),
         ("[[A,0],[1,1]]", [[A, 0], [1, 1]]), ("[[A,B1],[1,1]]", [[A, B1], [1, 1]]), ("[[A,1],[2,0]]", [[A, 1], [2, 0]]),
         ("[[Z,1],[0,1]]", [[Z, 1], [0, 1]]), ("[[Z,1],[0,0]]", [[Z, 1], [0, 0]]), ("[[Z],[1]]", [[Z], [1]]), ("[[A],[1]]", [[A], [1]]),
         ("[[A,1],[1,1],[1,1]]", [[A, 1], [1, 1], [1, 1]]), ("[[Z3,1],[1,1]]", [[Z3, 1], [1, 1]]), ("[[W,1],[1,1]]", [[W, 1], [1, 1]]),
         ("[[W,1],[1,0]]", [[W, 1], [1, 0]]), ("[[1,A],[1,1]]", [[1, A], [1, 1]]), ("[[1,1],[A,1]]", [[1, 1], [A, 1]]),
         ("[[1,0],[A,1]]", [[1, 0], [A, 1]]), ("[[A,1],[1,2]]", [[A, 1], [1, 2]]), ("[[Z,0],[1,1]]", [[Z, 0], [1, 1]]),
         ("[[A,1,1],[1,1,1]]", [[A, 1, 1], [1, 1, 1]]), ("[[A,0],[0,Z]]", [[A, 0], [0, Z]])]
for name, grid in grids:
    for sd in [False, True]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
AQ = matrix(QQ, [[1, 2, 3]]); A5r = matrix(GF(5), [[1, 2, 3]])
for name, grid in [("[[AQ,1],[1,1]]", [[AQ, 1], [1, 1]]), ("[[A5r,1],[1,1]]", [[A5r, 1], [1, 1]]), ("[[A5r,1],[1,0]]", [[A5r, 1], [1, 0]])]:
    for sd in [False, True]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
# (#18706's grid: a nonzero scalar block that would be 2 x 3)
A2 = matrix(ZZ, 2, [1, 2, 3, 4]); B2 = matrix(ZZ, 1, 2, [5, 6]); C3 = matrix(ZZ, 1, 3, [7, 8, 9])
for sd in [False, True]:
    show("block_matrix([[A2,1],[B2,C3]], subdivide=%s)" % sd, lambda: block_matrix([[A2, 1], [B2, C3]], subdivide=sd))

# A matrix block that disagrees with its block column or row is refused before sizes are inferred (with subdivisions);
# without them each block row is built by itself, from the inferred sizes when there are any.
print("-- matrix blocks checked first; rows built by themselves")
A22 = matrix(QQ, 2, 2); A13 = matrix(QQ, 1, 3); A12 = matrix(QQ, 1, 2); A21 = matrix(QQ, 2, 1)
for name, grid in [("[[A22,0],[A13,0]]", [[A22, 0], [A13, 0]]), ("[[A22,0],[A22,0]]", [[A22, 0], [A22, 0]]), ("[[A22,1],[A13,0]]", [[A22, 1], [A13, 0]]),
                   ("[[A22,A12],[0,0]]", [[A22, A12], [0, 0]]), ("[[A22,A13],[0,0]]", [[A22, A13], [0, 0]]), ("[[A22,0],[A12,A13]]", [[A22, 0], [A12, A13]]),
                   ("[[A22,A21],[A13,0]]", [[A22, A21], [A13, 0]]), ("[[A22,0],[0,A13],[A12,0]]", [[A22, 0], [0, A13], [A12, 0]]), ("[[0,A22],[0,A13]]", [[0, A22], [0, A13]])]:
    for sd in [True, False]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
A11 = matrix(QQ, 1, 1)
for name, grid in [("[[A22,0],[1,A13]]", [[A22, 0], [1, A13]]), ("[[A22,0],[2,A12]]", [[A22, 0], [2, A12]]), ("[[A22,0,0],[A11,0,A12]]", [[A22, 0, 0], [A11, 0, A12]]),
                   ("[[A22,0],[1,1],[A12,A13]]", [[A22, 0], [1, 1], [A12, A13]]), ("[[A22,1],[0,A13]]", [[A22, 1], [0, A13]]), ("[[A21,0],[A13,0]]", [[A21, 0], [A13, 0]]),
                   ("[[A22,0,0],[A11,A12,A13]]", [[A22, 0, 0], [A11, A12, A13]]), ("[[A22,0,0],[A12,A12,A12]]", [[A22, 0, 0], [A12, A12, A12]]),
                   ("[[A22,0],[A13,A12]]", [[A22, 0], [A13, A12]]), ("[[A22,A21],[A13,A11]]", [[A22, A21], [A13, A11]]), ("[[A22,0],[A13,A11]]", [[A22, 0], [A13, A11]]),
                   ("[[A22,1,0],[A12,A12,A12]]", [[A22, 1, 0], [A12, A12, A12]])]:
    for sd in [True, False]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
# (a nonzero scalar's block that is not square: Sage reports a height when its block row has a matrix and a matrix
# sits above it in its block column, else a width)
for name, grid in [("[[1,A13],[A22,0]]", [[1, A13], [A22, 0]]), ("[[A22,0],[1,A12]]", [[A22, 0], [1, A12]]),
                   ("[[A22,0],[1,0],[0,A13]]", [[A22, 0], [1, 0], [0, A13]])]:
    for sd in [True, False]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))

# Zero blocks between matrices: placed by their block columns when the grid sizes by columns, else (each block row
# by itself) only side by side; zeros apart in such a row are refused, as in Sage.
print("-- zero blocks between matrices")
for R in [ZZ, QQ, GF(5)]:
    D1 = matrix(R, [[2]])
    for sd in [False, True]:
        show("block_matrix(diag over %s, subdivide=%s)" % (R, sd), lambda: block_matrix([[D1, 0, 0], [0, D1, 0], [0, 0, D1]], subdivide=sd))
Z1 = matrix(ZZ, [[2]]); B12 = matrix(ZZ, [[7, 8]]); Z22 = matrix(ZZ, 2, [1, 2, 3, 4]); Z13 = matrix(ZZ, [[1, 2, 3]]); Z12 = matrix(ZZ, [[1, 2]]); Z11 = matrix(ZZ, [[5]])
for name, grid in [("[[A,0],[B,0],[0,A]]", [[Z1, 0], [B12, 0], [0, Z1]]), ("[[A12,0,A11,0],[1,A13,A11,A11]]", [[Z12, 0, Z11, 0], [1, Z13, Z11, Z11]]),
                   ("[[0,A11,0],[A13,A12,A11]]", [[0, Z11, 0], [Z13, Z12, Z11]]), ("[[A22,0,0],[A11,A12,A13]]", [[Z22, 0, 0], [Z11, Z12, Z13]]),
                   ("[[A,0,A],[0,A,0]]", [[Z1, 0, Z1], [0, Z1, 0]]), ("[[0,A,0],[A,0,A]]", [[0, Z1, 0], [Z1, 0, Z1]])]:
    for sd in [False, True]:
        show("block_matrix(%s, subdivide=%s)" % (name, sd), lambda: block_matrix(grid, subdivide=sd))
# (rows of different lengths: zeros side by side fill the rest, zeros apart are refused)
R1 = matrix(ZZ, [[1]]); R12 = matrix(ZZ, [[2, 3]]); R14 = matrix(ZZ, [[4, 5, 6, 7]])
for name, grid in [("[[A,B],[A,0,0]]", [[R1, R12], [R1, 0, 0]]), ("[[A,B],[0,A,0]]", [[R1, R12], [0, R1, 0]]), ("[[A,B],[0,0,A]]", [[R1, R12], [0, 0, R1]]),
                   ("[[A,0,A,0],[D]]", [[R1, 0, R1, 0], [R14]]), ("[[A,0,0],[D]]", [[R1, 0, 0], [R14]]), ("[[0,0,A],[D]]", [[0, 0, R1], [R14]]),
                   ("[[B,0,0,0],[D]]", [[R12, 0, 0, 0], [R14]])]:
    show("block_matrix(%s, subdivide=False)" % name, lambda: block_matrix(grid, subdivide=False))

# Integer and rational matrix blocks among field blocks (TESTS item 3 of #2622): an explicit field converts them into
# it, and without one their parents join the fields' one as Sage's coercion does (ZZ into every field, QQ into a number
# field, never into a finite field); blocks whose parents have none in common are refused, naming the parent found so
# far and the block that does not fit.  (Sage gives a rational block converted into GF(5) the parent of its integers
# modulo 5 rather than GF(5): that row is not here.)
print("-- integer and rational blocks among field blocks")
K2 = NumberField(t^2 + 1, 'i'); i2 = K2.gen()
M1 = matrix(ZZ, [[2]]); M8 = matrix(ZZ, [[8]]); M22 = matrix(ZZ, [[2, 7], [3, 4]]); Q1 = matrix(QQ, [[1/2]]); Q5 = matrix(QQ, [[1/5]])
G1 = matrix(GF(5), [[2]]); G7 = matrix(GF(7), [[3]]); KA = matrix(K2, [[i2]]); KB = matrix(K2, [[i2, 1], [0, i2]]); M2 = matrix(ZZ, [[1], [2]])
for name, f in [("block_matrix(GF(5), [[M1]])", lambda: block_matrix(GF(5), [[M1]], subdivide=False)),
                ("block_matrix(GF(5), [[M22, 1]])", lambda: block_matrix(GF(5), [[M22, 1]], subdivide=False)),
                ("block_matrix(GF(5), [[Q5]])", lambda: block_matrix(GF(5), [[Q5]], subdivide=False)),
                ("block_matrix(Zmod(6), [[M8 - 1]])", lambda: block_matrix(Zmod(6), [[M8 - 1]], subdivide=False)),
                ("block_matrix(K2, [[Q1, KA]])", lambda: block_matrix(K2, [[Q1, KA]], subdivide=False)),
                ("block_matrix([[G1, M8]])", lambda: block_matrix([[G1, M8]], subdivide=False)),
                ("block_matrix([[M8, G1]])", lambda: block_matrix([[M8, G1]], subdivide=False)),
                ("block_matrix([[G1, M8], [3, 0]])", lambda: block_matrix([[G1, M8], [3, 0]], subdivide=False)),
                ("block_matrix([[Q1, KA]])", lambda: block_matrix([[Q1, KA]], subdivide=False)),
                ("block_matrix([[KB, M2]])", lambda: block_matrix([[KB, M2]], subdivide=False)),
                ("block_matrix([[G1, Q1]])", lambda: block_matrix([[G1, Q1]], subdivide=False)),
                ("block_matrix([[Q1, G1]])", lambda: block_matrix([[Q1, G1]], subdivide=False)),
                ("block_matrix([[M1, G7, G1]])", lambda: block_matrix([[M1, G7, G1]], subdivide=False)),
                ("block_matrix([[G1, M1, Q1]])", lambda: block_matrix([[G1, M1, Q1]], subdivide=False))]:
    show(name, f)

# Scalars take part in finding the common parent; fields with one in common (GF(p) and Z/pZ into GF(p^k), QQ into AA,
# AA into QQbar) join, the rest are refused; a denominator that is not a unit is refused with Sage's error for that
# ring.
print("-- common parents with scalars, field extensions and denominators")
Z = matrix(ZZ, [[-13]]); G = matrix(GF(5), [[3]]); E = GF(25, 'b'); Eb = matrix(E, [[E.gen()]])
K3 = NumberField(t^2 + 1, 'j'); j3 = K3.gen()
for name, f in [("block_matrix([[Z, G, 1/2]])", lambda: block_matrix([[Z, G, 1/2]], subdivide=False)),
                ("block_matrix([[Z, G, GF(7)(3)]])", lambda: block_matrix([[Z, G, GF(7)(3)]], subdivide=False)),
                ("block_matrix([[Z, G, E(1)]])", lambda: block_matrix([[Z, G, E(1)]], subdivide=False)),
                ("block_matrix([[Z, GF(5)(3)]])", lambda: block_matrix([[Z, GF(5)(3)]], subdivide=False)),
                ("block_matrix([[G, 2]])", lambda: block_matrix([[G, 2]], subdivide=False)),
                ("block_matrix([[Q1, E(1)]])", lambda: block_matrix([[Q1, E(1)]], subdivide=False)),
                ("block_matrix([[Z, G, Eb]])", lambda: block_matrix([[Z, G, Eb]], subdivide=False)),
                ("block_matrix([[Eb, G]])", lambda: block_matrix([[Eb, G]], subdivide=False)),
                ("block_matrix([[G, GF(125) block]])", lambda: block_matrix([[G, matrix(GF(125, 'c'), [[1]])]], subdivide=False)),
                ("block_matrix([[GF(25) block, GF(125) block]])", lambda: block_matrix([[matrix(E, [[1]]), matrix(GF(125, 'c'), [[1]])]], subdivide=False)),
                ("block_matrix([[GF(25) block, GF(625) block]])", lambda: block_matrix([[matrix(E, [[1]]), matrix(GF(625, 'd'), [[1]])]], subdivide=False)),
                ("block_matrix([[Zmod(5) block, GF(25) block]])", lambda: block_matrix([[matrix(Zmod(5), [[1]]), matrix(E, [[1]])]], subdivide=False)),
                ("block_matrix([[Zmod(5) block, G]])", lambda: block_matrix([[matrix(Zmod(5), [[1]]), G]], subdivide=False)),
                ("block_matrix([[QQ, AA, QQbar blocks]])", lambda: block_matrix([[Q1, matrix(AA, [[1]]), matrix(QQbar, [[1]])]], subdivide=False)),
                ("block_matrix([[QQbar, AA blocks]])", lambda: block_matrix([[matrix(QQbar, [[1]]), matrix(AA, [[1]])]], subdivide=False)),
                ("block_matrix([[K3 block, QQbar block]])", lambda: block_matrix([[matrix(K3, [[j3]]), matrix(QQbar, [[1]])]], subdivide=False)),
                ("block_matrix([[K3 block, AA block]])", lambda: block_matrix([[matrix(K3, [[j3]]), matrix(AA, [[1]])]], subdivide=False)),
                ("block_matrix([[Z, K3 block, j3]])", lambda: block_matrix([[Z, matrix(K3, [[j3]]), j3]], subdivide=False)),
                ("block_matrix([[G, RDF block]])", lambda: block_matrix([[G, matrix(RDF, [[2]])]], subdivide=False))]:
    show(name, f)
for R, d in [(GF(9, 'a'), 3), (Zmod(6), 2), (GF(65521), 65521), (GF(94906249), 94906249), (GF(94906297), 94906297), (GF(2147483647), 2147483647), (Zmod(10^12), 10^12)]:
    show("block_matrix(%s, [[matrix(QQ, [[1/%d]])]])" % (R, d), lambda: block_matrix(R, [[matrix(QQ, [[1/d]])]], subdivide=False))
# (a Python float or complex beside field blocks: Sage's parents for them, RDF and CDF, join no finite field)
for name, f in [("block_matrix([[Z, GF(5)(2), float(2)]])", lambda: block_matrix([[Z, GF(5)(2), float(2)]], subdivide=False)),
                ("block_matrix([[G, float(2)]])", lambda: block_matrix([[G, float(2)]], subdivide=False)),
                ("block_matrix([[G, complex(2)]])", lambda: block_matrix([[G, complex(2)]], subdivide=False)),
                ("block_matrix([[G, int(2)]])", lambda: block_matrix([[G, int(2)]], subdivide=False))]:
    show(name, f)
# (a Python float or complex beside floating-point blocks keeps master's path: the blocks' field, as in Sage; with a
# finite field and a symbolic entry, Sage's positive-characteristic refusal, #19238)
for name, f in [("block_matrix([[matrix(RR, [[1]]), float(2)]])", lambda: block_matrix([[matrix(RR, [[1]]), float(2)]], subdivide=False)),
                ("block_matrix([[matrix(RDF, [[1]]), float(2)]])", lambda: block_matrix([[matrix(RDF, [[1]]), float(2)]], subdivide=False)),
                ("block_matrix([[matrix(CDF, [[1]]), complex(2)]])", lambda: block_matrix([[matrix(CDF, [[1]]), complex(2)]], subdivide=False)),
                ("block_matrix([[matrix(CC, [[1]]), complex(2)]])", lambda: block_matrix([[matrix(CC, [[1]]), complex(2)]], subdivide=False)),
                ("block_matrix([[float(2), SR.var('x'), G]])", lambda: block_matrix([[float(2), SR.var('x'), G]], subdivide=False))]:
    show(name, f)
# (one floating-point field, its entry first, with integers or rationals besides: that field, as in Sage)
for name, f in [("block_matrix([[matrix(RealField(10), [[1]]), float(1.0001)]])", lambda: block_matrix([[matrix(RealField(10), [[1]]), float(1.0001)]], subdivide=False)),
                ("block_matrix([[matrix(CDF, [[1]]), float(2.5)]])", lambda: block_matrix([[matrix(CDF, [[1]]), float(2.5)]], subdivide=False)),
                ("block_matrix([[matrix(RR, [[1]]), 3, 1/2, float(2.5)]])", lambda: block_matrix([[matrix(RR, [[1]]), 3, 1/2, float(2.5)]], subdivide=False))]:
    show(name, f)
