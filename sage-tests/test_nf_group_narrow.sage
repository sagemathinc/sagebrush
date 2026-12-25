# Sage 10.10. In particular 15 and 34 have equal ordinary invariants
# and different narrow groups of order four.
x = polygen(QQ,'x')
for f in [x^2-d for d in [-1,-65,2,3,15,34,79,210]] + [x^3-11, x^4-2, x^6+x+1]:
    K = NumberField(f,'a')
    N = K.narrow_class_group()
    print(N, N.order(), N.gens(), N.invariants(), N.elementary_divisors())
    print([g.order() for g in N.gens()], N.one())
try:
    K.hilbert_class_field()
except Exception as exc:
    print(type(exc).__name__)
try:
    QuadraticField(-5).hilbert_class_field()
except Exception as exc:
    print(type(exc).__name__)
