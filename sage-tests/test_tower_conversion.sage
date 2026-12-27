# Polynomial rings over polynomial rings: what T(f) does with a polynomial f of any ring, and that arithmetic needs a
# coercion (T(z) gives z's coefficients to T; y + z is a TypeError). Sage 10.10.
def r(n, f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__)
A = QQ['x']; x = A.gen(); T = A['y']; y = T.gen(); z = QQ['z'].gen(); c = QQ['z'](3)
F = A.fraction_field()['y']; Y = F.gen(); M = QQ['x,q']['y']; m = M.gen(); q = QQ['q'].gen(); g = GF(5)['z'].gen()
for n, f in (('T(z)',lambda:T(z)),('T(z^2+1)',lambda:T(z^2+1)),('T(q)',lambda:T(q)),('T(x)',lambda:T(x)),('T(c)',lambda:T(c)),
        ('T(GF)',lambda:T(2*g^2+4)),('T(GF x)',lambda:T(GF(5)['x'].gen())),('T(ZZ x)',lambda:T(ZZ['x'].gen())),('F(z)',lambda:F(z)),
        ('M(q)',lambda:M(q)),('M(z)',lambda:M(z)),('T([z])',lambda:T([z])),('T(tower)',lambda:T(QQ['z']['w'](z))),
        ('y+z',lambda:y+z),('z+y',lambda:z+y),('y-z',lambda:y-z),('y*z',lambda:y*z),('z*y',lambda:z*y),('y/z',lambda:y/z),('Y+z',lambda:Y+z),
        ('Y*z',lambda:Y*z),('Y/z',lambda:Y/z),('m+z',lambda:m+z),('m*z',lambda:m*z),('y+c',lambda:y+c),('y+g',lambda:y+g),('m+q',lambda:m+q),
        ('y==z',lambda:y==z),('z==y',lambda:z==y),('m==z',lambda:m==z),('T(3)==c',lambda:T(3)==c),('y+x',lambda:y+x),
        ('ZZ',lambda:ZZ['x']['y'].gen()+x/2),('GF+',lambda:y+GF(5)['x'].gen())):
    r(n, f)
# Units, reversed coefficients, division, and equality with the flat ring (a map only for the same order of variables; for the
# others == goes by the names: design/sage-deviations.md, "Names, not places").
s = QQ['s'].gen(); T = QQ['s']['t']; t = T.gen(); Z = ZZ['s']['t']; i = GF(5)['i'].gen(); G = GF(5)['i']['j']; j = G.gen()
for n, f in (('T(2)',T(2)),('Z(2)',Z(2)),('Z(-1)',Z(-1)),('T(0)',T(0)),('T(s)',T(s)),('G(3)',G(3)),('t',t)): r(n, lambda: f.is_unit())
for k in (None, 0, 1, 3, -1): r(('reverse', k), lambda: (s*t^2+t).reverse(k))
r('exact', lambda: (s*t^2+t).quo_rem(s*t+1)); r('inexact', lambda: (t^2).quo_rem(s*t+1)); r('GF', lambda: (i*j^2+i*j+i).quo_rem(i*j+1))
W = QQ['a,b,c']; a,b,c = W.gens()
for h in (a, b, c, a*b+c, c^2+a, W(3)):
    for v in (a, b, c): r((h, v), lambda: (v != c or h.polynomial(v)==h==h.polynomial(v), W(h.polynomial(v))==h, W.has_coerce_map_from(h.polynomial(v).parent())))
