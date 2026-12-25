# Sage 10.10. The default real places and explicit precision round differently.
def err(f):
    try: return f()
    except Exception as e: return type(e).__name__
x = polygen(QQ, 'x')
K = NumberField(x^3-x-1,'a')
a = K.gen()
print(a.complex_embeddings(), abs(a), err(lambda: a.n()), err(lambda: N(a)))
print([s(a) for s in K.embeddings(QQbar)])
print([s(a) for s in K.embeddings(RR)], [s(a) for s in K.embeddings(CC)])
print(K.embeddings(CC)[0])
# Default real image, both here and as the first place below
# Sage 10.10   1.324717957244746025960912521898
# Sagebrush    1.324717957244746025960908854478
# Sage 10.10 with explicit prec=106 agrees with Sagebrush. The rational
# interval below brackets the unique real root and excludes the default
# Sage approximation. Keep the certified rounding in both cases.
print([s(a) for s in K.real_places()])
print([s(a) for s in K.places()])
print([s(a) for s in K.real_places(prec=106)])
t = 1324717957244746025960908854478/10^30
print((x^3-x-1)(t) < 0 < (x^3-x-1)(t+1/10^30))
R = QuadraticField(2,'r')
r = R.gen()
print(r.n(), N(r), r.n(80), abs(-r), r.complex_embeddings())
print([s(r) for s in R.real_places()], [s(r) for s in R.embeddings(RealField(80))])
print(NumberField(x^2-2,'a',embedding=-1.4).gen().n())
print(NumberField(x^3-2,'a',embedding=1.26).gen().n())
print(NumberField(x^2+1,'a',embedding=I).gen().n())
print(QuadraticField(5/2).gen().n(), NumberField(3*x-2,'b').gen().n())
J = QuadraticField(-3,'b')
b = J.gen()
print(b.n(80), N(b), J(1/2).n().parent(), abs(b), abs(b+1))
print([s(b) for s in J.places()], J.real_places(), b.complex_embeddings())
print([s(b) for s in J.embeddings(QQbar)])
C = CyclotomicField(5,'z')
z = C.gen()
print(N(z), z.n(80), abs(z), z.complex_embeddings())
print([s(z) for s in C.embeddings(QQbar)], [s(z) for s in C.places()])
print(CyclotomicField(8).gen().n(), CyclotomicField(3).gen().n())
E = NumberField(x^3-2,'e',embedding=1.26)
e = E.gen()
print(sorted([e,-e,E(0),e+1]), e > 1, e < 2, abs(-e))
print(RR(0.5) in E, RR(0.5) in K, RR(0.5) in J)
print([s.codomain() for s in E.places(prec=53)], [s.codomain() for s in E.places(True)])
print([s(r) for s in R.places(all_complex=True)])
print([s(e) for s in E.places(all_complex=True,prec=80)])
# Other display differences seen in the Sage 10.10 probes (Sage first).
# The two default real places of x^4-2 have magnitudes
# 1.189207115002721066717492233629 versus 1.189207115002721066717499970560.
# Explicit 106-bit places again agree with the latter. At prec=53, the
# double approximation of the positive root of x^2-2 is 1.414213562373095
# versus 1.4142135623730951. The negative root agrees. Numerical places
# here round isolated roots, including the complex representatives.
# Exact QQbar embeddings can format the same image differently. For
# QuadraticField(-1) the upper image is 1*I versus I, and for 3*x^2+1
# it is 0.?e-19 + 0.5773502691896258?*I versus 0.5773502691896258?*I.
# The real part is exactly zero. For cyclotomic orders 3 and 6 the real
# part is exactly +/-1/2, displayed with 15 versus 17 fractional digits.
