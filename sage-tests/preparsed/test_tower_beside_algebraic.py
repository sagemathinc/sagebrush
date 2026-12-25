# Generated from ../test_tower_beside_algebraic.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_49 = Integer(49); _sage_const_0 = Integer(0)# QQ['s']['t'] beside polynomial rings that have no map into QQ['s']: over QQbar and AA, whose variable s it lacks, and in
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