# Generated from ../test_tower_beside_algebraic.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_49 = Integer(49); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4)# QQ['s']['t'] beside polynomial rings that have no map into QQ['s']: over QQbar and AA, whose variable s it lacks, and in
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
        T(n + ' ' + m, lambda: (g == G, G == g, g != G, G != g, P(_sage_const_1 ) == W(_sage_const_1 ), W(_sage_const_1 ) == P(_sage_const_1 ), P(_sage_const_2 ) == W(_sage_const_1 ), W(_sage_const_1 ) != P(_sage_const_2 ), g**_sage_const_2  + _sage_const_1  == G**_sage_const_2  + _sage_const_1 ))
        T(n + ' ' + m + ' in', lambda: (W(g), g in W, P(_sage_const_1 /_sage_const_2 ) in W))
        if m == 'AA[t]':
            continue
        v, w = vector([g, P(_sage_const_1 )]), vector([G, W(_sage_const_1 )])
        T(n + ' ' + m + ' vectors', lambda: (v == w, w == v, v != w, w != v, _sage_const_2 *v == w, w == _sage_const_2 *v, vector([g]) == vector([W(_sage_const_1 )])))

# the base ring's own variable, over AA and QQbar
W, A, B = QQ['s']['t'], AA['s']['t'], QQbar['s']['t']
for n, P in [('QQbar', QQbar['s']), ('AA', AA['s']), ('K', QuadraticField(_sage_const_2 , 'a')['s']), ('Q(i)', QuadraticField(-_sage_const_1 , 'i')['s']), ('RR', RR['s']), ('QQ', QQ['s'])]:
    s = P.gen()
    T(n + '[s]', lambda: (s == W(QQ['s'].gen()), W(QQ['s'].gen()) == s))
    T(n + '[s] into QQ[s][t]', lambda: W(P(_sage_const_1 )))
    T(n + '[s] into AA[s][t]', lambda: A(s))
    T(n + '[s] into QQbar[s][t]', lambda: B(s))
    T(n + '[s] = QQbar[s][t]', lambda: (s == B(B.base_ring().gen()), vector([s]) == vector([B.gen()])))

# another ring's variable is converted by its coefficients, and is no member
for n, P in [('QQ[u]', QQ['u']), ('ZZ[u]', ZZ['u']), ('QQbar[u]', QQbar['u']), ('RR[u]', RR['u'])]:
    u = P.gen()
    T(n, lambda: (W(u), W(_sage_const_2 *u + _sage_const_1 ), u in W, _sage_const_2 *u + _sage_const_1  in W))
T('members', lambda: (QQ['u'](_sage_const_3 ) in W, QQ['s'].gen() in W, QQ['t'].gen() in W, _sage_const_1 /_sage_const_2  in W, _sage_const_1 /_sage_const_2  in ZZ['s']['t'], QQ['s']['t'].gen() in ZZ['s']['t']))
T('no members', lambda: ('t' in W, 's' in W, {_sage_const_1 : _sage_const_2 } in W, [_sage_const_1 , _sage_const_2 ] in W, None in W, QQbar['s']['t'].gen() in GF(_sage_const_7 )['s']))
T('over SR', lambda: (SR['t'](_sage_const_1 ) in W, SR['t'](SR.var('s')) in W, SR['t'](_sage_const_1 /_sage_const_2 ) in ZZ['s']['t'], QQbar['u']['s'](_sage_const_1 ) in W))

# an element of GF(49) in the prime field, and residues beside AA and QQbar
k = GF(_sage_const_49 , 'a')
T('GF(49)[t]', lambda: (W(k['t'].gen()), W(k['u'](_sage_const_3 )), ZZ['s']['t'](k['s'](_sage_const_1 ))))
for n, P in [('AA', A), ('QQbar', B)]:
    T('GF(7)[t] into ' + n, lambda: P(GF(_sage_const_7 )['t'].gen()))
    T('GF(7)[t] zero into ' + n, lambda: P(GF(_sage_const_7 )['t'](_sage_const_0 )))
