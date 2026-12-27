# Inclusion of ideals in a local term order (see the .deviations.md beside this file).
def T(n, f):
    try: print(n, '=>', f())
    except Exception as e: print(n, '=>', type(e).__name__)
for B in (ZZ, QQ):
    for o in ("neglex", "negdegrevlex", "negdeglex"):
        R = PolynomialRing(B, 'x,y'); x, y = R.gens(); S = PolynomialRing(B, 'x,y', order=o)
        Il = R.ideal(x + y^2, y + x^2).change_ring(S); Jl = R.ideal(x, y).change_ring(S); Jg = R.ideal(x, y)
        T((B, o, "same ring"), lambda: (Jl <= Il, Il <= Jl, Il == Jl, [S(g) in Il for g in (x, y)]))
        Il2 = S.ideal(S(x) + S(y)^2, S(y) + S(x)^2); T((B, o, "before a basis"), lambda: (S.ideal(S(x)) <= Il2, len(Il2.groebner_basis()), S.ideal(S(x)) <= Il2))
        T((B, o, "global <= local"), lambda: Jg <= Il); T((B, o, "local <= global"), lambda: Il <= Jg); T((B, o, "=="), lambda: (Jg == Il, Il == Jg))
        K = R.ideal(1 + x).change_ring(S); T((B, o, "(1 + x)"), lambda: (K == S.ideal(1), K.is_one())); T((B, o, "(1) <= (1 + x)"), lambda: R.ideal(1) <= K)
for o in ("neglex", "negdeglex", "negdegrevlex"):
    R = PolynomialRing(ZZ, 'x,y', order=o); x, y = R.gens(); Q = R.quotient([4*x, -4*x^2])
    T((o, "quotient =="), lambda: (Q(10*x^2) == Q(-2*x^2), Q(10*x^2) - Q(-2*x^2) == 0, 12*x^2 in Q.defining_ideal(), Q(10*x^2), Q(-2*x^2)))
for B in (ZZ, QQ):
    for o in ("neglex", "negdegrevlex", "negdeglex"):
        R = PolynomialRing(B, 'x,y'); x, y = R.gens(); S = PolynomialRing(B, 'x,y', order=o)
        I = R.ideal(x + y^2, y + x^2).change_ring(S); J = R.ideal(x, y)
        T((B, o, "J <= I, before a basis"), lambda: J <= I); T((B, o, "I <= J, before"), lambda: I <= J)
        T((B, o, "the basis"), lambda: I.groebner_basis())
        T((B, o, "J <= I, after a basis"), lambda: J <= I); T((B, o, "I <= J, after"), lambda: I <= J)
