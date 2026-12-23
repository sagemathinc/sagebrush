# Sage 10.10. The class group lists the larger factors first, the
# elementary divisors in divisibility order.
x = polygen(QQ, 'x')
for d in [-1, -23, -65, -2184]:
    C = NumberField(x^2-d, 'a').class_group()
    print(C.invariants(), C.elementary_divisors(), C.gens_orders(), C.exponent())

# Fundamental units are defined up to sign and inversion. Keep the
# positive expanding generator, and compare it with Sage 10.10's choice.
# d      Sage 10.10                Sagebrush
# 5      -1/2*a + 1/2              1/2*a + 1/2
# 10     -a - 3                    a + 3
# 13     -1/2*a + 3/2              1/2*a + 3/2
# 17     -a + 4                    a + 4
# 61      5/2*a - 39/2             5/2*a + 39/2
for d, b, c in [(5,-1,1), (10,-2,-6), (13,-1,3), (17,-2,8), (61,5,-39)]:
    for K in [NumberField(x^2-d, 'a'), QuadraticField(d)]:
        v = (b*K.gen() + c)/2
        u, = K.units(proof=True)
        print(d, u in (v, -v, ~v, -~v), u.norm(), abs(u.trace()))
