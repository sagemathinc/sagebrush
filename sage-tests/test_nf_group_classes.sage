# Sage 10.10
x = polygen(QQ,'x')
for d in [-1,-5,-23,-21,2,10,15]:
    K = NumberField(x^2-d,'a')
    C = K.class_group()
    print(C.gens(), C.one(), C.one().ideal(), C.one().order())
    print(C(K.ideal(2)), C(K.ideal(2)).ideal(), C(K.prime_above(2)))
    for g in C.gens():
        print(g, g.ideal(), g.order(), g^2, g^g.order(), C(g.ideal()) == g)
    for i in [-1,C.ngens()]:
        try:
            C.gen(i)
        except Exception as exc:
            print(type(exc).__name__)
K = NumberField(x^2+23,'a')
print(K.primes_above(2))
C = K.class_group()
g = C.gen()
print(~g, g^2 == ~g, g*~g, C(K.prime_above(3)) == g)
