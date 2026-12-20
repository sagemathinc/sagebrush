# Sage 10.10. Keep each exception local to the expression that raised it.
def probe(label, expression):
    try:
        value = expression()
    except Exception as error:
        value = type(error).__name__
    print(label, value)

for mode in ("series", "val-unit", "terse", "digits", "bars"):
    K = Qp(5, 4, print_mode=mode, names="pi", show_prec="bigoh")
    R = Zp(5, 4, print_mode=mode, show_prec=False)
    print(mode, K(-25), K(-3/25), K(0, 2), R(-1), R(0, 2))
    print(K.integer_ring()(5), R.fraction_field()(1/5))
    probe("dots", lambda: Zp(5, 4, print_mode=mode, show_prec="dots")(1))
    probe("terms", lambda: Zp(5, 4, print_mode=mode, print_max_terms=2)(-1))
    print(Zp(5, 4, print_mode=mode, print_max_terms=-1)(-1))

print(Qp(2, 4, print_mode="terse", print_pos=False)(-1),
      Qp(2, 4, print_mode="val-unit", print_pos=False)(-2))

B = Qp(5, 4, print_mode="bars", print_pos=False, print_sep=":")
D = Qp(5, 4, print_mode="digits")
print(B(-25), B(-3/25), B(1/2), B(1/5**6))
print([B(0, n) for n in (-2, 0, 1, 3)], [D(0, n) for n in (-2, 0, 1, 3)])
print(Qp(5, 4, print_mode="bars", show_prec=False, print_max_terms=2)(-25))
print(latex(Qp(5, 3, names=("pi",))(10)), Qp(5, 3)(10))
print(QQ.completion(3, 6), QQ.completion(5, 4, extras={"print_mode":"terse"})(-1))
print(QQ.completion(infinity, 53))
for K in (Qp(5, 4), Zp(5, 4)):
    print(K.ramification_index(), K.inertia_degree(), K.relative_degree(), K.absolute_e(), K.relative_f())
    print(K.uniformiser(), K.uniformizer_pow(3), K.uniformizer_pow(infinity))
    probe("negative", lambda: K.uniformiser_pow(-1))

x = polygen(QQ)
L = NumberField(x**2 - 2, "a")
for p in (2, 3, 7):
    P = L.prime_above(p)
    probe("completion", lambda: L.completion(P, 6))
    print(p, L.hilbert_symbol(-1, -1, P), L.hilbert_symbol(3, p, P), L.hilbert_symbol(0, 1, P))
probe("split", lambda: L.hilbert_symbol(1, 2, 7))
print(L.hilbert_symbol(3, 3, 3))
C = NumberField(x**3 - 2, "b")
print([C.hilbert_symbol(C(2), C(1/5), P) for P in C.primes_above(5)])
for mode in ("digits", "bars"):
    T = Qp(3, 6, print_mode=mode, show_prec=False, print_max_terms=3)
    print(T(28), T(28/3), T(28/27), T(1/9))
print(Qp(5, 5, print_mode="digits", show_prec="bigoh", print_max_terms=0)(3))
