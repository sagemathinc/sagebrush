# A number field element and a polynomial over ZZ or QQ: the arithmetic is in K[x], never the
# polynomial's value at the field's generator (x + a was 2*a).  A vector or a matrix over ZZ or QQ
# times an element is scaled, not read as coordinates; a list or a string is no operand.  Sage's answers.
import operator
def show(label, f):
    try:
        v = f(); print(label, "|", str(v).replace("\n", ";"), "|", v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
R.<x> = QQ[]; Z.<t> = ZZ[]
A.<a> = QuadraticField(2); B.<b> = NumberField(x^3 - 2); C = CyclotomicField(5); c = C.gen()
ops = [("+", operator.add), ("-", operator.sub), ("*", operator.mul), ("/", operator.truediv)]
polys = [("x", x), ("x^2+1/2", x^2 + 1/2), ("t", t), ("3*t^2+2", 3*t^2 + 2), ("R(3)", R(3)), ("Z(0)", Z(0))]
for kn, k in [("a", a), ("b", b + 1), ("c", c)]:
    for fn, f in polys:
        for on, op in ops:
            show("%s %s %s" % (kn, on, fn), lambda: op(k, f))
            show("%s %s %s" % (fn, on, kn), lambda: op(f, k))
        print(kn, "==", fn, "|", bool(k == f), bool(f == k), bool(k != f))
    show(kn + " sum", lambda: sum([x, k, x^2]))
    show(kn + " horner", lambda: (k*t + k)*t + k)
    show(kn + " at", lambda: (x^2 - k*x + 1)(k))
    show(kn + " square", lambda: (x + k)^2)
    # (the entries: the base ring of these products is not checked here)
    print(kn, "vectors |", list(k * vector(QQ, [1, 2])), list(vector(ZZ, [1, 2]) * k))
    print(kn, "matrix |", (k * matrix(QQ, [[1, 2], [3, 4]])).list())
    for on, op in ops:
        show(kn + " " + on + " list", lambda: op(k, [1, 2]))
        show(kn + " " + on + " tuple", lambda: op((1, 2), k))
        show(kn + " " + on + " str", lambda: op(k, "1/2"))
show("(x-a)(x+a)", lambda: (x - a)*(x + a))
show("roots", lambda: (x^2 - a*x - 4).roots()[0][0])
show("K(f) converts", lambda: A(x^2 + x))
show("K(list) converts", lambda: A([1, 2]))
