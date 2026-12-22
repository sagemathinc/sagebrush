# A constant polynomial applied to a ring element keeps the common parent (B37 F2), and the zero polynomial
# over a number field is squarefree (B37 F1): each row as Sage 10.10 prints it, a refusal as its type and message.
def show(l, f):
    try:
        r = f()
        print(l, "|", r, "|", parent(r))
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

R.<x> = QQ[]; S.<y> = QQ[]; Z.<z> = ZZ[]
t = polygen(QQ, 't'); K.<a> = NumberField(t^2 - 2); N.<w> = K[]
L.<b> = NumberField(t^3 - 2); C.<u> = L[]
M = matrix(QQ, [[1, 2], [3, 4]])
# (arguments of the polynomial's own coefficient family: a mixed-base pushout, such as QQ with ZZ[z] or a number
# field with QQ[x], is the parent model's, coercion M2/M4, not this)
cases = [
    ([("R(0)", R(0)), ("R(3)", R(3)), ("R(1/2)", R(1/2)), ("R(x+2)", x + 2)],
     [("x", x), ("x+1", x + 1), ("y", y), ("3", 3), ("1/2", 1/2), ("R(0)", R(0)), ("M", M)]),
    ([("Z(0)", Z(0)), ("Z(2)", Z(2)), ("Z(z+2)", z + 2)], [("z", z), ("z^2+1", z^2 + 1), ("3", 3), ("Z(0)", Z(0))]),
    ([("N(0)", N(0)), ("N(1)", N(1)), ("N(a)", N(a)), ("N(a+1/3)", N(a + 1/3)), ("N(w+a)", w + a)],
     [("w", w), ("w^2", w^2), ("3", 3), ("1/2", 1/2), ("a", a), ("N(0)", N(0)), ("w+a", w + a)]),
    ([("C(0)", C(0)), ("C(b^2)", C(b^2)), ("C(u-b)", u - b)], [("u", u), ("u^3", u^3), ("b", b), ("2", 2)]),
]
for fs, args in cases:
    for name, f in fs:
        for an, arg in args:
            show("%s(%s)" % (name, an), lambda: f(arg))
        show("%s(its gen).degree()" % name, lambda: f(f.parent().gen()).degree())
for name, P in [("N", N), ("C", C)]:
    for c in [0, 1, 2, a if P is N else b]:
        show("%s(%s).is_squarefree()" % (name, c), lambda: P(c).is_squarefree())
show("R(0).is_squarefree()", lambda: R(0).is_squarefree())
show("Z(0).is_squarefree()", lambda: Z(0).is_squarefree())
