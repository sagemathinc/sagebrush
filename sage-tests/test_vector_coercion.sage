# Vectors and matrices over ZZ and QQ: zero tests, the ring of vector() and
# matrix() from their data, nrows= and ncols=, scalars from other rings, and
# lists, which are no vectors
y = polygen(QQ, "y")
K.<a> = NumberField(y^2 + 1)
F4.<g> = GF(4)
X = SR.var("X")
v = vector(QQ, [1, 0])
w = vector(ZZ, [0, 1])
z = vector(ZZ, [1, 0])
M = matrix(ZZ, [[1, 2], [3, 4]])
def show(label, f):
    try:
        r = f()
        p = r.parent() if hasattr(r, "parent") else type(r).__name__
        print(label, "|", str(r).replace("\n", " ; "), "|", p)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# zero tests
for R in [ZZ, QQ, SR, GF(5), K, RR]:
    print(R, bool(vector(R, [0, 0])), bool(vector(R, [0, 1])), not vector(R, [0, 0]),
          bool(matrix(R, 2, [0] * 4)), bool(matrix(R, 2, [0, 0, 0, 1])))
print(bool(vector(ZZ, [])), bool(matrix(QQ, 0, 0)), bool(matrix(ZZ, 0, 3)), vector(QQ, [0, 0]).is_zero())
print(bool(vector(SR, [X - X])), bool(vector(SR, [X])), bool(matrix(SR, [[X - X]])), bool(matrix(GF(3), 2, [3, 0, 0, 3])))
show("zero norm", lambda: vector(ZZ, [0, 0]).norm(Infinity))
# the ring of vector() and matrix() from their data
show("matrix([v])", lambda: matrix([v]))
show("matrix([v, w])", lambda: matrix([v, w]))
show("matrix([w, v])", lambda: matrix([w, v]))
show("matrix([w, w])", lambda: matrix([w, w]))
show("matrix([v, [1, 2]])", lambda: matrix([v, [1, 2]]))
show("matrix(v)", lambda: matrix(v))
show("matrix(2, 1, v)", lambda: matrix(2, 1, v))
show("matrix(1, v)", lambda: matrix(1, v))
show("column_matrix(v)", lambda: column_matrix(v))
show("matrix SR vector", lambda: matrix([vector(SR, [1, 2])]))
show("matrix SR and QQ vectors", lambda: matrix([vector(SR, [1, 2]), v]))
show("vector(v)", lambda: vector(v))
show("vector SR vector", lambda: vector(vector(SR, [1, 2])))
show("vector([v[0], w[0]])", lambda: vector([v[0], w[0]]))
show("vector([QQ(1), 2])", lambda: vector([QQ(1), 2]))
show("vector([4/2])", lambda: vector([4/2]))
show("matrix([[4/2]])", lambda: matrix([[4/2]]))
show("matrix(2, 2, [QQ(1), 0, 0, 1])", lambda: matrix(2, 2, [QQ(1), 0, 0, 1]))
show("vector([a, 1/2])", lambda: vector([a, 1/2]))
show("matrix([[a, 1/2]])", lambda: matrix([[a, 1/2]]))
show("matrix([vector(K, [a, 2]), v])", lambda: matrix([vector(K, [a, 2]), v]))
show("vector([AA(2), 1])", lambda: vector([AA(2), 1]))
show("matrix([[QQbar(2), 1]])", lambda: matrix([[QQbar(2), 1]]))
show("matrix([1, 2])", lambda: matrix([1, 2]))
show("vector([1/2, 1])", lambda: vector([1/2, 1]))
# nrows= and ncols=
for kw in [dict(nrows=2), dict(ncols=1), dict(nrows=1), dict(ncols=2)]:
    show("matrix(v, %s)" % kw, lambda: matrix(v, **kw))
for kw in [dict(ncols=2), dict(nrows=2), dict(nrows=4), dict(nrows=2, ncols=2), dict(nrows=3), dict(nrows=2, ncols=3)]:
    show("matrix([1, 2, 3, 4], %s)" % kw, lambda: matrix([1, 2, 3, 4], **kw))
