# QQ['s']['t'] beside polynomial rings that have no map into QQ['s']: over QQbar and AA, whose variable s it lacks, and in
# another variable. Comparison both ways, vectors, conversion and membership. The output is Sage 10.10's.
def T(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__)

towers = [('QQ[s][t]', QQ['s']['t']), ('QQ[x][t]', QQ['x']['t']), ('ZZ[s][t]', ZZ['s']['t']), ('QQ[s,u][t]', QQ['s,u']['t'])]
for n, W in towers:
    for m, P in [('QQbar[t]', QQbar['t']), ('AA[t]', AA['t'])]:
        g, G = P.gen(), W.gen()
        T(n + ' ' + m, lambda: (g == G, G == g, g != G, G != g, P(1) == W(1), W(1) == P(1), P(2) == W(1), W(1) != P(2), g^2 + 1 == G^2 + 1))
        T(n + ' ' + m + ' in', lambda: (W(g), g in W, P(1/2) in W))
        if m == 'AA[t]':
            continue
        v, w = vector([g, P(1)]), vector([G, W(1)])
        T(n + ' ' + m + ' vectors', lambda: (v == w, w == v, v != w, w != v, 2*v == w, w == 2*v, vector([g]) == vector([W(1)])))

# the base ring's own variable, over AA and QQbar
W, A, B = QQ['s']['t'], AA['s']['t'], QQbar['s']['t']
for n, P in [('QQbar', QQbar['s']), ('AA', AA['s']), ('K', QuadraticField(2, 'a')['s']), ('Q(i)', QuadraticField(-1, 'i')['s']), ('RR', RR['s']), ('QQ', QQ['s'])]:
    s = P.gen()
    T(n + '[s]', lambda: (s == W(QQ['s'].gen()), W(QQ['s'].gen()) == s))
    T(n + '[s] into QQ[s][t]', lambda: W(P(1)))
    T(n + '[s] into AA[s][t]', lambda: A(s))
    T(n + '[s] into QQbar[s][t]', lambda: B(s))
    T(n + '[s] = QQbar[s][t]', lambda: (s == B(B.base_ring().gen()), vector([s]) == vector([B.gen()])))

# another ring's variable is converted by its coefficients, and is no member
for n, P in [('QQ[u]', QQ['u']), ('ZZ[u]', ZZ['u']), ('QQbar[u]', QQbar['u']), ('RR[u]', RR['u'])]:
    u = P.gen()
    T(n, lambda: (W(u), W(2*u + 1), u in W, 2*u + 1 in W))
T('members', lambda: (QQ['u'](3) in W, QQ['s'].gen() in W, QQ['t'].gen() in W, 1/2 in W, 1/2 in ZZ['s']['t'], QQ['s']['t'].gen() in ZZ['s']['t']))
T('no members', lambda: ('t' in W, 's' in W, {1: 2} in W, [1, 2] in W, None in W, QQbar['s']['t'].gen() in GF(7)['s']))
T('over SR', lambda: (SR['t'](1) in W, SR['t'](SR.var('s')) in W, SR['t'](1/2) in ZZ['s']['t'], QQbar['u']['s'](1) in W))

# an element of GF(49) in the prime field, and residues beside AA and QQbar
k = GF(49, 'a')
T('GF(49)[t]', lambda: (W(k['t'].gen()), W(k['u'](3)), ZZ['s']['t'](k['s'](1))))
for n, P in [('AA', A), ('QQbar', B)]:
    T('GF(7)[t] into ' + n, lambda: P(GF(7)['t'].gen()))
    T('GF(7)[t] zero into ' + n, lambda: P(GF(7)['t'](0)))
# a constant of K['u']['v'] is a member where the two rings' variables chain: u, s beside s, t, or t, u beside s, t
S = QQ['s']['t']; F = QQ['s'].fraction_field()['t']
for K in (QQ, ZZ, QQbar, AA):
    print(K, [(u + v, K[u][v](1) in S, K[u][v](1) in F, K[u][v](0) in F, K[u][v](K[u].gen()) in F) for u, v in ('us', 'tu', 'st', 'su', 'ut', 'ts', 'uv')])
