# QQ(x, base) base checks and dispatch, and long decimal literals' endpoints, as Sage 10.10 (Codex's review of #12814)
def show(label, f):
    try:
        r = f()
        print(label, r, parent(r))
    except Exception as e:
        print(label, type(e).__name__)
class J(int):
    pass
show('QQ(5000000000000000.9)', lambda: QQ(5000000000000000.9))
show('QQ(-5000000000000000.1)', lambda: QQ(-5000000000000000.1))
show('QQ(9007199254740992.8)', lambda: QQ(9007199254740992.8))
show('Rational(5000000000000000.9)', lambda: Rational(5000000000000000.9))
show("QQ(QQ('1/2'), '2')", lambda: QQ(QQ('1/2'), '2'))
show("QQ(None, 'x')", lambda: QQ(None, 'x'))
show("QQ(0.5, '0')", lambda: QQ(0.5, '0'))
show("QQ('10', base=None)", lambda: QQ('10', base=None))
show("QQ((2,3), base='2')", lambda: QQ((2,3), base='2'))
show("QQ(QQ('1/2'), -2)", lambda: QQ(QQ('1/2'), -2))
show("QQ(QQ('1/2'), 2**32)", lambda: QQ(QQ('1/2'), 2**32))
show('QQ(J(0), 2)', lambda: QQ(J(0), 2))
show('QQ(J(2), 2)', lambda: QQ(J(2), 2))
show('QQ(complex(2), 2)', lambda: QQ(complex(2), 2))
show('QQ(2, 3)', lambda: QQ(2, 3))
show('QQ(Integer(2), 2)', lambda: QQ(Integer(2), 2))
show("QQ('10', 2)", lambda: QQ('10', 2))
show('QQ(1/2, 7)', lambda: QQ(1/2, 7))
show('QQ(0.5, 0)', lambda: QQ(0.5, 0))