show("matrix(QQ, [1, 2, 3, 4], ncols=2)", lambda: matrix(QQ, [1, 2, 3, 4], ncols=2))
show("matrix(GF(5), [1, 2, 3, 4], ncols=2)", lambda: matrix(GF(5), [1, 2, 3, 4], ncols=2))
show("matrix(SR, [1, 2], nrows=2)", lambda: matrix(SR, [1, 2], nrows=2))
show("matrix(rows, nrows=2)", lambda: matrix([[1, 2], [3, 4]], nrows=2))
show("matrix(rows, nrows=1)", lambda: matrix([[1, 2], [3, 4]], nrows=1))
show("matrix(rows, ncols=4)", lambda: matrix([[1, 2], [3, 4]], ncols=4))
show("matrix(QQ, nrows=2, ncols=2)", lambda: matrix(QQ, nrows=2, ncols=2))
show("matrix(5, nrows=1, ncols=1)", lambda: matrix(5, nrows=1, ncols=1))
show("matrix(ZZ, 3, nrows=3)", lambda: matrix(ZZ, 3, nrows=3))
show("matrix(2, 2, entries, nrows=2)", lambda: matrix(2, 2, [1, 2, 3, 4], nrows=2))
show("matrix(vector(GF(5)), nrows=2)", lambda: matrix(vector(GF(5), [1, 2]), nrows=2))
print(matrix([[1, 2]], immutable=True).is_immutable())
# scalars from other rings, on either side
for c, cn in [(GF(5)(3), "GF(5)(3)"), (g, "g"), (Zmod(6)(5), "Zmod(6)(5)"), (a, "a"), (QQbar(2), "QQbar(2)"), (AA(2), "AA(2)"), (1/2, "1/2"), (RR(2), "RR(2)")]:
    show("z * " + cn, lambda: z * c)
    show(cn + " * z", lambda: c * z)
    show("z / " + cn, lambda: z / c)
    show("M * " + cn, lambda: M * c)
    show(cn + " * M", lambda: c * M)
    if c.parent().characteristic() == 0:
        show(cn + " * v", lambda: c * v)
show("(GF(5)(3) * z) * 2", lambda: (GF(5)(3) * z) * 2)
show("(M * GF(5)(3)) * 2", lambda: (M * GF(5)(3)) * 2)
show("M / GF(7)(3)", lambda: matrix(QQ, [[1, 2], [3, 4]]) / GF(7)(3))
show("a + z", lambda: a + z)
show("a + [1, 0]", lambda: a + [1, 0])
show("a * [1, 0]", lambda: a * [1, 0])
for R in [RR, RDF, CC]:
    show("vector(%s) * GF(5)(2)" % R, lambda: vector(R, [1, 0]) * GF(5)(2))
    show("GF(5)(2) * vector(%s)" % R, lambda: GF(5)(2) * vector(R, [1, 0]))
    show("matrix(%s) * GF(5)(2)" % R, lambda: matrix(R, [[1, 2]]) * GF(5)(2))
show("vector(RR) * 2", lambda: vector(RR, [1, 0]) * 2)
# lists and tuples are no vectors
for o, on in [([1, 2], "[1, 2]"), ((1, 2), "(1, 2)")]:
    show("z + " + on, lambda: z + o)
    show(on + " + z", lambda: o + z)
    show("z - " + on, lambda: z - o)
    show("z * " + on, lambda: z * o)
    show(on + " * z", lambda: o * z)
    show("z.dot_product(%s)" % on, lambda: z.dot_product(o))
show("cross_product list", lambda: vector([1, 0, 0]).cross_product([0, 1, 0]))
show("z + w", lambda: z + w)
show("z * w", lambda: z * w)
show("v.dot_product(w)", lambda: v.dot_product(w))
show("cross_product", lambda: vector([1, 0, 0]).cross_product(vector([0, 1, 0])))
show("2 * z", lambda: 2 * z)
# more relatives: an empty matrix by nrows=, a polynomial or symbolic ring
# meeting a vector, and the ring of a dict of entries
u = polygen(QQ, "u")
show("matrix([], nrows=0)", lambda: matrix([], nrows=0))
show("matrix([], ncols=0)", lambda: matrix([], ncols=0))
show("z + u", lambda: z + u)
show("z - u", lambda: z - u)
show("u + z", lambda: u + z)
show("vector(SR) * GF(5)(2)", lambda: vector(SR, [1, 0]) * GF(5)(2))
show("GF(5)(2) * vector(SR)", lambda: GF(5)(2) * vector(SR, [1, 0]))
show("vector(SR) * a", lambda: vector(SR, [1, 0]) * a)
show("matrix(SR) * a", lambda: matrix(SR, [[1]]) * a)
show("vector(SR) * QQbar(2)", lambda: vector(SR, [X, 0]) * QQbar(2))
print(matrix({(0, 0): QQ(1)}).base_ring(), matrix(2, 2, {(0, 0): QQ(1)}).base_ring())
# a vector of a dict: Sage's vector, or (in sagebrush) a refusal, never its keys
try:
    print(vector({0: QQ(1), 2: 1}) == vector(QQ, [1, 0, 1]))
