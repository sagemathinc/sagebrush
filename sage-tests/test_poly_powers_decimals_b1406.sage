# Polynomial strings: chained and fractional powers, decimal literals as Sage reads them, mixed dict keys and
# sparse implementations, as Sage 10.10 (Codex's final round on #11295)
def show(label, f):
    try:
        r = f()
        print(label, r, "|", parent(r))
    except Exception as e:
        print(label, type(e).__name__)
K = NumberField(QQ['t']('t^2-2'), 'a')
R = K['x']
for s in ["2^-2^2", "x^-2^2", "x^2.0", "x^(0.5+0.5)", "x^1e1", "1e23", "0.123456789*1000000000-123456789", "2^3^2", "-2^2", "(x+1)^2^1", "x^2^-1", "a^2", "(a+1)^(4/2)", "x^(1/2)"]:
    show("R " + s, lambda: R(s))
show("GF7 1^(1/2)", lambda: GF(7)['x']("1^(1/2)"))
show("GF7 4^(1/2)", lambda: GF(7)['x']("4^(1/2)"))
show("QQ 4^(1/2)", lambda: QQ['x']("4^(1/2)"))
show("QQ 8^(2/3)", lambda: QQ['x']("8^(2/3)"))
show("QQ (x+1)^(2)^(1)", lambda: QQ['x']("(x+1)^(2)^(1)"))
show("R {(1,):2, 1:3}", lambda: R({(1,): 2, 1: 3}))
show("R {0:3, (1,):2}", lambda: R({0: 3, (1,): 2}))
show("R {(0,):3, (1,):2}", lambda: R({(0,): 3, (1,): 2}))
show("sparse singular", lambda: str(PolynomialRing(QQ, 'u', sparse=True, implementation='singular').gen()^2))
show("sparse invalid", lambda: PolynomialRing(QQ, 'u', sparse=True, implementation='invalid'))
show("sparse ZZ FLINT", lambda: str(PolynomialRing(ZZ, 'u', sparse=True, implementation='FLINT').gen()^2))
show("sparse K singular", lambda: str(PolynomialRing(K, 'u', sparse=True, implementation='singular').gen()^2))
