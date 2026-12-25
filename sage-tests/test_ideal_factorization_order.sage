# The order of factorizations of ideals of a quadratic field: by the Hermite forms of
# the ideals, on the field's integral basis (Sage 10.10).
x = polygen(QQ, 'x')
K = QuadraticField(-1, 'i'); i = K.gen(); F = K.ideal(2 - i).factor(); G = K.ideal(5).factor()
print(F == G, F < G, G < F, F <= G, F >= G, K.ideal(1 + i).factor() < K.ideal(2).factor(), K.ideal(2).factor() < K.ideal(1 + i).factor())
for f in (x^2 + 1, x^2 + 5, x^2 - 5, x^2 + 23, x^2 - 12, x^2 - 45, x^2 + 63, x^2 - x + 6, x^2 + x + 1):
    K = NumberField(f, 'a'); a = K.gen(); print(f)
    I = [K.ideal(v) for v in (1, 2, 3, 6, 1 + a, 2 - a, 2 + a, 7, 3 - a, 10)]
    I += sorted((q for p in (2, 3, 7, 11) for q, _ in K.ideal(p).factor()), key=lambda q: str(q.basis()))
    F = [J.factor() for J in I]
    for A in F:
        print(''.join('=' if A == B else '<' if A < B else '>' for B in F))