except NotImplementedError:
    print(True)
# entries from a function: the ring the same values give as a list
def par(x):
    try:
        return str(x.parent())
    except Exception:
        return type(x).__name__
def full(f, fR):
    """The ring, each entry and its parent, and whether the same call with
    that ring given builds the same entries."""
    M = f()
    R = M.base_ring()
    E = fR(R)
    return (R, [str(x) for x in M.list()], [par(x) for x in M.list()],
            E == M and E.base_ring() == R and [str(x) for x in E.list()] == [str(x) for x in M.list()])
def entry_fn(f, R=None):
    L = [[f(i, j) for j in range(2)] for i in range(2)]
    A = matrix(2, 2, f) if R is None else matrix(R, 2, 2, f)
    B = matrix(L) if R is None else matrix(R, L)
    return (A.base_ring(), str(A).replace("\n", " ; "), A == B and A.base_ring() == B.base_ring(),
            [par(x) for x in A.list()], full(lambda: matrix(2, 2, f), lambda S: matrix(S, 2, 2, f))[3])
for fn, R, f in [
        ('QQ(i + j)', None, lambda i, j: QQ(i + j)),
        ('1/(i + j + 1)', None, lambda i, j: 1/(i + j + 1)),
        ('1.0/(i + j + 1)', None, lambda i, j: 1.0/(i + j + 1)),
        ('RDF(i)/3', None, lambda i, j: RDF(i)/3),
        ('CC(i, j)', None, lambda i, j: CC(i, j)),
        ('float(i)/3', None, lambda i, j: float(i)/3),
        ('complex(i, j)', None, lambda i, j: complex(i, j)),
        ('GF(5)(i + j)', None, lambda i, j: GF(5)(i + j)),
        ('Zmod(6)(i + 5*j)', None, lambda i, j: Zmod(6)(i + 5*j)),
        ('a*i + j', None, lambda i, j: a*i + j),
        ('AA(2).sqrt()*i', None, lambda i, j: AA(2).sqrt()*i),
        ('QQbar(-1).sqrt()*i', None, lambda i, j: QQbar(-1).sqrt()*i),
        ('X*i + j', None, lambda i, j: X*i + j),
        ('i if j else QQ(1)/2', None, lambda i, j: i if j else QQ(1)/2),
        ('i if j else RR(1.5)', None, lambda i, j: i if j else RR(1.5)),
        ("1.0/(i + j + 1)", SR, lambda i, j: 1.0/(i + j + 1)), ("QQ(i + j)", ZZ, lambda i, j: QQ(i + j))]:
    show("entries " + fn + " over " + str(R), lambda: entry_fn(f, R))
