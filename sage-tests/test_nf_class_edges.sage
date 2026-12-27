# Principal ideals of large class groups, S-unit groups with proof=False, class
# products and the zero ideal.
x = polygen(QQ, 'x')
for d in [10000121, 1000003, 57, 5, 23, 14]:
    K = NumberField(x^2 + d, 'a'); a = K.gen()
    for I in [K.ideal(a), K.ideal(2, 4), K.ideal(d, a), K.ideal(6, 2*a + 2), K.ideal(9, 3*a), K.ideal(1/3, a/3)]:
        P = I.gens_two()
        J = K.ideal(P)
        print(d, J.is_principal(), J.ideal_class_log() if J.is_principal() else '-', K.class_group()(J).is_one() if J.is_principal() else '-')
K = NumberField(x^2 + 1000003, 'a'); P = K.prime_above(1000003); K.class_number(); print(P.is_principal(), K.prime_above(5).is_principal())
K = NumberField(x^2 + 10000121, 'a'); P = K.prime_above(10000121); print(P.ideal_class_log(), K.class_group()(P).is_one())
K = NumberField(x^2 - 2*(2^89-1)^2, 'a'); U = K.S_unit_group(proof=False, S=K.primes_above(7)); print(U.rank(), U.exp(U.log(7)) == 7)
for d in [57, 21, 30]:
    C = NumberField(x^2 + d, 'a').class_group(); g = prod(C.gens()); print(C.invariants(), C(g.ideal()) == g, g.is_one(), (g*g).is_one())
try:
    NumberField(x^2 + 5, 'a').ideal(0).ideal_class_log(); print('no error')
except Exception:
    print('error')
K = CyclotomicField(15); z = K.gen(); print([u.multiplicative_order() for u in [z, -z, z^3, z^5, K(1), K(-1), K(0), K(2), 1/z, z + 1, K(1/2)]])
