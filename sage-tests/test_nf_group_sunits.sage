# Sage 10.10
x = polygen(QQ, 'x')
for d in [-1,-3,-5,2,3]:
    K = NumberField(x^2-d, 'a')
    P = K.prime_above(2)
    print(K.S_unit_group(S=[]), K.S_units([]))
    U = K.S_unit_group(S=[P])
    print(U, U.rank(), U.gens(), U.gens_orders())
    print(U.gens_values(), U.fundamental_units(), K.S_units([P]))
    print(U.log(2), U.log(1/2), U.exp([0,1,1]), U(2).value())
    for v in [0,3]:
        try:
            U.log(v)
        except Exception as exc:
            print(type(exc).__name__)
    try:
        K.S_unit_group(S=[K.ideal(6)])
    except Exception as exc:
        print(type(exc).__name__)
for d in [-1,2]:
    K = NumberField(x^2-d,'a')
    S = [K.prime_above(p) for p in (2,3)]
    U = K.S_unit_group(proof=False,S=S)
    print(K.S_units(S), U.gens_values(), U.log(3/4), U.exp(U.log(3/4)))
for f in [x^3-2,x^4-2]:
    K = NumberField(f,'a')
    U = K.S_unit_group(S=[K.prime_above(2)])
    print(U, U.rank(), U.gens_orders())
