# Exact linear algebra as Sage 10.10 (audit B80 P1s 1 and 4): a real number in a QQ matrix or vector is its
# simplest rational (QQ(0.1) is 1/10), and the Smith form of a 1 x 1 matrix over QQ is the matrix itself.
# Left out: the transforms U and V of larger Smith forms over QQ, which differ from Sage's (both satisfy U*M*V == D);
# B80 P1s 2 and 3 (solve with a right-hand side over another ring) are the coercion migration's (M7).
def show(label, f):
    try:
        v = f(); print(label, "|", repr(v).replace("\n", "\\n"))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).split("\n")[0])
for name, M in [("[[2/3]]", matrix(QQ, [[2/3]])), ("[[2,4],[6,8]]", matrix(QQ, [[2,4],[6,8]])), ("[[1/2,0],[0,1/3]]", matrix(QQ, [[1/2,0],[0,1/3]])),
                ("[[0]]", matrix(QQ, [[0]])), ("[[1,2],[2,4]]", matrix(QQ, [[1,2],[2,4]])), ("[[3/4,1/2],[1/6,5]]", matrix(QQ, [[3/4,1/2],[1/6,5]])),
                ("2x3", matrix(QQ, [[1/2,1,0],[0,2/3,1]]))]:
    show("smith %s D" % name, lambda: M.smith_form()[0])
    show("smith %s U*M*V==D" % name, lambda: (lambda D,U,V: U*M*V == D)(*M.smith_form()))
    if M.nrows() == 1 and M.ncols() == 1:
        show("smith %s U,V" % name, lambda: M.smith_form()[1:])
    show("elementary_divisors %s" % name, lambda: M.elementary_divisors())
for v in ["float(0.1)", "float(1/3)", "0.1", "RR(0.1)", "RDF(0.1)", "float(2.5)", "float(1e-20)"]:
    show("matrix(QQ, [[%s]])" % v, lambda: matrix(QQ, [[eval(v)]]))
    show("matrix(QQ, [[%s]]).det()" % v, lambda: matrix(QQ, [[eval(v)]]).det())
show("matrix(QQ, 2, [float(0.1), 0, 0, float(0.2)])", lambda: matrix(QQ, 2, [float(0.1), 0, 0, float(0.2)]))
show("vector(QQ, [float(0.1)])", lambda: vector(QQ, [float(0.1)]))
show("MatrixSpace(QQ,1)([[float(0.1)]])", lambda: MatrixSpace(QQ,1)([[float(0.1)]]))
