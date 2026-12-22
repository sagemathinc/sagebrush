# A constant polynomial over a number field converts into the field (any number field when it is
# rational), QQ and ZZ; a non-constant one is refused.  A number field element converts into ZZ when
# it is an integer.  Sage's answers.
K.<a> = NumberField(QQ['t']('t^2-2'))
L.<b> = NumberField(QQ['t']('t^3-3'))
def show(label, f):
    try:
        v = f(); print(label, "|", v, "|", v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
R.<x> = K[]
show("K(R(2))", lambda: K(R(2)))
show("K(R(a))", lambda: K(R(a)))
show("K(R(0))", lambda: K(R(0)))
show("K(x)", lambda: K(x))
show("K(x+a)", lambda: K(x + a))
show("L(R(2))", lambda: L(R(2)))
show("QQ(R(2))", lambda: QQ(R(2)))
show("QQ(R(1/3))", lambda: QQ(R(1/3)))
show("ZZ(R(2))", lambda: ZZ(R(2)))
show("QQ(R(a))", lambda: QQ(R(a)))
show("ZZ(R(a))", lambda: ZZ(R(a)))
show("ZZ(R(1/2))", lambda: ZZ(R(1/2)))
F = (K(R(2))*x^2 + 1).factor(); print("(K(R(2))*x^2 + 1).factor() |", F, "|", F.unit())
S.<y> = L[]
show("L(S(b))", lambda: L(S(b)))
show("K(S(2))", lambda: K(S(2)))
show("K(S(b))", lambda: K(S(b)))
show("ZZ(K(3))", lambda: ZZ(K(3)))
show("ZZ(K(1/2))", lambda: ZZ(K(1/2)))
show("ZZ(a)", lambda: ZZ(a))
show("QQ(K(2))", lambda: QQ(K(2)))
Q.<z> = QQ[]
show("K(Q(3))", lambda: K(Q(3)))
show("K(z^2)", lambda: K(z^2))
