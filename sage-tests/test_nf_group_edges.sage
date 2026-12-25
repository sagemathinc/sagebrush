# Sage 10.10
x = polygen(QQ,'x')
for d in [-5,-23,-21,2]:
    K = NumberField(x^2-d,'a')
    C, U = K.class_group(), K.unit_group()
    print(C.one() == 1, U.one() == 1, U.log(U.gen()), U.log(U.one()))
# Compare the two conjugate primes, including p=2 and a prime of order 3.
# A generator of P^e is unique up to units. These fields have only +/-1.
# Pin the square to distinguish the conjugate ideals without fixing the sign.
# (d, prime index)      Sage 10.10           Sagebrush
# (-5,0)                a - 2                -a + 2
# (-21,0)               a + 2                -a - 2
# (-23,1)               1/2*a - 3/2          -1/2*a + 3/2
# (-15,1)               1/2*a + 1/2          -1/2*a - 1/2
for d,p in [(-5,3),(-21,5),(-23,2),(-15,2)]:
    K = NumberField(x^2-d,'a')
    for P in K.primes_above(p):
        U = K.S_unit_group(S=[P])
        v = U.gen(1).value()
        print(P, v^2, v.norm(), U.log(1/v), U.log(U.gen(1)))
        try:
            U.log(p)
        except Exception as exc:
            print(type(exc).__name__)
