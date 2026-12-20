# Sage 10.10
x = polygen(QQ, 'x')
for K in [NumberField(f,'a') for f in [x^2+1, x^2+3, x^2+5, 3*x^2+1, x^2-2, x^2-3, x^2-1/2]] + [CyclotomicField(3)]:
    U = K.unit_group()
    print(U.gens(), U.gens_orders(), U.invariants(), U.elementary_divisors(), U.order())
    print(U.torsion_generator(), U.gen().order(), U.gen().value(), U.roots_of_unity())
    print(U.fundamental_units(), U.gens_values(), U.exp([]), U.exp([2,-2]))
    print(U.log(-1), U(-1), U.one(), U.one().value(), U(1).is_one())
    for z in U.roots_of_unity():
        print(U.log(z), U.exp(U.log(z)), U(z).value())
    for v in [0, 2, K(1)/2]:
        try:
            U.log(v)
        except Exception as exc:
            print(type(exc).__name__)
for f in [x^2-2, x^2-3, x^2-x-1]:
    K = NumberField(f,'a')
    U = K.unit_group(proof=False)
    t, u = U.gens()
    print(u.order(), t*u^-3, (u/t).exponents(), (~t)^2)
    for k in [-73,-2,-1,0,1,2,37]:
        v = U.exp([3,k])
        print(k, U.log(v), U(v).value() == v, U(v) == t*u^k)
    # Non-integral even though the norm is one.
    a = K.gen()
    try:
        U.log((a+5)/(a.trace()-a+5))
    except Exception as exc:
        print(type(exc).__name__)
for K in [NumberField(x^3-2,'a'), NumberField(x^4+1,'a'), CyclotomicField(5), CyclotomicField(8), CyclotomicField(12)]:
    U = K.unit_group()
    print(U.gens(), U.gens_orders(), U.torsion_generator().value(), U.log(-1), U.exp([1]))
