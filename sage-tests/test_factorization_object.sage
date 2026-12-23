# The factorization of an integer or rational as an object: its unit, products, quotients, powers, radical.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

for n in [1, -1, 12, -12, 1/2, -3/4, 5/1]:
    F = QQ(n).factor()
    show(n, lambda: (F, F.unit(), parent(F.unit()), F.is_integral(), F.value()))
    show("radical", lambda: (F.radical(), F.radical_value()))
    show("rebuilt", lambda: F.unit()*prod(p^e for p, e in F) == n)
    show("powers", lambda: (F^0, F^1, F^2, F^3, F^-1, ~F))
A, B = factor(-12), factor(10)
show("products", lambda: (A*B, B*A, A*A, A/B, B/A, A/A, 2*A, A*2, B/2))
show("equal", lambda: (A == factor(12), A != factor(12), A == factor(-12), factor(1) == factor(-1), A == -12))
show("gcd, lcm", lambda: (factor(12).gcd(factor(18)), factor(12).lcm(factor(18)), factor(3/4).gcd(factor(3/2)), factor(3/4).lcm(factor(3/2))))
show("as pairs", lambda: (len(A), A[0], A[-1], (2, 2) in A, dict(A), list(A)))
show("rational power", lambda: A^(1/2))
show("copy", lambda: copy(A))
show("latex", lambda: latex(A))
show('Factorization([(2,1),(3,1),(2,2)]), list(Factorization([(2,1),(3,1),(2,2)]))', lambda: (Factorization([(2,1),(3,1),(2,2)]), list(Factorization([(2,1),(3,1),(2,2)]))))
show('(Factorization([(2,1),(3,1),(2,2)])*Factorization([(5,1)])).value()', lambda: (Factorization([(2,1),(3,1),(2,2)])*Factorization([(5,1)])).value())
show('Factorization([(2,1),(3,1),(2,2)]).gcd(Factorization([(2,2)]))', lambda: Factorization([(2,1),(3,1),(2,2)]).gcd(Factorization([(2,2)])))
show('Factorization([(2,1),(3,1),(2,2)]) == factor(24)', lambda: Factorization([(2,1),(3,1),(2,2)]) == factor(24))
show('Factorization([(5,1),(2,1)]), Factorization([(2,1),(2,-1)]), Factorization([(2,0),(3,1)])', lambda: (Factorization([(5,1),(2,1)]), Factorization([(2,1),(2,-1)]), Factorization([(2,0),(3,1)])))
show('Factorization([(5,1),(2,1),(5,3)], sort=False), Factorization([(5,1),(5,3)], sort=False)', lambda: (Factorization([(5,1),(2,1),(5,3)], sort=False), Factorization([(5,1),(5,3)], sort=False)))
show('Factorization([(5,1),(2,1),(5,3)], simplify=False)', lambda: Factorization([(5,1),(2,1),(5,3)], simplify=False))
show('Factorization([(2,1/2)])', lambda: Factorization([(2,1/2)]))
show('Factorization([(2,)])', lambda: Factorization([(2,)]))
show('(Factorization([(2,1)], unit=1/2).unit(), Factorization([(2,1)], unit=1/2))', lambda: (Factorization([(2,1)], unit=1/2).unit(), Factorization([(2,1)], unit=1/2)))
show('[Factorization([(-3,1),(2,1)], unit=-1), Factorization([(-3,1)]).unit()]', lambda: [Factorization([(-3,1),(2,1)], unit=-1), Factorization([(-3,1)]).unit()])