# a constant of K['u']['v'] is a member where the two rings' variables chain: u, s beside s, t, or t, u beside s, t
S = QQ['s']['t']; F = QQ['s'].fraction_field()['t']
for K in (QQ, ZZ, QQbar, AA):
    print(K, [(u + v, K[u][v](_sage_const_1 ) in S, K[u][v](_sage_const_1 ) in F, K[u][v](_sage_const_0 ) in F, K[u][v](K[u].gen()) in F) for u, v in ('us', 'tu', 'st', 'su', 'ut', 'ts', 'uv')])
print(GF(_sage_const_7 )['u']['s'](_sage_const_1 ) in S, QQbar['u']['s'](QQbar(_sage_const_2 ).sqrt()) in S, QQ['u']['s'](_sage_const_1 /_sage_const_2 ) in ZZ['s']['t'], QQ['u'].fraction_field()['s'](_sage_const_1 ) in F)
# the variables of the two rings: a common ring if they have one common order
W = QQ['s','u']['t']; u = QQ['s']['u'].gen(); s = u.parent().base_ring().gen()
print([a in W for a in (u, u**_sage_const_2  + _sage_const_1 , _sage_const_2 *u + _sage_const_1 , s*u + _sage_const_1 )], ZZ['s']['u'].gen() in ZZ['s','u']['t'])
print(QQ['v']['s'](_sage_const_1 ) in W, AA['s']['u'](s) in W)
T = QQ['s']['t']
print([QQ[a][b](_sage_const_1 ) in T for a, b in ('st', 'us', 'tu', 'ts', 'su', 'ut', 'ss')], [QQ[a][b].gen() in T for a, b in ('st', 'us', 'tu', 'ts', 'su', 'ut', 'ss')])
print(QQ['s,t'](_sage_const_1 ) in T, QQ['t,u'](_sage_const_1 ) in T, QQ['s,u'](_sage_const_1 ) in T, QQ['u'](_sage_const_3 ) in T, RR['s'](_sage_const_0 ) in T, CC['s'](_sage_const_0 ) in T)
print(GF(_sage_const_7 )['u']['s'](_sage_const_1 ) in ZZ['s']['t'], ZZ['t']['u'](_sage_const_1 ) in GF(_sage_const_7 )['s']['t'], QQ['s']['t'].gen() in GF(_sage_const_7 )['s']['t'])
r = AA(_sage_const_2 ).sqrt()
print(AA['u']['s'](r) in RR['s']['t'], QQbar['t']['u'](QQbar(r)) in RR['s']['t'], AA['u']['s'](r) in T)
print(ZZ['s'].gen() in QQ['s']['s'], QQ['s'](_sage_const_1 ) in AA['s']['s'], AA['s'](_sage_const_1 ) in QQ['s']['s'], AA['s'].gen() in QQ['s']['s'], QQ['s']['t'](_sage_const_1 ) in QQ['s']['s'])
K = QuadraticField(_sage_const_2 , 'a')
print(RR['u']['s'](_sage_const_1 ) in T, K['u']['s'](_sage_const_1 ) in T, K['s']['t'].gen() in T, K['s']['t'].gen()*K.gen() in T, K['s'].gen() in RR['s']['t'], K['s'].gen() in T)
print(SR['s'](_sage_const_1 ) in RR['s']['t'], SR['t'].gen() in T, SR['s'].gen() in SR['t'])
F = QQ['s'].fraction_field()['t']
print(RDF['t'].gen() in F, RDF['s'](_sage_const_1 ) in F, CC['t'](_sage_const_0 ) in F, QQ['u'].fraction_field()['v'](_sage_const_1 ) in T, AA['s'].fraction_field()['t'](_sage_const_1 ) in T)
x = QQ[['t']].gen(); y = QQ[['s']].gen()
print(x in T, x + O(x**_sage_const_5 ) in T, x/_sage_const_2  + O(x**_sage_const_3 ) in ZZ['s']['t'], y in T, y in ZZ['s']['t'], _sage_const_1  + O(y**_sage_const_5 ) in ZZ['s']['t'], x**(_sage_const_10 **_sage_const_6 ) in T)
# the order inside QQ['s,u'] is no order of the tower; constants of fraction fields; rings over a tower's coefficients
g = QQ['u,s']['t'].gen(); T = QQ['s,u']['t']
print([e in T for e in (_sage_const_1  + _sage_const_0 *g, g, g**_sage_const_2  + _sage_const_1 )])
s, t = QQ['s,t'].fraction_field().gens()
print([e in T for e in (t, s*t, t.numerator(), _sage_const_1 /s)])
t = GF(_sage_const_5 )['t'].fraction_field().gen()
print([[e in W for e in (t - t + _sage_const_2 , t, t + _sage_const_2 , t**_sage_const_2  + _sage_const_1 )] for W in (GF(_sage_const_5 )['s']['t'], ZZ['s']['t'])])
w, z, x = [QQ['w']['z,x'](e) for e in [QQ['w'].gen()] + list(QQ['w']['z,x'].gens())]
print([e in QQ['w']['x'] for e in (w, z, x, _sage_const_1  + _sage_const_0 *w)], w.parent()(_sage_const_3 ) in QQ['s']['t'])
s, t = RDF['s,t'].gens(); W = QQ['t']['s']
print([[e in W for e in (s, _sage_const_1  + _sage_const_0 *s)], [e in RDF['s,u,t']['v'] for e in (QQ['t']['s'](_sage_const_3 ), QQ['t']['s'].gen())]])
print([K['s'](_sage_const_0 ) in AA['s']['t'] for K in (QuadraticField(_sage_const_2 ), QuadraticField(-_sage_const_1 ))], QuadraticField(_sage_const_2 )['s'].gen() in QQ['s'].fraction_field()['s'])
# coefficients in two and three variables: each of them alone and mixed, as a fraction
for names in ('s,u,t', 's,u,v,t'):
    F = QQ[names].fraction_field(); g = F.gens(); c = g[:-_sage_const_1 ]
    A = QQ[names[:-_sage_const_2 ]]
    for W in (A['t'], A.fraction_field()['t']):
        print([a in W for a in c], [a + b in W for a in c for b in c], [a*b in W for a in c for b in c], sum(c) in W, prod(c) + _sage_const_1  in W, F(_sage_const_1 ) in W, c[_sage_const_0 ]/_sage_const_2  in W)