print(GF(7)['u']['s'](1) in S, QQbar['u']['s'](QQbar(2).sqrt()) in S, QQ['u']['s'](1/2) in ZZ['s']['t'], QQ['u'].fraction_field()['s'](1) in F)
# the variables of the two rings: a common ring if they have one common order
W = QQ['s','u']['t']; u = QQ['s']['u'].gen(); s = u.parent().base_ring().gen()
print([a in W for a in (u, u^2 + 1, 2*u + 1, s*u + 1)], ZZ['s']['u'].gen() in ZZ['s','u']['t'])
print(QQ['v']['s'](1) in W, AA['s']['u'](s) in W)
T = QQ['s']['t']
print([QQ[a][b](1) in T for a, b in ('st', 'us', 'tu', 'ts', 'su', 'ut', 'ss')], [QQ[a][b].gen() in T for a, b in ('st', 'us', 'tu', 'ts', 'su', 'ut', 'ss')])
print(QQ['s,t'](1) in T, QQ['t,u'](1) in T, QQ['s,u'](1) in T, QQ['u'](3) in T, RR['s'](0) in T, CC['s'](0) in T)
print(GF(7)['u']['s'](1) in ZZ['s']['t'], ZZ['t']['u'](1) in GF(7)['s']['t'], QQ['s']['t'].gen() in GF(7)['s']['t'])
r = AA(2).sqrt()
print(AA['u']['s'](r) in RR['s']['t'], QQbar['t']['u'](QQbar(r)) in RR['s']['t'], AA['u']['s'](r) in T)
print(ZZ['s'].gen() in QQ['s']['s'], QQ['s'](1) in AA['s']['s'], AA['s'](1) in QQ['s']['s'], AA['s'].gen() in QQ['s']['s'], QQ['s']['t'](1) in QQ['s']['s'])
K = QuadraticField(2, 'a')
print(RR['u']['s'](1) in T, K['u']['s'](1) in T, K['s']['t'].gen() in T, K['s']['t'].gen()*K.gen() in T, K['s'].gen() in RR['s']['t'], K['s'].gen() in T)
print(SR['s'](1) in RR['s']['t'], SR['t'].gen() in T, SR['s'].gen() in SR['t'])
F = QQ['s'].fraction_field()['t']
print(RDF['t'].gen() in F, RDF['s'](1) in F, CC['t'](0) in F, QQ['u'].fraction_field()['v'](1) in T, AA['s'].fraction_field()['t'](1) in T)
x = QQ[['t']].gen(); y = QQ[['s']].gen()
print(x in T, x + O(x^5) in T, x/2 + O(x^3) in ZZ['s']['t'], y in T, y in ZZ['s']['t'], 1 + O(y^5) in ZZ['s']['t'], x^(10^6) in T)
# the order inside QQ['s,u'] is no order of the tower; constants of fraction fields; rings over a tower's coefficients
g = QQ['u,s']['t'].gen(); T = QQ['s,u']['t']
print([e in T for e in (1 + 0*g, g, g^2 + 1)])
s, t = QQ['s,t'].fraction_field().gens()
print([e in T for e in (t, s*t, t.numerator(), 1/s)])
t = GF(5)['t'].fraction_field().gen()
print([[e in W for e in (t - t + 2, t, t + 2, t^2 + 1)] for W in (GF(5)['s']['t'], ZZ['s']['t'])])
w, z, x = [QQ['w']['z,x'](e) for e in [QQ['w'].gen()] + list(QQ['w']['z,x'].gens())]
print([e in QQ['w']['x'] for e in (w, z, x, 1 + 0*w)], w.parent()(3) in QQ['s']['t'])
s, t = RDF['s,t'].gens(); W = QQ['t']['s']
print([[e in W for e in (s, 1 + 0*s)], [e in RDF['s,u,t']['v'] for e in (QQ['t']['s'](3), QQ['t']['s'].gen())]])
print([K['s'](0) in AA['s']['t'] for K in (QuadraticField(2), QuadraticField(-1))], QuadraticField(2)['s'].gen() in QQ['s'].fraction_field()['s'])
# coefficients in two and three variables: each of them alone and mixed, as a fraction
for names in ('s,u,t', 's,u,v,t'):
    F = QQ[names].fraction_field(); g = F.gens(); c = g[:-1]
    A = QQ[names[:-2]]
    for W in (A['t'], A.fraction_field()['t']):
        print([a in W for a in c], [a + b in W for a in c for b in c], [a*b in W for a in c for b in c], sum(c) in W, prod(c) + 1 in W, F(1) in W, c[0]/2 in W)
# other rings of numbers, and series
print(RIF['y,x'](1) in ZZ['y']['x'], RIF[['x']](1) in ZZ['y']['x'], RIF[['y']](1) in QQ['x']['y'], Zmod(4)[['y']](1) in GF(2)['x']['y'])
print(Zmod(4)['x'](0) in ZZ['x,z'].fraction_field()['y'], NumberField(QQ['x'].gen()^3 - 2, 'c')['x,z'](0) in SR['y'])
# QQ['u,s']['t'], also over ZZ and GF(7); fractions over SR and over AA
for B in (QQ, ZZ, GF(7)):
    F = B['s,u,t'].fraction_field(); s, u, t = F.gens()
    print([e in B['u,s']['t'] for e in (F(1), s, u, s + u, s*u, u.numerator())])
z = SR['t']['z,u'].gen(0); F = SR['s,z'].fraction_field()
print(1/z in ZZ['s']['t'], [e in QQ['t'].fraction_field()['s'] for e in (F(0), F(1), F.gen(0), 1/F.gen(0))])
F = AA['s'].fraction_field()
print([[F(0) in W, F.gen() in W] for W in (K['t'].fraction_field()['s'] for K in (QuadraticField(-1), QuadraticField(2)))])
