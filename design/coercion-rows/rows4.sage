import operator
cm = sage.structure.element.get_coercion_model()
t = QQ['t'].gen()
cases = [
 ("ZZ[x] + QQ", ZZ['x'], QQ, operator.add),
 ("ZZ[x] * QQ", ZZ['x'], QQ, operator.mul),
 ("Mat(ZZ,2) * QQ[t]", MatrixSpace(ZZ,2), QQ['t'], operator.mul),
 ("Mat(ZZ,2) + QQ[t]", MatrixSpace(ZZ,2), QQ['t'], operator.add),
 ("ZZ^2 * QQ[t]", ZZ^2, QQ['t'], operator.mul),
 ("QQ[t] * ZZ^2", QQ['t'], ZZ^2, operator.mul),
 ("Mat(ZZ,2) * ZZ^2", MatrixSpace(ZZ,2), ZZ^2, operator.mul),
 ("Mat(ZZ,2) * QQ^2", MatrixSpace(ZZ,2), QQ^2, operator.mul),
 ("Zmod(6)[t] * Zmod(10)", Zmod(6)['t'], Zmod(10), operator.mul),
 ("RR * ZZ[x]", RR, ZZ['x'], operator.mul),
 ("QQ[t] * Mat(GF(5),2)", QQ['t'], MatrixSpace(GF(5),2), operator.mul),
]
for label, R, S, op in cases:
    print("==", label)
    try:
        cm.explain(R, S, op)
    except Exception as e:
        print("  ->", type(e).__name__, str(e).split(chr(10))[0])
