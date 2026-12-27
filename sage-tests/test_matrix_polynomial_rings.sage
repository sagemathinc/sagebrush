# The ring of a matrix or vector that holds a polynomial, and of everything read from it: value | base ring | parents of the entries
import operator
import warnings; warnings.formatwarning = lambda m, c, *a, **k: ""
K.<s> = QuadraticField(2); C.<a> = NumberField(polygen(QQ)^3 - 2); x = polygen(QQ); t = polygen(ZZ, 't'); Y = polygen(C, 'Y'); R.<g,h> = QQ[]; z = polygen(GF(7), 'z')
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
# a field element beside a polynomial, in each kind of polynomial ring
m = matrix([[x^2, s], [s, -2]]); p = m.trace(); print(p.is_irreducible(), p.roots(), m[1, 1].parent() is K['x'], vector([x^2 - 2, s])[0].factor())
for n, q, e in [("QQ[x]", x, s), ("ZZ[t]", t, s), ("C[Y]", Y, a), ("QQ[g,h]", g, s), ("GF(7)[z]", z, GF(7)(3)), ("QQ[x] 1/2", x, 1/2)]:
    m = matrix([[q^2, e], [e, -2]]); v = vector([q^2, e])
    for k, f in [("m", lambda: m), ("trace", lambda: m.trace()), ("det", lambda: m.det()), ("m[1,1]", lambda: m[1, 1]), ("row", lambda: m.row(1)), ("column", lambda: m.column(1)), ("m[1:,:]", lambda: m[1:, :]), ("transpose", lambda: m.transpose()),
                 ("-m", lambda: -m), ("m - m", lambda: m - m), ("m*m", lambda: m*m), ("0*m", lambda: 0*m), ("m + 1", lambda: m + 1), ("m/2", lambda: m/2), ("m^0", lambda: m^0), ("m*vector", lambda: m*vector([1, 0])), ("vector*m", lambda: vector([0, 1])*m),
                 ("adjugate", lambda: m.adjugate()), ("augment", lambda: m.augment(vector([1, 2]))), ("solve", lambda: m*m.solve_right(vector([1, 2]))), ("inverse", lambda: m*m.inverse()), ("copy", lambda: copy(m)), ("diagonal", lambda: diagonal_matrix([q, e])),
                 ("v", lambda: v), ("v[1]", lambda: v[1]), ("v - v", lambda: v - v), ("v + ZZ^2", lambda: v + vector([1, 2])), ("e*v", lambda: e*v), ("q*v", lambda: q*v), ("v*v", lambda: v*v), ("v.dot", lambda: v.dot_product(vector([0, 1]))), ("matrix([v, v])", lambda: matrix([v, v])), ("sum", lambda: sum(v))]:
        show(n + " " + k, f)
# two operands over different rings: the result is over the ring where they meet, also where no entry shows it
I = [[1, 0], [0, 1]]; N = [[1, 2], [3, 4]]
P = {"T": matrix([[t, 1], [0, 1]]), "X": matrix([[x, 1], [2, 3]]), "G": matrix([[g, h], [1, 2]]), "W": matrix([[z, 1], [2, 3]]), "vt": vector([t, 1]), "vx": vector([x, 1])}
M = {"QQ": matrix(QQ, I), "K": matrix(K, I), "RR": matrix(RR, N), "AA": matrix(AA, N), "GF(7)": matrix(GF(7), N), "ZZ": matrix(ZZ, N), "W": P["W"]}
V = {"QQ^2": vector(QQ, [1, 2]), "K^2": vector(K, [1, 2]), "RR^2": vector(RR, [1, 2]), "ZZ^2": vector([1, 2])}
for i in ["T", "X", "G", "W"]:
    for j in M:
        for o, f in [("+", operator.add), ("*", operator.mul)]:
            show(i + " " + o + " " + j, lambda: f(P[i], M[j]))
        show(j + "*" + i, lambda: M[j]*P[i])
    for j in V:
        show(i + "*" + j, lambda: P[i]*V[j]); show(j + "*" + i, lambda: V[j]*P[i])
for i in ["vt", "vx"]:
    for j in V:
        show(i + " - " + j, lambda: P[i] - V[j]); show(i + "." + j, lambda: P[i]*V[j])
    for j in ["QQ", "K", "RR", "AA", "ZZ"]:
        show(j + "*" + i, lambda: M[j]*P[i]); show(i + "*" + j, lambda: P[i]*M[j])
S = {"QQ(1)": QQ(1), "K(1)": K(1), "GF(7)(1)": GF(7)(1), "x": x, "t": t, "z": z, "g": g, "1/x": 1/x}
for c in S:
    for i in ["T", "X", "vx"]:
        show(c + "*" + i, lambda: S[c]*P[i])
    for j in ["QQ", "K", "ZZ"]:
        if c in ("x", "t", "z", "g", "1/x"):
            show(c + "*" + j, lambda: S[c]*M[j]); show(j + "^2*" + c, lambda: V[j + "^2"]*S[c])
show("K + 1/x", lambda: M["K"] + 1/x); show("X/K(1)", lambda: P["X"]/K(1)); show("K^2/x", lambda: V["K^2"]/x)
show("x - X", lambda: x - P["X"]); show("1 - T", lambda: 1 - P["T"]); show("K^2*(1/g)", lambda: V["K^2"]*(1/g)); show("vx*(2 x 0)", lambda: P["vx"]*P["X"][:, 0:0]); show("X*(2 x 0)", lambda: P["X"]*P["X"][:, 0:0])
# parts without entries, and assignment
E0 = P["X"][:, 0:0]; E1 = P["X"][0:0, :]
for n, f in [("E0", lambda: E0), ("E1", lambda: E1), ("transpose", lambda: E0.transpose()), ("-E0", lambda: -E0), ("E0 + E0", lambda: E0 + E0), ("s*E0", lambda: s*E0), ("E0*E1", lambda: E0*E1), ("E1*vx", lambda: E1*P["vx"]), ("row", lambda: E0.row(0)), ("column", lambda: E1.column(0)),
             ("augment", lambda: E0.augment(E0)), ("stack", lambda: E1.stack(E1)), ("X | E0", lambda: P["X"].augment(E0)), ("vx[0:0]", lambda: P["vx"][0:0])]:
    show(n, f)
def put(m, i, c):
    m = copy(m); m[i] = c; return m
for n, c in [("5", 5), ("1/2", 1/2), ("s", s), ("x^2", x^2), ("1/x", 1/x)]:
    show("m[0,1] = " + n, lambda: put(P["X"], (0, 1), c)); show("v[1] = " + n, lambda: put(P["vx"], 1, c))
# fractions over ZZ hold the rationals: which ring a rational operand gives
Z1 = vector([1/t, 1]); g2 = ZZ['g, h'].gen(0); Z2 = vector([1/g2, 1])
for n, f in [("Z1/2", lambda: Z1/2), ("1/2*Z1", lambda: 1/2*Z1), ("QQ^2/t", lambda: V["QQ^2"]/t), ("[1/t, 1/2]", lambda: vector([1/t, 1/2])), ("M + QQ", lambda: matrix([[1/t, 1], [2, t]]) + M["QQ"]),
             ("Z2/2", lambda: Z2/2), ("1/2*Z2", lambda: 1/2*Z2), ("QQ^2/g", lambda: vector([1/2, 1])/g2), ("[1/g, 1/2]", lambda: vector([1/g2, 1/2])), ("K^2/g", lambda: V["K^2"]/g2)]:
    show(n, f)
