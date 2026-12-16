# Polynomial strings, evaluation, dicts and implementation= over QQ, ZZ and a number field, as Sage 10.10
# (Codex's review of #11295: decimal and leading-zero literals, exact quotients and exponents,
# f(2, x=None), dict exponent keys, unhashable and sparse implementations)
def show(label, f):
    try:
        r = f()
        print(label, r, "|", parent(r))
    except Exception as e:
        print(label, type(e).__name__)
K = NumberField(QQ['t']('t^2-2'), 'a')
R = K['x']
show("1 R('0.5')", lambda: R("0.5"))
show("1 R('x+0.1')", lambda: R("x+0.1"))
show("1 QQx('x+0.25')", lambda: QQ['x']("x+0.25"))
show("1 ZZx('x+1.0')", lambda: ZZ['x']("x+1.0"))
show("1 ZZx('x+0.5')", lambda: ZZ['x']("x+0.5"))
show("1 R('1e-3*x')", lambda: R("1e-3*x"))
for B in (QQ, ZZ):
    show("2 %s quotient" % B, lambda: B['x']("(x^2-1)/(x-1)"))
    show("2 %s non-exact quotient" % B, lambda: B['x']("(x^2+1)/(x-1)"))
show("2 R quotient", lambda: R("(x^2-1)/(x-1)"))
show("3 ZZ dict 1/2", lambda: ZZ['x']({0: QQ(1)/2, 2: 1}))
show("3 ZZ dict 2/2", lambda: ZZ['x']({0: QQ(2)/2, 2: 1}))
show("4 R 2^(0)", lambda: R("2^(1/10+2/10-3/10)"))
show("4 QQx x^(4/2)", lambda: QQ['x']("x^(4/2)"))
show("4 ZZx x^(4/2)", lambda: ZZ['x']("x^(4/2)"))
show("4 QQx x^(3/2)", lambda: QQ['x']("x^(3/2)"))
f = R.gen() + 1
show("5 f(2, x=None)", lambda: f(2, x=None))
show("5 QQ f(2, x=None)", lambda: (QQ['x'].gen() + 1)(2, x=None))
show("5 ZZ f(2, x=None)", lambda: (ZZ['x'].gen() + 1)(2, x=None))
show("5 f(x=None)", lambda: f(x=None))
show("6 R {True: 1}", lambda: R({True: 1}))
show("6 R {(2,): 1}", lambda: R({(2,): 1}))
show("6 QQx {QQ(2): 1}", lambda: QQ['x']({QQ(2): 1}))
show("6 QQx {QQ(1/2): 1}", lambda: QQ['x']({QQ(1)/2: 1}))
show("6 QQx {(1,2): 1}", lambda: QQ['x']({(1, 2): 1}))
for B in (K, QQ, ZZ):
    show("7 %s impl []" % B, lambda: PolynomialRing(B, 'u', implementation=[]))
    show("8 %s sparse invalid" % B, lambda: PolynomialRing(B, 'u', sparse=True, implementation='invalid'))
for B in (R, QQ['x'], ZZ['x']):
    show("9 x+001", lambda: B("x+001"))
show("9 x^002", lambda: QQ['x']("x^002"))
