# A decimal, a residue or another ring's x beside a nested polynomial, a fraction of nested polynomials or an element of a quotient
# ring: the parent is the ring where both meet, and nothing is turned into an exact fraction on the way.
import operator
y = QQ['x']['y'].gen(); x = QQ['x'].gen(); z = ZZ['x']['y'].gen(); w = Frac(QQ['x'])['y'].gen(); K.<a> = QuadraticField(2)
ops = [('+', operator.add), ('*', operator.mul), ('-', operator.sub), ('/', operator.truediv), ('==', operator.eq)]
def show(label, u, v, ops=ops):
    for s, f in ops:
        for p, l, r in ((label + ' ' + s, u, v), (label + ' reversed ' + s, v, u)):
            try:
                t = f(l, r)
                print(p, '|', t, '|', t.parent() if s != '==' else '')
            except Exception as e:
                print(p, '| ERR', type(e).__name__)

# the ring of nested polynomials over the field of the number
for o in (RDF(1.5), RR(1.5), RealField(100)(3/4)):
    show('y, %s of %s' % (o, o.parent()), y, o, ops[:3] + ops[4:])
    show('z, %s of %s' % (o, o.parent()), z, o, ops[:3] + ops[4:])
    print(y/o, (y/o).parent())
for o in (CC(1, 2), CDF(1, 2), AA(2).sqrt(), QQbar(I), a):
    for s, f in ops[:4]:
        t = f(y, o); print('y', s, o, '|', t, '|', t.parent())
print(y*RDF(1.5) == 1.5*y, (y + RR(1/3)).parent() is RR['x']['y'], (x*y + x^2)/RR(3))
# fractions as coefficients, over a field that has them
for o in (RR(1.5), RealField(100)(3/4)):
    show('w, %s of %s' % (o, o.parent()), w, o)
# no common parent: the residue isn't read as a whole number
for o in (GF(5)(2), Zmod(6)(5), GF(5)['x'].gen()):
    show('1/y, %s of %s' % (o, o.parent()), 1/y, o)
# x is x, not the fraction's own variable y
show('1/y, x of K[x]', 1/y, K['x'].gen())
show('1/y, x of QQ[x]', 1/y, x)
show('1/y, x of ZZ[x]', 1/y, ZZ['x'].gen())
show('1/y, 1/x of ZZ[x]', 1/y, 1/ZZ['x'].gen())
print(1/y == 1/z, 1/y == 1/GF(5)['x']['y'].gen(), y == GF(5)(2), 1/y == GF(5)(1))
print(1/y == RDF(1.5), y/y == RDF(1), y/(2*y) == RR(0.5), y/y == GF(5)(1), QQ['t'].quotient(QQ['t'].gen()^2 + 1).gen() == RDF(1.5))
