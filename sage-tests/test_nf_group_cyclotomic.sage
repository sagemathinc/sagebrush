# Sage 10.10
x = polygen(QQ,'x')
for K in [CyclotomicField(n) for n in (5,8,10,12)] + [NumberField(x^4+1,'a')]:
    U = K.unit_group()
    print(K.units(), U.gens_values(), U.log(K.gen()))
    for k in [-9,-1,1,14]:
        v = U.exp([-3,k])
        print(v, U.log(v), U(v).value() == v)
K = NumberField(x^3-3*x+1,'a')
print(K.narrow_class_group())
for f in [x^3-2,x^4-2]:
    K = NumberField(f,'a')
    U = K.S_unit_group(S=[K.prime_above(2)])
    print(U.gen(U.rank()).value(), U.log(K.gen()))
