# Matrices and vectors of polynomials beside others: evaluated, substituted, compared, solved, converted. value | base ring | parents of the entries
import warnings; warnings.formatwarning = lambda m, c, *a, **k: ""
K.<s> = QuadraticField(2); x = polygen(QQ); y = polygen(QQ, 'y'); t = polygen(ZZ, 't'); R.<g,h> = QQ[]; z = polygen(GF(7), 'z'); w = polygen(K, 'w'); a = polygen(AA, 'a'); r = polygen(RR, 'r')
def name(P):
    return str(P).replace("Univariate Polynomial Ring in ", "").replace("Multivariate Polynomial Ring in ", "").replace("Fraction Field of ", "Frac ").split(" with defining")[0]
def show(n, f):
    try:
        v = f()
    except (TypeError, ValueError, ArithmeticError) as e:
        print(n, "|", type(e).__name__); return
    if hasattr(v, "base_ring") and (hasattr(v, "nrows") or hasattr(v, "dot_product")):
        ps = []
        for e in list(v.list()):
            if name(parent(e)) not in ps:
                ps.append(name(parent(e)))
        print(n, v.list(), "|", name(v.base_ring()), "|", "same" if ps == [name(v.base_ring())] else ps)
    else:
        print(n, v, "|", name(parent(v)))
# at a value: over the ring where the coefficients and the value meet
for n, v in [("[x, x^2 + 1]", vector([x, x^2 + 1])), ("[t, 1]", vector([t, 1])), ("[w + s, w^2]", vector([w + s, w^2])), ("[1/x, 1]", vector([1/x, 1])), ("[a, 1]", vector([a, 1])), ("[x, 0.1]", vector([x, 0.1]))]:
    for m, c in [("y", y), ("2", 2), ("1/2", 1/2), ("0.5", 0.5), ("s", s), ("x^2", x^2), ("w", w), ("z", z)]:
        if n != "[x, 0.1]" or m not in "sw":
            show(n + "(" + m + ")", lambda: v(c))
show("subs t = 3", lambda: matrix([[1/t, t], [1, t^2]]).subs(t=3)); show("subs in x", lambda: matrix([[x, 1]]).subs(y=2)); show("subs v", lambda: vector([x, x^2]).subs(x=1/2)); show("empty", lambda: matrix([[x, 1]])[:0, :].subs(x=2))
print(matrix([[x, 1]])[:0, :].subs(x=2).dimensions(), matrix([[1/t]]).subs(t=3)[0, 0] == 1/3)
# decimals stay decimals beside polynomials
print(10*vector([g, 0.1])[1] == 1, 10*vector([x, 0.1])[1] == 1); show("[g, 0.1]", lambda: vector([g, 0.1])); show("[0.5, r]", lambda: vector([RR(0.5), r])); show("[r, i]", lambda: vector([r, QQbar(-1).sqrt()]))
# products of vectors and solutions, over the ring of both
V = {"x": vector([x, 1, 0]), "g": vector([g, 1, 0]), "r": vector([r, 1, 0]), "1/x": vector([1/x, 1, 0]), "1/z": vector([1/z, 1, 0]), "z": vector([z, 1, 0]), "RR": vector([1, 1.5, 2]), "K": vector(K, [1, s, 2]), "QQ": vector(QQ, [1, 1/2, 2]), "GF(7)": vector(GF(7), [1, 2, 3])}
for i in V:
    for j in V:
        if i in ("x", "g", "r", "1/z") or j in ("x", "z") and i != "1/x":
            if {i, j} not in ({"1/x", "K"}, {"1/x", "r"}, {"r", "K"}, {"x", "GF(7)"}, {"g", "GF(7)"}):
                show(i + "." + j, lambda: V[i].dot_product(V[j])); show(i + " x " + j, lambda: V[i].cross_product(V[j])); print(i, "==", j, V[i] == V[j], V[i] != V[j])
for n, M in [("K", identity_matrix(K, 2)), ("QQ", matrix(QQ, [[1, 2], [3, 4]])), ("GF(7)", matrix(GF(7), [[1, 2], [3, 4]])), ("X", matrix([[x, 1], [0, 1]]))]:
    for m, b in [("[x, 1]", vector([x, 1])), ("[g, 1]", vector([g, 1])), ("[w, s]", vector([w, s])), ("[z, 1]", vector([z, 1]))]:
        if (n, m) != ("X", "[w, s]"):
            show(n + " \\ " + m, lambda: M.solve_right(b))
# equality with a polynomial, and of spaces
print(matrix([[x, 0], [0, x]]) == x, matrix([[x, 1], [0, x]]) == x, matrix([[1/x, 0], [0, 1/x]]) == 1/x, matrix([[x, 0], [0, x]]) == t, x == matrix([[g, 0], [0, g]]), matrix(RR, [[2]]) == matrix([[x - x + 2]]), matrix(QQ, [[2]]) == z, vector([z, 1]) == vector([g, 1]))
print(vector([x, 1]).parent() == vector([x, x]).parent(), vector([x, 1]).parent() == vector([y, 1]).parent(), len({vector([x, 1]).parent(), vector([y, 1]).parent()}), vector([x, 1]).parent() == vector([w, 1]).parent())
# beside symbolic entries: over SR, the field by its embedding
u = SR.var('u')
for n, f in [("[w, s, u]", lambda: vector([w, w*0 + s, u])), ("[x, 1]", lambda: vector([x, SR(1)])), ("rows", lambda: matrix([vector(SR, [1, 2]), vector([w, s])])), ("columns", lambda: column_matrix([vector([w, s]), vector(SR, [1, 2])])), ("[z, u]", lambda: vector([z, u])), ("[1/x, u]", lambda: vector([1/x, u]))]:
    show(n, f)
# a rational beside fractions over GF(7)
for n, f in [("[1/z, 1/2]", lambda: vector([1/z, 1/2])), ("[z, 1/2]", lambda: vector([z, 1/2])), ("[1/z] + [1/2]", lambda: matrix([[1/z]]) + matrix([[1/2]])), ("[z]*[1/2]", lambda: matrix([[z]])*matrix([[1/2]])), ("[1/2]*(1/z)", lambda: vector([1/2])*(1/z))]:
    show(n, f)
# the same ring again, another ring, and the reduced form over the fractions
X = matrix([[x, x^2], [1, x + 1]])
for n, f in [("change_ring QQ[x]", lambda: X.change_ring(QQ['x'])), ("change_ring K[x]", lambda: X.change_ring(K['x'])), ("rref", lambda: X.rref()), ("rref K", lambda: matrix([[w, s]]).rref()), ("rref z", lambda: matrix([[2*z, z^2]]).rref()), ("rref g", lambda: matrix([[2*g, g^2]]).rref()), ("echelon 1/x", lambda: matrix([[2/x, x^2]]).echelon_form())]:
    show(n, f)
print(vector([w, 1]) == vector(RR, [1, 1]), vector([1/x, 1]) == vector(RDF, [1, 1]), vector([x/x, 1/x - 1/x + 1]) == vector(RDF, [1, 1]), matrix([[z - z + 1]]) == matrix([[x - x + 1]]), matrix([[z]]) == matrix([[x]]), matrix([[x - x + 1]]) == matrix([[t - t + 1]]), matrix([[z - z + 1]]) == matrix(QQ, [[1]]))
for P in [RR['r'], K['w'], QQ['x']]:
    print(P.zero(), P.one(), P.zero().parent() is P, P.one() == 1)
