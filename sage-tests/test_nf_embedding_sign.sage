# (sign of an embedding given to NumberField: quadratic and cubic fields, both signs, real and complex targets)
def T(n, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print(n, '|', r)
x = polygen(QQ, 'x')
s2 = AA(2).sqrt()
Fs = [('m1.41', NumberField(x^2-2, 'k', embedding=-1.41)), ('p1.41', NumberField(x^2-2, 'k', embedding=1.41)),
      ('AA-', NumberField(x^2-2, 'k', embedding=-s2)), ('AA+', NumberField(x^2-2, 'k', embedding=s2)),
      ('none', NumberField(x^2-2, 'k')), ('shift-', NumberField(x^2-2*x-2, 'k', embedding=-0.7)), ('shift+', NumberField(x^2-2*x-2, 'k', embedding=2.7)),
      ('neg lead', NumberField(-x^2+3, 'k', embedding=-1.7)), ('nonmonic', NumberField(3*x^2-5, 'k', embedding=-1.3)),
      ('cubic -', NumberField(x^3-3*x+1, 'k', embedding=-1.9)), ('cubic mid', NumberField(x^3-3*x+1, 'k', embedding=0.3)), ('cubic +', NumberField(x^3-3*x+1, 'k', embedding=1.5)),
      ('cube -', NumberField(x^3+2, 'k', embedding=-1.26)), ('cube +', NumberField(x^3-2, 'k', embedding=1.26)),
      ('QQ[-s]', QQ[-sqrt(2)]), ('QQ[s]', QQ[sqrt(2)]), ('QQ[1-s3]', QQ[1-sqrt(3)]), ('QQ[AA-]', QQ[AA(-sqrt(5))]), ('Q(2)', QuadraticField(2, 'k'))]
for n, K in Fs:
    k = K.gen()
    T(n, lambda: (k > 0, k < 0, 0 < k, k >= 1, k <= -1, k + 1 > 0, k^2 > 1, -k > 0, k < k + 1))
    T(n+' sorted', lambda: sorted([k, K(1), K(0), -k, k + 1/2]))
    T(n+' max', lambda: (max(k, 0), min(k, 0), max(k, -k)))
    T(n+' vector', lambda: vector([k, 1]) < vector([K(0), 5]))
for n, K in Fs[:4] + Fs[5:]:
    k = K.gen()
    T(n+' n', lambda: (k.n(60), (k^2 + k).n(60)))
    T(n+' abs', lambda: (abs(k), abs(k + 1)))
    T(n+' alg', lambda: (AA(k), QQbar(k + 1), QQbar(k) == QQbar(-k)))
    T(n+' is', lambda: (K, K.gen_embedding()) if False else K)
    T(n+' sign', lambda: (k.sign(), (k + 1).sign(), (-k).sign(), K(0).sign()) if K.degree() == 2 else ())
    T(n+' floor', lambda: (floor(k), floor(-k), ceil(k)) if K.degree() == 2 else ())
print(NumberField(x^2-2, 'k', embedding=-1.41) == NumberField(x^2-2, 'k', embedding=1.41), NumberField(x^2-2, 'k', embedding=-1.41) == NumberField(x^2-2, 'k'))
for e in [-I, I, CC(0, -1.7), CC(0, 1.7)]:
    f = x^2 + (1 if e in (I, -I) else 3)
    K = NumberField(f, 'k', embedding=e); k = K.gen()
    T('complex', lambda: (K, QQbar(k), k.n(60)))
