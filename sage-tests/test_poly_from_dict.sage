# A univariate polynomial from a dict {exponent: coefficient}, over a number field, QQ, ZZ, GF(q) and RR;
# a negative or non-integer exponent is refused.  Sage's answers.
K.<a> = NumberField(QQ['t']('t^2-2'))
def show(label, f):
    try:
        v = f(); print(label, "|", v, "|", v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
R.<x> = K[]
show("R({2:1, 0:-2})", lambda: R({2:1, 0:-2}))
show("R({2:1, 0:-2}).factor()", lambda: R({2:1, 0:-2}).factor()[0][0])
show("R({})", lambda: R({}))
show("R({0:a, 3:1/2})", lambda: R({0:a, 3:1/2}))
show("R({1:0})", lambda: R({1:0}))
show("R({ZZ(2):a})", lambda: R({ZZ(2):a}))
show("R({-1:1})", lambda: R({-1:1}))
show("R({'a':1})", lambda: R({'a':1}))
show("R({1/2:1})", lambda: R({1/2:1}))
for B in [QQ, ZZ, GF(7), GF(9,'b'), RR]:
    S.<y> = B[]
    show("%s {2:1,0:-2}" % B, lambda: S({2:1, 0:-2}))
