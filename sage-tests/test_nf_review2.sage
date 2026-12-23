# scalars, residue fields, towers and uncertain p-adic zeros where rings meet
def T(n, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__
    print(n, '|', r)
x = polygen(QQ, 'x'); t = polygen(ZZ, 'x')
K = NumberField(x^2+5, 'a'); a = K.gen(); s = polygen(K, 'x')
v = vector(ZZ, [1, 2]); w = (v*t)*(1/2); u = (v*x)*a
T('eq', lambda: (w == v, w == v*t, 2*w == v*t, u == v*x, u/a == v*x))
T('div', lambda: (u/t, (u/t).base_ring()))
T('rings', lambda: (w.base_ring() == QQ['x'], u.base_ring() == K['x'], w[0].parent() == QQ['x'], u[0].parent() == K['x']))
Vs = [('Zt', v*t), ('Qx', v*x), ('Kx', vector(K, [1, a])*s), ('Zf', v/t), ('Qf', v/x), ('0', 0*v*t)]
for vn, y in Vs:
    # (a vector of fractions over QQ times a: deviations file)
    for sn, c in [('2', 2), ('1/2', 1/2), ('Q1', QQ(1)), ('a', a)][:3 if vn in ('Zf', 'Qf') else 4]:
        T(vn+'*'+sn, lambda: (y*c, c*y == y*c, (y*c).base_ring()))
        T(vn+'/'+sn, lambda: (y/c, (y/c).base_ring()))
        T(vn+'+'+sn, lambda: (y*c + y, (y*c + y).base_ring()))
    T(vn+'/0', lambda: y/0)
for vn, y in [('Zt', v*t), ('0', 0*v*t)]:
    T(vn+'*G5', lambda: (y*GF(5)(2), y/GF(5)(2), (y*GF(5)(2)).base_ring()))
B = NumberField(x^3-2, 'r'); r = B.maximal_order()(B.gen())
T('order', lambda: (1 < r, 1 > r, r < 1, r > 1, 1 <= r, 1 >= r))
R = Qp(5, 3, print_mode='terse'); y = R['y'].gen()
T('zero', lambda: ((y*(y+R(0, 4))).roots(), (y^2*(y+R(0, 4))).roots(), (y*(y+R(0, 4))).roots(multiplicities=False)))
for P in [K.prime_above(3), K.prime_above(11), K.prime_above(2), NumberField(x-1, 'c').prime_above(7), B.prime_above(5)]:
    F = P.residue_field(); p = F.characteristic()
    T('F%s' % p, lambda: (GF(p)(1) in F, F.has_coerce_map_from(GF(p)), F.has_coerce_map_from(Zmod(p^2)), F.has_coerce_map_from(GF(13)), F.has_coerce_map_from(QQ), F(GF(p)(2)) == F(2)))
D = NumberField(x^2-2, 'd'); d = D.gen(); z = D['y'].gen(); E = NumberField(x^2-3, 'e')
for n, L in [('L', NumberField([z^2-d, x^2-2], 'b,d')), ('N', D.extension(z^3-d-1, 'e'))]:
    T(n, lambda: [e in D for e in (L(d), L(d)+1, L(1), L(1/2), L.gen(), L.gen()^2, L.gen()*L(d), L(0), L(d)/3)])
    T(n+' to D', lambda: [D(e) for e in (L(d), L(d)+1, L(1/2), L(d)/3)])
    T(n+' gen', lambda: D(L.gen()))
    T(n+' to E', lambda: (E(L(1/2)), L(1) in E, L(d) in E))
    T(n+' d to E', lambda: E(L(d)))
    T(n+' gen to E', lambda: E(L.gen()))
L = K.extension(polygen(K, 'y')^2-3, 'b')
for n, c in [('tower', L.gen()), ('RR', RR(2)), ('RDF', RDF(2)), ('CC', CC(0, 1)), ('SR', SR.var('z')), ('GF25', GF(25, 'w').gen()), ('Zmod6', Zmod(6)(5))]:
    T(n, lambda: (v*t*c, (v*t*c).base_ring()))
