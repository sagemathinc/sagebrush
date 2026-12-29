# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    def show(f):
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)

    def maps(A, B, name=None, keep=True):
        rows = A.composite_fields(B, name, both_maps=True, preserve_embedding=keep)
        for M, f, g, n in rows:
            a, b = f(A.gen()), g(B.gen())
            print(M.variable_name(), M.absolute_degree(), a, b, n)
            print(f.domain() is A, g.domain() is B, f.codomain() is M, g.codomain() is M,
                  parent(a) is M, parent(b) is M, a == 0, a == None, b == 0, b == None)
            print(f(A.gen()^2 + 2) == a^2 + 2, g(B.gen() - 1) == b - 1,
                  f(A(0)) == 0, f(A(0)) == None, g(B(0)) == 0, g(B(0)) == None)
            if keep and A.gen_embedding() is not None and B.gen_embedding() is not None:
                print(QQbar(a) == QQbar(A.gen()), QQbar(b) == QQbar(B.gen()))
            if n != oo and n is not None:
                print(M.gen() == b + n*a)
        return len(rows)

    x = polygen(QQ, 'x')
    P = NumberField(x^2-2, 'a', embedding=1.4)
    Q = QuadraticField(3)
    B = NumberField(x^2-3, 'b', embedding=-1.7)
    N = NumberField(x^2-2, 'a', embedding=-1.4)
    U = NumberField(x^2-2, 'u')
    C = NumberField(x^3-2, 'd', embedding=1.2)
    D = NumberField(x^3-2, 'e', embedding=CC(-0.5, 1))
    F = NumberField(x-1, 'v', embedding=1)
    W = NumberField(x^4-2, 'w', embedding=1.1)
    H = NumberField(3*x^2+1, 'h', embedding=CC(0, -1))
    T = P.extension(x^2-3, 't')
    show(lambda: P.composite_fields(Q))
    show(lambda: P.composite_fields(B, 'c'))
    show(lambda: P.composite_fields(B, 'c', both_maps=True))
    show(lambda: P.composite_fields(B)[0] is NumberField(x^4-10*x^2+1, 'ab', embedding=-3.1))
    aa, bb = AA(2).sqrt(), AA(3).sqrt()
    S = NumberField(x^2-2, 's', embedding=aa)
    V = NumberField(x^2-3, 'v', embedding=bb)
    show(lambda: S.composite_fields(V)[0] is NumberField(x^4-10*x^2+1, 'sv', embedding=bb-aa))
    show(lambda: S.composite_fields(V)[0] is NumberField(x^4-10*x^2+1, 'sv', embedding=RR(bb-aa)))
    J = NumberField(x^2-2, 'j', embedding=QQbar(aa))
    show(lambda: J.composite_fields(V)[0] is NumberField(x^4-10*x^2+1, 'jv', embedding=QQbar(bb-aa)))
    show(lambda: B.composite_fields(P, 'a'))
    show(lambda: N.composite_fields(Q))
    show(lambda: P.composite_fields(B, preserve_embedding=False))
    show(lambda: C.composite_fields(D))
    show(lambda: P.composite_fields(H))
    show(lambda: T.composite_fields(QuadraticField(5)))
    show(lambda: T.composite_fields(Q, both_maps=True))
    show(lambda: P.composite_fields(QQ))
    show(lambda: P.composite_fields(B, ['foo', 'bar']))
    for A, L in ((P, Q), (B, P), (P, C), (C, D), (D, C), (C, C), (W, N), (P, W),
                 (P, N), (P, F), (F, N), (P, H), (P, CyclotomicField(4)), (U, B), (P, T),
                 (T, P), (T, B), (T, QuadraticField(5))):
        show(lambda: maps(A, L))
    show(lambda: maps(C, D, 'r', False))
    show(lambda: maps(QuadraticField(8), N, keep=False))
except Exception as e:
    print(type(e).__name__, str(e))
