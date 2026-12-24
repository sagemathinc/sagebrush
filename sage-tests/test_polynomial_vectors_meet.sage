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
        # (s in RR: Sage 10.10's last digit is 09 where the nearest value has 10)
        print(n, str(v.list()).replace("1421356237309", "142135623731").replace("1421356237310", "142135623731"), "|", name(v.base_ring()), "|", "same" if ps == [name(v.base_ring())] else ps)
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
# QQ['x'] beside QQ['x, y']: the ring in one variable lies in the other
U = {"x/ZZ": polygen(ZZ, 'x'), "x": x, "x/K": polygen(K, 'x'), "x/7": polygen(GF(7), 'x'), "1/x": 1/x}
M = {"X": QQ['x, y'].gen(0), "X/K": K['x, y'].gen(0), "X3": QQ['x, y, z'].gen(0), "X/7": GF(7)['x, y'].gen(0), "Xlast": QQ['y, x'].gen(1), "1/X": 1/QQ['x, y'].gen(0)}
for i, j in [("x/ZZ", "X"), ("x", "X"), ("x", "X/K"), ("x/K", "X3"), ("x/7", "X/7"), ("1/x", "Xlast"), ("x", "1/X"), ("1/x", "1/X")]:
    p, q = U[i], M[j]; n = i + ", " + j + " "
    print(n + "==", vector([p, 1]) == vector([q, 1]), vector([q, 1]) == vector([p, 1]), matrix([[p, 1], [0, p]]) == matrix([[q, 1], [0, q]]), matrix([[p, 0], [0, p]]) == q, vector([p, 1]) == vector([q, q]))
    for o, f in [("v + v", lambda: vector([p, 1]) + vector([q, 1])), ("v*v", lambda: vector([p, 1])*vector([q, 1])), ("[p, q]", lambda: vector([p, q])), ("m*m", lambda: matrix([[p, 1], [0, p]])*matrix([[q, 1], [0, q]])), ("m*v", lambda: matrix([[p, 1], [0, p]])*vector([q, 1])), ("cross", lambda: vector([p, 1, 0]).cross_product(vector([q, 2, 1]))), ("solve", lambda: matrix([[p, 1], [0, 1]]).solve_right(vector([q, 1]))), ("stack", lambda: matrix([[p, 1]]).stack(matrix([[q, 2]])))]:
        show(n + o, f)
# values by name, and a copy that is one
for n, f in [("x = 2", lambda: vector([x, 1])(x=2)), ("1/x, x = 2", lambda: vector([1/x])(x=2)), ("w = 1/2", lambda: vector([w, s])(w=1/2)), ("x = 0.5", lambda: vector([x, 1])(x=0.5)), ("w = 0.5", lambda: vector([w, s])(w=0.5)), ("x = x^2", lambda: vector([x, 1])(x=x^2)), ("y = 2", lambda: vector([x, 1])(y=2)), ("X = 2", lambda: vector([M["X"], 1])(x=2))]:
    show(n, f)
for f in [lambda A: A.change_ring(QQ['x']), lambda A: A.change_ring(K['x']), lambda A: copy(A), lambda A: A.subs(y=1), lambda A: 1*A, lambda A: A + 0]:
    A = matrix([[x, 1], [0, x]]); B = f(A); B[0, 0] = 0; print(A[0, 0], B[0, 0])
print(vector([PowerSeriesRing(QQ, 'x').gen(), 1]).parent() == vector([u, 1]).parent(), vector([u, 1]).parent() == vector([u, u]).parent(), vector([u, 1]).parent() == vector(SR, [1, 2]).parent(), vector([1/x, 1]).parent() == vector([x, 1]).parent())
