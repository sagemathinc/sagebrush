# A constant polynomial evaluated at a matrix, a vector or None (round two of #2599's review): a square matrix gives
# c times its identity, a rectangular one is refused (R(0) is false), None gives the polynomial itself,
# and R(0) at a vector is false.  Sage 10.10's answers.
R.<x> = QQ[]
Z.<z> = ZZ[]

def show(label, f):
    try:
        v = f()
        print(label, "|", v if isinstance(v, bool) or not hasattr(v, "parent") else (v, v.parent()))
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

A = matrix(QQ, 2, 3)
B = matrix(QQ, [[1, 2], [3, 4]])
V = vector(QQ, [1, 2])
show("R(1/2)(A)", lambda: R(1/2)(A))
show("Z(3)(A)", lambda: Z(3)(A))
show("bool Z(0)(A)", lambda: bool(Z(0)(A)))
T = matrix(RDF, [[RDF('Infinity'), 1]])
show("bool Z(0)(T)", lambda: bool(Z(0)(T)))
show("R(1/2)(B)", lambda: R(1/2)(B))
show("Z(0)(B)", lambda: Z(0)(B))
show("R(0)(None)", lambda: R(0)(None))
show("R(3)(None)", lambda: R(3)(None))
show("bool R(0)(None)", lambda: bool(R(0)(None)))
show("bool Z(0)(V)", lambda: bool(Z(0)(V)))
show("R(2)(x)", lambda: R(2)(x))
