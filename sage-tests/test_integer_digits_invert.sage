# Integer digits of negative numbers, ~n as the inverse, and valuation of zero (B39 F1-F3): each row as Sage 10.10
# prints it, a refusal as its type and message.
def show(l, f):
    try:
        r = f()
        # (infinity's parent is the parent model's, B22: coercion M1)
        p = "" if repr(r) == "+Infinity" else parent(r) if not isinstance(r, (list, tuple)) else type(r).__name__
        print(l, "|", r, "|", p)
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for n in [0, 1, -1, 7, -7, 10, -10, 123, -123, 255, -255, 2^70 + 5, -(2^70 + 5)]:
    for b in [2, 3, 10, 16, 2^20]:
        show("ZZ(%d).digits(%d)" % (n, b), lambda: ZZ(n).digits(b))
    show("ZZ(%d).digits(2, digits='01')" % n, lambda: ZZ(n).digits(2, digits="01"))
    show("sum of digits*base^i == n for %d" % n, lambda: sum(d * 10^i for i, d in enumerate(ZZ(n).digits())) == n)
for b in [1, 0, -2]:
    show("ZZ(7).digits(%d)" % b, lambda: ZZ(7).digits(b))
    show("ZZ(-7).digits(%d)" % b, lambda: ZZ(-7).digits(b))

for n in [1, -1, 2, -2, 3, -3, 12, 2^64, -(2^65 + 1), 0]:
    show("~ZZ(%d)" % n, lambda: ~ZZ(n))
    show("~%d (literal)" % n, lambda: ~n)
a = 5
show("a = 5; ~a", lambda: ~a)
show("~(2^2)", lambda: ~(2^2))
show("~2^2", lambda: ~2^2)
show("-~3", lambda: -~3)
show("~~5", lambda: ~~5)
show("~(1/3)", lambda: ~(1/3))
show("~QQ(4)", lambda: ~QQ(4))
# (a Python int's ~ is Python's, in Sage; here int and Integer are one type, B22 F1: coercion M1, so no row)
print("~True |", ~True)
show("~QQ(-2/3)", lambda: ~QQ(-2/3))
show("~QQ(0)", lambda: ~QQ(0))

for n in [0, 1, 48, -48, 3/8]:
    for p in [2, 3, 5, 1, 0, -2, 4]:
        show("valuation(%s, %s)" % (n, p), lambda: valuation(n, p))
for n in [0, 48]:
    for p in [2, 1, -2]:
        show("ZZ(%d).valuation(%d)" % (n, p), lambda: ZZ(n).valuation(p))
show("valuation(0, 5/2)", lambda: valuation(0, 5/2))
show("valuation(QQ(0), 3)", lambda: valuation(QQ(0), 3))
show("valuation(True, 2)", lambda: valuation(True, 2))
