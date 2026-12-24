# Discriminants of cyclotomic fields: n = 1..60 (n = 2 mod 4 included, where Q(zeta_n) = Q(zeta_(n/2))),
# some larger and prime-power orders, the maximal order's, and a field built with another name.
for n in range(1, 61):
    print(n, CyclotomicField(n).discriminant())
for n in (64, 81, 97, 100, 105, 121, 128, 210, 243, 256):
    K = CyclotomicField(n)
    print(n, K.degree(), K.discriminant())
print(CyclotomicField(12).maximal_order().discriminant(), CyclotomicField(9, 'w').discriminant())
print(CyclotomicField(15).absolute_discriminant(), CyclotomicField(16).disc())
for n in (-1, -3, -4):
    try:
        print(n, CyclotomicField(n).discriminant())
    except ValueError as e:
        print(n, "ValueError", e)
for n in (3.5, 7/2, 6/2, 4.0):
    try:
        print(repr(n), CyclotomicField(n), CyclotomicField(n).discriminant())
    except TypeError as e:
        print(repr(n), "TypeError", e)
