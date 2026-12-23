# A fraction of polynomials over one field and a rational element of an unrelated number field: Sage takes that
# element as the rational number. An irrational one has no image, so arithmetic with it is an error.
import operator
K = QuadraticField(3, 'k'); T = K.extension(polygen(K)^2 - 5, 't')
others = [QuadraticField(2, 'w'), NumberField(x^3 - 5, 'd'), CyclotomicField(5), QuadraticField(7, 's').extension(polygen(QQ)^2 - 11, 'v')]
def show(f):
    try: r = f(); return '%r (%r)' % (r, parent(r))
    except (TypeError, ValueError): return "refused"
    except ZeroDivisionError: return "division by zero"
for B in [K, NumberField(x^3 - 2, 'c'), T, AA, QQbar]:
    X = B['x'].gen(); g = (X + 1)/(X + 2)
    for M in others:
        for e in [M(0), M(1), M(-3/2)]:
            for op in ['add', 'mul', 'truediv', 'eq']:
                o = getattr(operator, op)
                print(B, '|', M, '|', e, op, show(lambda: o(g, e)), '|', show(lambda: o(e, g)))
    print(show(lambda: g + others[1].gen()), show(lambda: others[3].gen()*g), (g - g) == others[3](0), g/g == others[3](1), g/g == others[0](2))
# (equality with an element of a relative extension, in both orders; over GF(7) neither side takes the other)
S=QuadraticField(7,'s'); V=S.extension(polygen(S)^2-11,'v'); v=V.gen()
for B in [QQ,ZZ,S,V,AA,GF(7)]:
    X=B['x'].gen(); g=X/(X+1); h=(X+1)/(X+1)
    print(B, [h==V(1), V(1)==h, h!=V(1), g==V(1), V(1)==g, h==v, v==h, (h-h)==V(0), V(0)==h-h] if B is not AA else [h==V(1),V(1)==h,g==V(1)])
