# prime_range with symbolic bounds, ZZ polynomials in finite rings, log to a residue, the empty CDF matrix
def show(f):
    try:
        r = f()
    except (TypeError, OverflowError) as e:
        r = type(e).__name__
    print(r)

for b in [pi, sqrt(2), sqrt(50), SR(1/2), SR(5/2), SR(15/2), SR(7), -pi, exp(3), 10*pi^2 - 90, oo, -oo]:
    show(lambda: (prime_range(b), prime_range(3, b), prime_range(b, 30)))
show(lambda: prime_range(I))

u = ZZ['u'].gen()
for K in [GF(4, 'a'), GF(64, 'a'), GF(9, 'b'), GF(2), GF(7), Zmod(6)]:
    print([f in K for f in (6*u + 3, 6*u, 2*u, u, u*0 + 3, u*0, 6*u^2 + 1)])
print([f in GF(7) for f in (QQ['u'].gen()*0 + 1, GF(7)['u'].gen()*0 + 1, GF(7)['u'].gen())])

for a in [8, 1, SR(8), pi, -1, I, float(0.5)]:
    for b in [Mod(0, 12), Mod(1, 12), Mod(0, 7)]:
        show(lambda: log(a, b))
print(matrix(CDF, 0, 0).eigenvalues(algorithm='symmetric'), matrix(CDF, 0, 0).eigenvalues())
show(lambda: identity_matrix(CDF, 2).eigenvalues(algorithm='symmetric'))
show(lambda: matrix(CDF, 2, [1, I, -I, 1]).eigenvalues(algorithm='symmetric'))