show("entries None", lambda: matrix(2, 2, lambda i, j: None))
show("entries str", lambda: matrix(2, 2, lambda i, j: "a"))
show("0 rows", lambda: matrix(0, 2, lambda i, j: QQ(1)).dimensions())
show("0 columns", lambda: matrix(2, 0, lambda i, j: QQ(1)).dimensions())
show("QQ, 0 rows", lambda: matrix(QQ, 0, 2, lambda i, j: 1.5).dimensions())
show("by keywords, QQ(i + j)", lambda: matrix(lambda i, j: QQ(i + j), nrows=2, ncols=2))
show("by keywords, 1.0/(i + j + 1)", lambda: matrix(lambda i, j: 1.0/(i + j + 1), nrows=2, ncols=2)[1, 1])
show("matrix(SR, [[1.0/3, X]])", lambda: (matrix(SR, [[1.0/3, X]]), [par(x) for x in matrix(SR, [[1.0/3, X]]).list()]))
show("matrix(SR, [[CC(1, 2)]])", lambda: (matrix(SR, [[CC(1, 2)]]), [par(x) for x in matrix(SR, [[CC(1, 2)]]).list()]))
# a scalar entry in QQ, and integral dimensions in QQ
show("matrix(QQ(2), nrows=2)", lambda: matrix(QQ(2), nrows=2))
show("matrix(2, 2, QQ(2))", lambda: matrix(2, 2, QQ(2)))
show("matrix(ZZ, 2, 2, QQ(2))", lambda: matrix(ZZ, 2, 2, QQ(2)))
show("matrix(QQ, 4/2, 4/2, 1)", lambda: matrix(QQ, 4/2, 4/2, 1))
show("matrix(4/2, 4/2)", lambda: matrix(4/2, 4/2))
show("matrix(4/2, [1, 2, 3, 4])", lambda: matrix(4/2, [1, 2, 3, 4]))
# a graph by keywords
show("graph, nrows=2", lambda: matrix(Graph([(0, 1)]), nrows=2))
show("graph, ncols=2", lambda: matrix(Graph([(0, 1)]), ncols=2))
show("graph, nrows=3", lambda: matrix(Graph([(0, 1)]), nrows=3))
# a vector of a dict over a ring: Sage's vector, or a refusal, never its keys
for R in [GF(5), QQ, K]:
    try:
        print(vector(R, {0: 1, 2: 3}) == vector(R, [1, 0, 3]))
    except NotImplementedError:
        print(True)
# vectors with no entries set no ring; the rows' own rings meet
e, es = vector(QQ, []), vector(SR, [])
for r, rn in [([e], "[e]"), ([e, e], "[e, e]"), (e, "e"), ([es], "[es]"), (es, "es"), ([es, es], "[es, es]"), ([vector(GF(5), [])], "[GF(5) empty]")]:
    show("matrix(%s)" % rn, lambda: (str(matrix(r).parent()), full(lambda: matrix(r), lambda R: matrix(R, r))))
show("empty beside a row", lambda: matrix([e, vector(QQ, [1])]))
L.<b> = QuadraticField(2)
vs, vs1 = vector(SR, [X, 1]), vector(SR, [1, 2])
rows = {"vs": vs, "vs1": vs1, "K": vector(K, [a, 1]), "L": vector(L, [b, 1]), "GF5": vector(GF(5), [1, 2]),
        "QQbar": vector(QQbar, [QQbar(2).sqrt(), 1]), "AA": vector(AA, [AA(2).sqrt(), 1]), "QQ": vector(QQ, [1/2, 1]), "ZZ": vector(ZZ, [1, 1])}
for p, q in [("vs", "K"), ("K", "vs"), ("vs1", "K"), ("K", "vs1"), ("vs", "L"), ("L", "vs"), ("vs1", "L"), ("vs", "GF5"), ("GF5", "vs"),
             ("vs1", "GF5"), ("QQ", "K"), ("QQ", "GF5"), ("ZZ", "GF5")]:
    show("matrix([%s, %s])" % (p, q), lambda: (str(matrix([rows[p], rows[q]]).parent()), full(lambda: matrix([rows[p], rows[q]]), lambda R: matrix(R, [rows[p], rows[q]]))))
# rows meet in order, each row's ring before its entries: of two rings
# that coerce into each other, the first one's
tiny, big = RR("1e-400"), RR("1e400")
for p, q, pn, qn in [([tiny], vector(RDF, [2]), "[RR 1e-400]", "RDF vector"), ([big], vector(RDF, [2]), "[RR 1e400]", "RDF vector"),
                     ([CC(1, 1)], vector(CDF, [2]), "[CC]", "CDF vector"), ([RR(1)], vector(CC, [CC(1, 2)]), "[RR]", "CC vector"),
                     ([1], vector(QQ, [1/2]), "[1]", "QQ vector"),
                     ([3], vector(GF(5), [3]), "[3]", "GF(5) vector"), ([1/2], vector(K, [a]), "[1/2]", "K vector"), ([X], vector(L, [b]), "[X]", "L vector")]:
    show("matrix([%s, %s])" % (pn, qn), lambda: full(lambda: matrix([p, q]), lambda R: matrix(R, [p, q])))
    show("matrix([%s, %s])" % (qn, pn), lambda: full(lambda: matrix([q, p]), lambda R: matrix(R, [q, p])))
