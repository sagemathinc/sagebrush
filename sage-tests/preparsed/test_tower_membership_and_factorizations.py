# Generated from ../test_tower_membership_and_factorizations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0)# Membership in polynomial rings over polynomial rings, over their fields of fractions and over SR, and of their
# elements in other rings: by the value (design/sage-deviations.md).  Every line is Sage 10.10's too.
T = QQ['s']['t']; Z = ZZ['s']['t']; P = GF(_sage_const_5 )['s']['t']; F = QQ['s'].fraction_field()['t']; S = SR['t']; A = T.fraction_field()
s = QQ['s'].gen(); t = QQ['t'].gen(); u, v = QQ['s,t'].gens()
print([[x in R for x in (_sage_const_1 , _sage_const_1 /_sage_const_2 , t, u*v/_sage_const_2 , _sage_const_1 /s, _sage_const_1 /t, QQ['x'].gen(), GF(_sage_const_5 )(_sage_const_1 ), SR(_sage_const_2 ), SR.var('s'), sqrt(_sage_const_2 ), AA(_sage_const_2 ), "t", None)] for R in (T, Z, F, S, A)])
print([[T.gen()/_sage_const_2  in R, T(s) in R, T(_sage_const_3 ) in R, F.gen() in R, A.gen() in R, P.gen() in R] for R in (T, Z, F, S, A, QQ['t'], QQ['s'], QQ['s,t'], ZZ['s,t'], QQ['x'], GF(_sage_const_5 )['t'], SR)])
print([[S.gen() in R, S(_sage_const_1 /_sage_const_2 ) in R] for R in (S, SR, QQ['t'])], T(SR.var('s')) == s)
print(QQ['s,u']['t'].gen() in T, QQ['s,u']['t'].gen() in QQ['t'], RR['s']['t'].gen() in T, GF(_sage_const_5 )['s']['t'](s) in GF(_sage_const_5 )['s,t'])
print([s in R for R in (T, F, S, A)])
t = T.gen(); f = ((t + s)**_sage_const_2 *(t + _sage_const_3 )).factor(); g = ((t + s)*(t + _sage_const_3 )).factor()
print(f == f, f == g, f == list(f), f < g, sorted([f, g]), len({f, g, f}), copy(f) == f, f == f.value())
print(f*_sage_const_0 , f + g, f[_sage_const_0 ], f.unit())
try:
    f.append((t, _sage_const_1 ))
except AttributeError:
    print("no append")