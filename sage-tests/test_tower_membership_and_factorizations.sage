# Membership in polynomial rings over polynomial rings, over their fields of fractions and over SR, and of their
# elements in other rings: by the value (design/sage-deviations.md).  Every line is Sage 10.10's too.
T = QQ['s']['t']; Z = ZZ['s']['t']; P = GF(5)['s']['t']; F = QQ['s'].fraction_field()['t']; S = SR['t']; A = T.fraction_field()
s = QQ['s'].gen(); t = QQ['t'].gen(); u, v = QQ['s,t'].gens()
print([[x in R for x in (1, 1/2, t, u*v/2, 1/s, 1/t, QQ['x'].gen(), GF(5)(1), SR(2), SR.var('s'), sqrt(2), AA(2), "t", None)] for R in (T, Z, F, S, A)])
print([[T.gen()/2 in R, T(s) in R, T(3) in R, F.gen() in R, A.gen() in R, P.gen() in R] for R in (T, Z, F, S, A, QQ['t'], QQ['s'], QQ['s,t'], ZZ['s,t'], QQ['x'], GF(5)['t'], SR)])
print([[S.gen() in R, S(1/2) in R] for R in (S, SR, QQ['t'])], T(SR.var('s')) == s)
print(QQ['s,u']['t'].gen() in T, QQ['s,u']['t'].gen() in QQ['t'], RR['s']['t'].gen() in T, GF(5)['s']['t'](s) in GF(5)['s,t'])
print([s in R for R in (T, F, S, A)])
t = T.gen(); f = ((t + s)^2*(t + 3)).factor(); g = ((t + s)*(t + 3)).factor()
print(f == f, f == g, f == list(f), f < g, sorted([f, g]), len({f, g, f}), copy(f) == f, f == f.value())
print(f*0, f + g, f[0], f.unit())
try:
    f.append((t, 1))
except AttributeError:
    print("no append")
