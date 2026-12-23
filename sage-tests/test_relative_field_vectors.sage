# A vector gives a relative field's coordinates over the base field, as a list does.  Sage 10.10's lines.
K.<b> = NumberField(polygen(QQ)^2 - 5); L.<s> = K.extension(polygen(K, 'y')^2 - 3)
for v in (vector([1, 2]), vector(QQ, [1/2, 3]), vector(K, [b, 1]), [1, 2], (b, 2), vector([1, 2, 3]), vector(K, [b])):
    try: print(L(v))
    except (TypeError, ValueError) as z: print(type(z).__name__)
