# Sage 10.10. The ideal of a product of class group generators lies in that class,
# in groups whose cyclic factors have different orders.
import itertools
x = polygen(QQ, 'x')
for d in [21, 105, 161, 185, 470, 861, 1265]:
    C = NumberField(x^2 + d, 'a').class_group()
    gs, inv = C.gens(), C.invariants()
    ok = n = 0
    for e in itertools.product(*[range(k) for k in inv]):
        c = prod((g^k for g, k in zip(gs, e)), C.one())
        ok += C(c.ideal()) == c and c.ideal().is_principal() == (not any(e))
        n += 1
    print(d, inv, ok, n)
