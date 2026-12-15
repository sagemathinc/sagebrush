# Ordinary decimal literals to QQ (Codex final round on #12814)
def show(label, f):
    try:
        r = f()
        print(label, r, parent(r))
    except Exception as e:
        print(label, type(e).__name__)
show("QQ(0.1)", lambda: QQ(0.1))
show("QQ(2.675)", lambda: QQ(2.675))
show("QQ(1e-20)", lambda: QQ(1e-20))
show("QQ(3.14159)", lambda: QQ(3.14159))
show("QQ(89.99999999999999)", lambda: QQ(89.99999999999999))
show("QQ(99.99999999999999)", lambda: QQ(99.99999999999999))
show("QQ(8.00000000000000001)", lambda: QQ(8.00000000000000001))
show("QQ(8.00000000000000001) == 8", lambda: QQ(8.00000000000000001) == 8)
show("Rational(8.00000000000000001)", lambda: Rational(8.00000000000000001))
show("QQ(0.3333333333333333)", lambda: QQ(0.3333333333333333))
show("QQ(12.5)", lambda: QQ(12.5))
