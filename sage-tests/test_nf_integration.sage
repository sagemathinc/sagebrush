# Sage 10.10. The prime, its lattice and a fractional multiple have the
# same class. Conjugation inverts it, including in the order-three case.
x = polygen(QQ, 'x')
for d,p in [(-5,3), (-21,5), (-23,2), (-15,2)]:
    K = NumberField(x^2-d, 'a')
    C = K.class_group()
    P,Q = K.primes_above(p)
    I = K.ideal(P.basis())
    print(P.basis(), Q.basis(), C(P), C(Q))
    print(C(I) == C(P), C(I).ideal() == I, C(P*Q) == C.one(), C(P/Q) == C(P)^2)
    print(C(I/K.ideal(3)) == C(P), C(~I) == C(Q), C(I^2) == C(P)^2)
    # Test the actual conjugate prime via its lattice, independent of
    # the sign of the S-unit generator (see test_nf_group_edges).
    for J in [I, K.ideal(Q.basis())]:
        U = K.S_unit_group(S=[J])
        v = U.gen(1).value()
        print(v^2, K.ideal(v) == J^C(J).order(), U.log(1/v))
K = QuadraticField(-5, 'a')
C = K.class_group()
print(C(K.prime_above(2)), C(K.ideal(2, K.gen()+1)), C(K.ideal(11)))
K = NumberField(x^2-10, 'a')
I = K.ideal(2,K.gen())
print(K.class_group()(I), K.class_group()(I^2))
# A ramified prime can divide the leading coefficient of the norm form.
# Scaling by a principal factor must also preserve the character.
for d,p in [(10,5), (15,3), (34,2), (65,5)]:
    K = NumberField(x^2-d, 'a')
    P = K.prime_above(p)
    C = K.class_group()
    print(C(P).order(), C(P^2).order(), C(P*K.ideal(5)).order(), C(~P).order())
# For -31 Sage 10.10 chooses (2, (a+1)/2) and Sagebrush (2, (a-1)/2).
# The two nonidentity classes are inverses and both generate C3.
K = NumberField(x^2+31, 'a')
C = K.class_group()
P,Q = K.primes_above(2)
print(C(P).order(), C(Q) == ~C(P), C.gen() in (C(P), C(Q)))
# At -7 the principal generators differ by the unit -1. Sage 10.10
# displays (-a+1)/2 and Sagebrush (a-1)/2 for the first prime above 2.
K = NumberField(x^2+7, 'a')
a = K.gen()
print(K.ideal((-a+1)/2) == K.prime_above(2) == K.ideal((a-1)/2))
# Splitting, ramification and inertia from prime lattices.
K = NumberField(x^2-2, 'a')
G = K.galois_group()
for p in [2,3,7]:
    P = K.prime_above(p)
    I = K.ideal(P.basis())
    print(G.decomposition_group(I).order(), G.inertia_group(I).order(), K.hilbert_symbol(3,p,I))
# Polynomial coefficients can end before the last power of the generator.
T = NumberField([x^2-3,x^2-2], 'b,a')
b,a = T.gens()
A = T.absolute_field('z')
f,g = A.structure()
for u in [T(0), T(1), b-a, (b-a)^2, (a*b+1)/3]:
    print(g(u), f(g(u)) == u)
try:
    A([1,2])
except Exception as e:
    print(type(e).__name__)
