# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    for n, k in [(RealField(8)(2048), QQ(1)/2), (RR(2)^54, QQ(1)/2),
                 (RR(2)^54, QQ(3)/2), (RR(10.5), QQ(1)/2),
                 (RR('NaN'), 0), (RR('NaN'), 1), (RR(3.5), 2.0), (3, '2'),
                 (RR(100), 1/2), (RR(11.25), 1/4), (RR(-1.5), 1/2),
                 (RealField(6)(256), 3/2), (RealField(9)(512), 3/2),
                 (RealField(8)(128), 1/2), (RealField(10)(3/2), 5/2),
                 (RealField(80)(1)/3, QQ(1)/3), (QQ(1)/3, RealField(80)(4)/3),
                 (QQ(39)/5, RealField(4)(-1/5)), (257, RealField(8)(1/2)),
                 (2^53+1, RR(1/2)), (RR(1)/3, RealField(80)(1)/3),
                 (RDF(2)^54, QQ(5)/2), (RR(2)^64, 2^64),
                 (RR(2)^66, 3*2^64-1), (RDF(-5), 2^64), (RR(-2), 2^64-1),
                 (RR(1), 2^80), (RR(-4), -2^80), (QQ(1)/3, RDF('NaN')),
                 (RealField(80)(5), RDF('inf')), (RR(2), RealField(80)('inf')),
                 (5, bytearray(b'0x2')), (7, RR('NaN'))]:
        try:
            ans = binomial(n, k)
            print(ans, parent(ans))
        except Exception as err:
            print(type(err).__name__, str(err))
except Exception as err:
    print(type(err).__name__, str(err))