print(matrix([[RR("1e-400")], vector(RDF, [2])])[0, 0] == 0)
# a symbolic matrix holds symbolic entries: a quadratic field's by its root
Q.<c> = QuadraticField(-5)
for r, rn in [([[X, b, RR(1)]], "[[X, b, RR(1)]]"), ([[X, 1 + 3*b]], "[[X, 1 + 3*b]]"), ([[X, c]], "[[X, c]]"), ([[X, QQbar(-1).sqrt()]], "[[X, QQbar(I)]]"),
              ([vector(SR, [X, 1]), vector(L, [b, 1])], "[SR vector, L vector]")]:
    show("matrix(%s)" % rn, lambda: full(lambda: matrix(r), lambda R: matrix(R, r)))
print(matrix([[X, b, RR(1)]]) == matrix(SR, [[X, sqrt(2), RR(1)]]))
show("vector([X, b])", lambda: (vector([X, b]), [par(x) for x in vector([X, b])], vector([X, b]) == vector(SR, [X, sqrt(2)])))
# a Python float or complex in SR stays one
for f, fn in [(lambda i, j: float(0.1), "float"), (lambda i, j: complex(1, 2), "complex")]:
    show("matrix(SR, 1, 1, %s)" % fn, lambda: (matrix(SR, 1, 1, f), type(matrix(SR, 1, 1, f)[0, 0].pyobject()).__name__))
    show("matrix(SR, [[%s]])" % fn, lambda: (matrix(SR, [[f(0, 0)]]), type(matrix(SR, [[f(0, 0)]])[0, 0].pyobject()).__name__))
show("matrix([[X, float]])", lambda: (matrix([[X, float(0.1)]]), type(matrix([[X, float(0.1)]])[0, 1].pyobject()).__name__))
# a scalar in QQ with no entries
for d in [(0, 2), (2, 0), (2, 2)]:
    show("matrix(%d, %d, QQ(0))" % d, lambda: str(matrix(d[0], d[1], QQ(0)).base_ring()))
# a vector over SR converts its numbers as a matrix does
for w, wn in [(vector(SR, [X, b]), "vector(SR, [X, b])"), (vector(SR, [X, float(0.1)]), "vector(SR, [X, float])"), (vector(SR, [X, RR(1.5)]), "vector(SR, [X, RR(1.5)])")]:
    show(wn, lambda: (w, [par(x) for x in w], type(w[1].pyobject()).__name__ if "float" in wn else "-"))
print(vector(SR, [X, b]) == vector(SR, [X, sqrt(2)]))
# elements of cyclotomic fields: in the field of all of them, in SR beside a symbolic entry, and times a matrix over SR
z3, z4, z5 = [CyclotomicField(n).gen() for n in (3, 4, 5)]
c3, c4, c5 = [CC(cos(2*pi/n), sin(2*pi/n)) for n in (3, 4, 5)]
near = lambda us, vs: [bool(abs(CC(u) - CC(v)) < 1e-12) for u, v in zip(us, vs)]
for p, pn in [([z3, z4], "z3, z4"), ([z5, 1/2, z3], "z5, 1/2, z3")]:
    show("vector([%s])" % pn, lambda: (vector(p), str(vector(p).base_ring())))
    show("matrix([[%s]])" % pn, lambda: (matrix([p]), str(matrix([p]).base_ring())))
    show("matrix of the vectors [%s]" % pn, lambda: (matrix([vector([e]) for e in p]).list(), str(matrix([vector([e]) for e in p]).base_ring())))
for p, pn, c in [([z5, X], "z5, X", [c5]), ([z3, z4, pi], "z3, z4, pi", [c3, c4, pi])]:
    for w, wn in [(vector(p), "vector([%s])"), (matrix([p]), "matrix([[%s]])"), (matrix(len(p), 1, p), "matrix(n, 1, [%s])")]:
        print(wn % pn, w.base_ring(), near(w.list(), c), [str(u.parent()) for u in w.list()])
