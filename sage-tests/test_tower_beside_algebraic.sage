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
