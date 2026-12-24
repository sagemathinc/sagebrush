# Vectors and matrices of polynomials beside residues and elements of finite fields; number fields beside AA and QQbar.
def T(n, f):
    try:
        r = f()
        print(n, '|', r)
    except Exception as e:
        print(n, '|', type(e).__name__)

x = GF(7)['x'].gen()
u, v = GF(7)['x,y'].gens()
X, Y = ZZ['x,y'].gens()
r = Integers(6)['x'].gen()
t = GF(4, 'c')['x'].gen()
z = ZZ['x'].gen()
q = QQ['x'].gen()
K = QuadraticField(2, 'a')
S = [('3 in GF(7)', GF(7)(3)), ('0 in GF(7)', GF(7)(0)), ('c', GF(4, 'c').gen()), ('2 mod 6', Mod(2, 6)), ('5 mod 6', Mod(5, 6)), ('d', GF(49, 'd').gen())]
E = [('x', x), ('u', u), ('1/v', 1/v), ('1/x', 1/x), ('r', r), ('t', t), ('X', X), ('z', z), ('q', q), ('a*x', K['x'].gen()*K.gen()), ('1/z', 1/z), ('1/Y', 1/Y)]
for n, k in S:
    for m, e in E:
        w = vector([e + 1, 1])
        M = matrix([[e, 1], [0, e]])
        T((n, m, 'k*v'), lambda: (k*w).list())
        T((n, m, 'v*k'), lambda: (w*k).list())
        T((n, m, 'v + k'), lambda: w + k)
        if (n, m) != ('c', 'q'):  # (Sage's ZeroDivisionError for the matrix)
            T((n, m, 'k*M'), lambda: (k*M).list())
            T((n, m, 'M*k'), lambda: (M*k).list())
            T((n, m, 'M + k'), lambda: (M + k).list()[0])
            T((n, m, 'k + M'), lambda: (k + M).list()[0])
            T((n, m, 'M - k'), lambda: (M - k).list()[3])
            T((n, m, 'k - M'), lambda: (k - M).list()[3])
        T((n, m, '2 x 3'), lambda: matrix([[e, 1, 2], [0, e, 1]]) + k)
        if '6' not in n and (n, m) != ('c', 'q'):  # (Z/6: test/sage-polynomial-deviations.test.ts)
            one = e.parent()(1)
            T((n, m, 'v/k'), lambda: (vector([e + 1, one])/k).list())
            T((n, m, 'M/k'), lambda: (matrix([[e, one]])/k).list())
s = SR.var('s')
for n, k in S:
    T((n, 'SR'), lambda: k*vector([s, 1]))
    T((n, 'SR matrix'), lambda: matrix([[s, 1]])*k)
    T((n, 'SR numbers'), lambda: matrix(SR, [[1, 2]])*k)
    T((n, 'SR vector'), lambda: vector(SR, [1, 2])*k)
P = QQ['x'].gen()
fields = [('a', K), ('i', QuadraticField(-1, 'i')), ('w', CyclotomicField(5, 'w')), ('t', NumberField(P^3 - 2, 't', embedding=AA(2)^(1/3))), ('b', NumberField(P^2 - 2, 'b'))]
for n, F in fields:
    k = F.gen()
    for m, R, e in (('QQbar', QQbar, QQbar(sqrt(2))), ('AA', AA, AA(sqrt(3))), ('I', QQbar, QQbar(I))):
        A = matrix([[k, 1], [0, k]])
        B = matrix([[e, 1], [1, e]])
        for o, f in (('*', lambda G, H: G*H), ('+', lambda G, H: G + H), ('-', lambda G, H: G - H)):
            T((n, m, o), lambda: (f(A, B).base_ring(), f(A, B) == f(A.change_ring(R), B)))
            T((m, n, o), lambda: (f(B, A).base_ring(), f(B, A) == f(B, A.change_ring(R))))
        T((n, m, 'v'), lambda: ((A*vector([e, 1])).base_ring(), A*vector([e, 1]) == vector([R(k)*e + 1, R(k)])))