for M, n, c in [(matrix(SR, [[1, 2]]) * z3, "M*z3", [c3, 2*c3]), (z5 * matrix(SR, [[1, 2]]), "z5*M", [c5, 2*c5]), (matrix(SR, [[1, 2]]) / z3, "M/z3", [1/c3, 2/c3])]:
    print(n, M.base_ring(), near(M.list(), c))
# matrices over different rings meet as Sage's: SR beside a number field, two cyclotomic fields, Q(sqrt(5)) in Q(zeta_5), AA, QQbar, RR
z12, r5, s2 = CyclotomicField(12).gen(), QuadraticField(5, 'r').gen(), QuadraticField(2, 's').gen()
def at(e):
    try: return CC(e)
    except TypeError: return CC(SR(e).subs(X == 3/2))
def meets(A, B, n):
    for o, f in [("+", lambda: A + B), ("-", lambda: A - B), ("*", lambda: A*B), ("/", lambda: A/B), ("stack", lambda: A.stack(B)), ("solve_right", lambda: A.solve_right(B)), ("solve_left", lambda: A.solve_left(B)),
                 ("M*v", lambda: A*B.row(0)), ("v*M", lambda: A.row(0)*B), ("M\\v", lambda: A.solve_right(B.row(0))), ("stack v", lambda: A.stack(B.row(0)))]:
        try:
            r = f()
        except (TypeError, ArithmeticError) as e:
            print(n, o, type(e).__name__)
            continue
        R = r.base_ring()
        if R is SR:
            print(n, o, R, ["%.6f %.6f" % (at(e).real() + 1e-9, at(e).imag() + 1e-9) for e in r.list()])
        else:
            print(n, o, R, r.list() if R.is_exact() and R is not AA and R is not QQbar else ["%.6f %.6f" % (CC(e).real() + 1e-9, CC(e).imag() + 1e-9) for e in r.list()])
S = matrix([[X, 1], [2, 3]])
for e, n in [(z3, "z3"), (z5, "z5"), (z4, "z4"), (AA(2).sqrt(), "AA"), (QQbar(-1).sqrt(), "QQbar")]:
    F = matrix([[e, 1], [0, 2]])
    meets(S, F, "SR, " + n)
    meets(F, S, n + ", SR")
F = lambda e: matrix([[e, 1], [0, 2]])
for u, v, n in [(z3, z4, "z3, z4"), (z5, r5, "z5, r5"), (r5, z5, "r5, z5"), (z3, z12, "z3, z12"), (s2, r5, "s2, r5"), (AA(2).sqrt(), QQbar(-1).sqrt(), "AA, QQbar"), (QQbar(-1).sqrt(), AA(2).sqrt(), "QQbar, AA")]:
    meets(F(u), F(v), n)
print(F(z3) == F(z4), F(z3) == F(RR(1)), F(z4) == S, S == F(AA(2).sqrt()), F(r5) == F(RR(1)))
# the roots, by their signs, of quadratic fields in cyclotomic ones
for d, n in [(5, 5), (-1, 4), (2, 8), (-2, 8), (3, 12), (-7, 7), (21, 21), (-15, 15), (6, 24), (-10, 40), (13, 13)]:
    q, z = QuadraticField(d, "q").gen(), CyclotomicField(n).gen()
    w = (matrix([[z]])*matrix([[q]]))[0, 0]
    print(d, n, w, w^2 == d*z^2)
# a stack or product with a matrix over SR is over SR, never QQ
for w in [S.stack(matrix(QQ, [[1/2, 1]])), matrix(ZZ, [[1, 2]]).stack(S), S.augment(matrix(ZZ, [[1], [2]])), vector(QQ, [1/2, 1])*S, S*vector(QQ, [1/2, 1])]:
    print(w.base_ring())
# a matrix over a number field, AA or QQbar beside a symbolic or numerical scalar
for e, n in [(z3, "z3"), (z5, "z5"), (AA(2).sqrt(), "AA"), (QQbar(-1).sqrt(), "QQbar")]:
    M = F(e)
    for t, tn in [(X, "X"), (pi, "pi"), (sqrt(2), "sqrt(2)"), (RR(1.5), "RR"), (RDF(1.5), "RDF"), (float(0.5), "float"), (CC(1, 2), "CC")]:
        for o, f in [("M*t", lambda: M*t), ("t*M", lambda: t*M), ("M/t", lambda: M/t), ("M+t", lambda: M + t), ("t-M", lambda: t - M)]:
            try:
                r = f()
                print(n, tn, o, r.base_ring(), ["%.6f %.6f" % (at(w).real() + 1e-9, at(w).imag() + 1e-9) for w in r.list()])
            except (TypeError, ArithmeticError) as err:
                print(n, tn, o, type(err).__name__)
