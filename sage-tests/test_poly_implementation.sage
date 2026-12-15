# PolynomialRing(B, 'u', implementation=...) over a number field, QQ and ZZ: Sage's known implementations
# are accepted, any other is refused with a ValueError (an invalid one was ignored).  Sage's answers.
K.<a> = NumberField(QQ['t']('t^2-2'))
for B in [K, QQ, ZZ, QuadraticField(-1,'i'), CyclotomicField(5)]:
    for imp in [None, 'generic', 'FLINT', 'NTL', 'GF2X', 'singular', 'invalid']:
        try: PolynomialRing(B, 'u', implementation=imp); r = "ok"
        except Exception as e: r = "ERR %s" % type(e).__name__
        print(B, '|', imp, '|', r)
try: print(PolynomialRing(K, 'u', implementation='invalid')([1,0,1]).factor())
except Exception as e: print("ERR", type(e).__name__)
print(PolynomialRing(K, 'u', implementation='generic')([1,0,1]).factor())
