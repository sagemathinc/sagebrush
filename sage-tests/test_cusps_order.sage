# Cusps as elements of P^1(Q): computed decimals, order, conversion, equivalence under Gamma0(N) and Gamma1(N);
# coordinates of forms; traces of Hecke operators (what PR #25676 left open; outputs from Sage 10.10)
def kind(f):
    try:
        return f()
    except (TypeError, ValueError, ZeroDivisionError, NotImplementedError) as e:
        return type(e).__name__
# a computed decimal is the simplest rational of its field, the literal itself Sage's own reading of its digits
print([Cusp(1.23456789*1), Cusp(1.23456789+0), Cusp(-1.23456789*1), Cusp(1.23456789), Gamma0(12).cusp_width(1.23456789*1)])
print([Cusp(x*1) for x in [2.718281828, 0.3333333333, 0.123456, 3.14159265, 1.23456, 0.987654321]])
print([Cusp(x*1) for x in [0.1000000000000000, 0.123456789012345678901234, 0.1234567890123456, 1.2345678901234567890]])
f = EllipticCurve('11a1').modular_symbol()
print([f(x) for x in [0.1*3, 1.1*1.1, 0.1+0.2, 1/3.0, 3.14159*2, 1.23456789*1]])
# the symbol has period 1, however large the number
print([f(r) for r in [1e23, 10^23, 10^23+1/3, -10^30, (10^20+3)/11, 7/123456789]])
# Infinity is one point, after every rational number
print([oo == Cusp(1/2), oo == Cusp(oo), -oo == Cusp(oo), oo != Cusp(1/2), 1/2 == Cusp(1/2), SR(1/2) == Cusp(1/2), x == Cusp(1/2), pi == Cusp(1/2)])
print([Cusp(1/2) < Cusp(1), Cusp(oo) > 5, Cusp(1/2) >= 1, 1/3 < Cusp(1/2), Cusp(3) < oo, oo > Cusp(1/2), oo < Cusp(1/2), Cusp(oo) < oo, Cusp(oo) >= oo])
print([kind(lambda: Cusp(1/2) < 0.7), kind(lambda: Cusp(1/2) < SR(1)), kind(lambda: SR(Cusp(1/2))), kind(lambda: pi*Cusp(1/2)), kind(lambda: x + Cusp(1/2))])
print(sorted([Cusp(oo), Cusp(1), Cusp(1/2), Cusp(-1)]), max(Cusp(1/2), Cusp(1/3)), min(Cusp(oo), Cusp(1/3)))
print([-Cusp(1/2), -Cusp(oo), -Cusp(0), QQ(Cusp(1/2)), ZZ(Cusp(3)), kind(lambda: QQ(Cusp(oo))), kind(lambda: ZZ(Cusp(1/2)))])
print(latex(Cusp(1/2)), latex(Cusp(-1/2)), latex(Cusp(oo)), latex(Cusp(3)))
print(Cusps, Cusps(1/2), Cusps(oo), Cusps == Cusp(1/2).parent(), 1/2 in Cusps, oo in Cusps, 'a' in Cusps)
# equivalence
print([[Cusp(a/b).is_gamma0_equiv(c/d, N) for a in [0, 1, 3, -5] for b in [1, 2, 5, 6] for c in [1, 7] for d in [3, 4, 9, 12]].count(True) for N in [1, 2, 6, 9, 12, 25]])
print([[Cusp(oo).is_gamma0_equiv(c/d, N) for c in [1, 5, 7] for d in [1, 3, 4, 9, 12, 24]].count(True) for N in [1, 2, 6, 9, 12, 25]])
print([Cusp(a/b).is_gamma1_equiv(c/d, 5) for a in [1, 3] for b in [1, 2, 5] for c in [1, 2, 7] for d in [3, 5, 10]])
print([Cusp(oo).is_gamma1_equiv(c/12, 6) for c in [1, 5, 7]], Cusp(1/2).is_gamma1_equiv(oo, 2), Cusp(oo).is_gamma1_equiv(oo, 5))
for N in [12, 25, 36]:
    print([Gamma0(N).reduce_cusp(Cusp(a, b)) for a in [-3, 5, 7, 11] for b in [0, 1, 2, 3, 4, 5, 6, 9, 18, 36]])
print([[Gamma0(N).reduce_cusp(c) for c in Gamma0(N).cusps()] == Gamma0(N).cusps() for N in range(1, 61)] == [True]*60)
print([Gamma0(12).are_equivalent(a, b) for a in [0, 1/2, oo, Cusp(1/4)] for b in [Cusp(5, 12), 1/7, Cusp(3/2), 3/4]], Gamma0(6).is_regular_cusp(1/2))
# (the class of u/(v*t'), t*t' = 1 modulo N; which cusp of the class is named is each system's own choice)
def moved(c, t, N):
    d, u, v = c.galois_action(t, N), c.numerator(), c.denominator()*(inverse_mod(t, N) if N > 1 else 1)
    return any((d.denominator() - s*v) % N == 0 and (d.numerator() - s*u) % gcd(v, N) == 0 for s in [1, -1])
print([all(moved(Cusp(a/b), t, N) for a in [-5, 0, 1, 6, 15, 30] for b in [1, 7, 19, 30] for t in [1..2*N] if gcd(t, N) == 1) for N in [1, 2, 9, 12, 23, 27]])
print([Cusp(1/2).apply(g) for g in [[2, 1, 1, 1], [0, -1, 1, 0], [1, 5, 0, 1], [1, 0, 2, -1]]], Cusp(oo).apply([1, 2, 3, 4]))
print([Cusp(a/b).galois_action(t, 12) for a in [1, 5] for b in [1, 2, 3, 6] for t in [1, 5, 7, 11]], [Cusp(0).galois_action(t, 12) for t in [1, 5, 7]])
print([Cusp(oo).galois_action(t, 23) for t in [2, 3, 6]], Cusp(oo).galois_action(3, 1), kind(lambda: Cusp(1/2).galois_action(2, 12)))
# coordinates are elements of the space's field, read as numbers of their own real field
S = CuspForms(11)
print([S.linear_combination_of_basis([x])[1] for x in [0.1000000000000000, 0.123456789012345678901234, 0.12345678901234567, 12345678901234567890.0]])
print([S.linear_combination_of_basis([x])[1] == QQ(x) for x in [1e-310, 1e-320, 1e200*1e200, 1e-200*1e-200]], S.linear_combination_of_basis([1e-400])[1].numerator())
print([kind(lambda: S.linear_combination_of_basis([c])) for c in ['1/2', Cusp(1/2), RR(oo)]])
# Hecke operators
for M in [ModularSymbols(11), CuspForms(23), ModularForms(11)]:
    print([(M.hecke_operator(n).trace(), M.hecke_operator(n).det(), M.hecke_operator(n).fcp()) for n in [1, 2, 4]])
T = ModularSymbols(DirichletGroup(13).gen()^2, 2).hecke_operator(2)
print(T.trace(), T.det(), parent(T.trace()), CuspForms(1).hecke_operator(2).trace(), CuspForms(1).hecke_operator(2).det())
# a trivial character over a finite field: no forms, not the ones over QQ
print([kind(lambda: F(DirichletGroup(11, GF(5))[0], 2)) for F in [ModularForms, CuspForms, Newforms]])