# a matrix beside another matrix or a vector: over the ring where the two meet, decimals staying decimals
# (AA and a cyclotomic field: in QQbar, refused by Sage, see test_matrix_joins.deviations.md)
KA = QuadraticField(2, 'a'); C3 = CyclotomicField(3); C8 = CyclotomicField(8)
SIDES = [("ZZ", ZZ, [2, 3]), ("QQ", QQ, [1/2, 3]), ("RR", RR, [0.1, 2]), ("RDF", RDF, [0.1, 2]), ("CC", CC, [CC(0.1, 2), 1]), ("R100", RealField(100), [RealField(100)(1)/4, 2]),
         ("AA", AA, [AA(3).sqrt(), 1]), ("QQbar", QQbar, [QQbar(-3).sqrt(), 1]), ("K", KA, [KA.gen(), 1/2]), ("C3", C3, [C3.gen(), 2]), ("C8", C8, [C8.gen(), 1]), ("GF5", GF(5), [3, 2])]
def side(f):
    try: M = f(); return "%s %s" % (M.base_ring(), M.list() if M.base_ring().is_exact() and M.base_ring() not in (AA, QQbar) else " ".join("%.4f%+.4fi" % (float(CDF(t).real()) + 1e-9, float(CDF(t).imag()) + 1e-9) for t in M.list()))
    except (TypeError, ValueError, ZeroDivisionError) as e: return "refused"
for n1, R, e in SIDES[1:]:
    for n2, S, f in SIDES:
        if (n1, n2) in (('AA', 'C3'), ('AA', 'C8'), ('C3', 'AA'), ('C8', 'AA')): continue
        g = [side(lambda: matrix(R, 2, 1, e).augment(matrix(S, 2, 1, f))), side(lambda: matrix(R, 2, 1, e).augment(vector(S, f))), side(lambda: matrix(R, 1, 2, e).stack(matrix(S, 1, 2, f)).transpose()), side(lambda: matrix(R, 1, 2, e).stack(vector(S, f)).transpose())]
        print("beside", n1, n2, g[0], len(set(g)) == 1)
A = matrix(QQ, [[1], [2], [3]]); B = A.augment(vector([0.1, 0.2, 0.3])); print(B, B[0, 1] + B[1, 1] == B[2, 1], A.augment(vector([0.1, 0.2, 0.3]), subdivide=True))
M = matrix(QQ, [[1], [2]]).augment(vector([pi, 1])); print(M, M.base_ring())
# decimals beside the exact entries of a matrix over SR
A = matrix(SR, [[1, 1, -1]]); v = vector([0.1, 0.9, 1.0])
for f in (lambda: A*v, lambda: v*A.transpose(), lambda: A*vector(RDF, v), lambda: A*vector(CC, v), lambda: A*matrix(RR, 3, 1, list(v)), lambda: matrix(SR, [[1]*9])*vector([0.1]*9), lambda: matrix(SR, [[1/3, 1]])*vector([0.1, 0.2]), lambda: matrix(SR, [[SR.var('t'), 1]])*vector([0.5, 0.25]), lambda: matrix(SR, [[1, 2]])*vector([1.0, 2.0]), lambda: matrix(SR, [[1, 1], [1, -1]]).solve_right(vector([0.1, 0.3]))):
    w = f(); print("decimals", w, w.base_ring())
print(bool((A*v)[0] == 0), bool((v*A.transpose())[0] == 0))
# an algebraic number of degree 2 in symbolic arithmetic
s = AA(2).sqrt(); i3 = QQbar(-3).sqrt()
for e in [X*s, s*X, pi - (1 + s)/2, X/s, i3 + X, (1 - i3)/X, matrix(SR, [[X, s], [1, i3]]).det(), matrix(SR, [[X, s], [1, i3]]).inverse()[0, 0], SR(2.0) + s]:
    w = at(e); print("%.6f %.6f" % (w.real() + 1e-9, w.imag() + 1e-9))
