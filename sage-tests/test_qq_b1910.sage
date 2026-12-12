# QQ(x) and QQ(x, base) conversions (audit B1910): an int subclass in a
# tuple by its value, a decimal literal of more than 15 digits, a base after
# a non-string, and str and bytes subclasses by their characters.
def show(label, f):
    try:
        r = f()
        print(label, r, parent(r))
    except Exception as e:
        print(label, type(e).__name__)

class I(int):
    __int__ = lambda self: 3
class S(str):
    translate = lambda self, table: '2/3'
    split = lambda self, *a: ['2', '3']
class B(bytes):
    decode = lambda self, *a, **k: '2/3'

show("tuple I(2)/1", lambda: QQ((I(2), 1)))
show("tuple 1/I(2)", lambda: QQ((1, I(2))))
show("tuple I(6)/I(4)", lambda: QQ((I(6), I(4))))
show("Rational tuple I(2)/1", lambda: Rational((I(2), 1)))

show("literal 5000000000000000.1", lambda: QQ(5000000000000000.1))
show("literal 1.0000000000000002", lambda: QQ(1.0000000000000002))
show("literal 0.30000000000000004", lambda: QQ(0.30000000000000004))
show("literal 123456789.12345678", lambda: QQ(123456789.12345678))
show("literal 3.14159265358979323", lambda: QQ(3.14159265358979323))
show("literal 0.333333333333333333", lambda: QQ(0.333333333333333333))
show("literal 9007199254740993.5", lambda: QQ(9007199254740993.5))
show("literal 1e-20", lambda: QQ(1e-20))

show("QQ(1/2, 2)", lambda: QQ(QQ('1/2'), 2))
show("QQ(2/3, 0)", lambda: QQ(2/3, 0))
show("QQ(1/2, 7)", lambda: QQ(1/2, 7))
show("QQ(0.5, 0)", lambda: QQ(0.5, 0))
show("QQ(2, 3)", lambda: QQ(2, 3))
show("QQ(int 2, int 3)", lambda: QQ(int(2), int(3)))

show("str subclass", lambda: QQ(S('1/2')))
show("str subclass base 16", lambda: QQ(S('1/ff'), 16))
show("bytes subclass", lambda: QQ(B(b'1/2')))
show("Rational str subclass", lambda: Rational(S('1/2')))
