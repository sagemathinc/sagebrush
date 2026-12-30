# (the order of conjugate roots, and the root that embedding= names: #27743)
x = polygen(QQ, 'x')
# 1. purely imaginary pairs of any size, the embedding above and below the axis
for a, b, c in [(1, 0, 7), (1, 0, 21902565323123717), (1, 0, 5*10^16 + 7), (1, 0, 10^17 + 7), (1, 0, 28708543294277109), (-1, 0, -10^17 - 7), (2, 0, 10^17 + 7), (1, 2, 10^17 + 7), (1, 0, 2*10^40 + 7)]:
    s = (RR(4*a*c - b^2).sqrt())/(2*abs(a))
    for z in (CC(-b/(2*a), s), CC(-b/(2*a), -s)):
        K.<w> = NumberField(a*x^2 + b*x + c, embedding=z)
        print((a, b, c), w.n(), QQbar(w), K.gen_embedding(), CC(w + 1/3), (w/3).n())
    print([e(NumberField(a*x^2 + b*x + c, 't').gen()) for e in NumberField(a*x^2 + b*x + c, 't').embeddings(QQbar)])
for d in (7, 10^17 + 7, 28847887119263714):
    K = QuadraticField(-d, 'q')
    print(d, K.gen().n(), K.gen_embedding(), [e(K.gen()) for e in K.embeddings(CC)])
# 2. several pairs with one real part
for f in [x^4 + 5*x^2 + 3, x^6 + 11*x^4 + 36*x^2 + 31, x^6 - 3*x^4 - 2*x^2 + 3, x^6 + 2*x^4 - 44*x^2 + 36, x^6 + 182, 3*x^6 + 646, x^6 - 50*x^4 - 14*x^2 + 16, x^8 - 9*x^6 - 45*x^4 + x^2 + 5, (x - 3)^4 + 5*(x - 3)^2 + 3, x^8 + 5*x^6 + x^4 + 5*x^2 + 2]:
    print(f, f.roots(QQbar, multiplicities=False))
    print(f.roots(CC, multiplicities=False))
    if f.is_irreducible():
        K.<w> = NumberField(f)
        print([e(w) for e in K.embeddings(QQbar)])
        for r in f.roots(CC, multiplicities=False):
            print(NumberField(f, 'v', embedding=r).gen_embedding())