# other rings of numbers, and series
print(RIF['y,x'](_sage_const_1 ) in ZZ['y']['x'], RIF[['x']](_sage_const_1 ) in ZZ['y']['x'], RIF[['y']](_sage_const_1 ) in QQ['x']['y'], Zmod(_sage_const_4 )[['y']](_sage_const_1 ) in GF(_sage_const_2 )['x']['y'])
print(Zmod(_sage_const_4 )['x'](_sage_const_0 ) in ZZ['x,z'].fraction_field()['y'], NumberField(QQ['x'].gen()**_sage_const_3  - _sage_const_2 , 'c')['x,z'](_sage_const_0 ) in SR['y'])
# QQ['u,s']['t'], also over ZZ and GF(7); fractions over SR and over AA
for B in (QQ, ZZ, GF(_sage_const_7 )):
    F = B['s,u,t'].fraction_field(); s, u, t = F.gens()
    print([e in B['u,s']['t'] for e in (F(_sage_const_1 ), s, u, s + u, s*u, u.numerator())])
z = SR['t']['z,u'].gen(_sage_const_0 ); F = SR['s,z'].fraction_field()
print(_sage_const_1 /z in ZZ['s']['t'], [e in QQ['t'].fraction_field()['s'] for e in (F(_sage_const_0 ), F(_sage_const_1 ), F.gen(_sage_const_0 ), _sage_const_1 /F.gen(_sage_const_0 ))])
F = AA['s'].fraction_field()
print([[F(_sage_const_0 ) in W, F.gen() in W] for W in (K['t'].fraction_field()['s'] for K in (QuadraticField(-_sage_const_1 ), QuadraticField(_sage_const_2 )))])