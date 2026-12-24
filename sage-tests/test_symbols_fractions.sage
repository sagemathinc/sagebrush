# A symbolic expression with a polynomial, a fraction of polynomials or an element of a quotient ring: the first two
# meet it in SR, the last has no common parent with it, and nothing over a finite field or Zmod(n) has. A symbol is
# never the variable of the ring.
p = var('p'); y = var('x')
def go(n, f):
    try:
        r = f(); print(n, '::', r, '|', parent(r))
    except Exception as e:
        print(n, '::', type(e).__name__)
for n, K in [("ZZ", ZZ), ("QQ", QQ), ("QQbar", QQbar), ("AA", AA), ("Q(sqrt 2)", QuadraticField(2, 'w')), ("Q(i)", QuadraticField(-1, 'i')), ("GF(5)", GF(5)), ("GF(25)", GF(25, 'c')), ("Zmod(6)", Zmod(6)), ("RR", RR)]:
    X = K['x'].gen(); T = [("x", X)]
    if n != "RR":
        T += [("0", 0*X), ("1", X^0)]
    if n != "Zmod(6)":
        T += [("1/x", 1/X), ("f", (2*X + 3)/(X^2 + X)), ("2/(3*x)", 2/(3*X))]
    if n in ("ZZ", "QQ", "QQbar", "AA", "GF(5)", "GF(25)", "Zmod(6)"):
        S = K['x'].quotient(X^2 + 1, 't'); T += [("t", S.gen()), ("S(1)", S(1))]
    for l, a in T:
        if a and l not in ("t", "S(1)"):
            go("%s SR(%s)" % (n, l), lambda: SR(a))
        for m, s in [("p", p), ("x", y), ("2", SR(2)), ("1", SR(1)), ("p*x + 1", p*y + 1), ("pi", pi), ("sqrt(2)", sqrt(2))]:
            ops = [("s*a", lambda: s*a), ("a*s", lambda: a*s), ("a/s", lambda: a/s), ("s/a", lambda: s/a), ("a == s", lambda: a == s), ("s == a", lambda: s == a), ("bool", lambda: bool(a == s))]
            if m not in ("pi", "sqrt(2)"):
                ops += [("s + a", lambda: s + a), ("a + s", lambda: a + s), ("s - a", lambda: s - a), ("a - s", lambda: a - s)]
            for op, f in ops:
                go("%s a=%s s=%s %s" % (n, l, m, op), f)
r = p == 2; x = QQ['x'].gen()
for n, a in [("1/x", 1/x), ("x", x), ("SR(x)", y), ("2", 2), ("1/2", 1/2), ("1/x over QQbar", 1/QQbar['x'].gen()), ("1/x over RR", 1/RR['x'].gen()), ("1.5", 1.5), ("SR(1)", SR(1)), ("t", QQ['x'].quotient(x^2 + 1, 't').gen()), ("GF(5)", 1/GF(5)['x'].gen())]:
    for op, f in [("a == r", lambda: a == r), ("r == a", lambda: r == a), ("a != r", lambda: a != r), ("r != a", lambda: r != a)]:
        go("r = (p == 2), a = %s: %s" % (n, op), f)
# I and 2*I + 1 are elements of Q(i): they go into the coefficients where the field has I. The other symbolic
# constants meet a polynomial in SR, but // converts them. Without an embedding a field has no way to SR.
z = polygen(QQ, 'z')
for n, K in [("QQbar", QQbar), ("Q(i)", QuadraticField(-1, 'i')), ("Q(2i)", QuadraticField(-4, 'k')), ("Q(z4)", CyclotomicField(4)), ("Q(z8)", CyclotomicField(8)), ("Q(j), j = -I", NumberField(z^2 + 1, 'j', embedding=CC(-I))), ("Q(j)", NumberField(z^2 + 1, 'j')), ("Q(cbrt 2)", NumberField(z^3 - 2, 'u')), ("GF(5)", GF(5)), ("Zmod(6)", Zmod(6))]:
    X = K['x'].gen(); T = [("x", X), ("x^3 + 2*x + 1", X^3 + 2*X + 1), ("3", 3*X^0)]
    if n != "Zmod(6)":
        T += [("x^2/(x^2 + 2)", X^2/(X^2 + 2))]
    if n == "QQbar":
        T += [("t", K['x'].quotient(X^2 + 1, 't').gen())]
    for m, s in [("I", I), ("2*I + 1", 2*I + 1)]:
        for l, a in T:
            for op, f in [("s + a", lambda: s + a), ("a + s", lambda: a + s), ("s - a", lambda: s - a), ("a - s", lambda: a - s), ("s*a", lambda: s*a), ("a*s", lambda: a*s), ("a/s", lambda: a/s), ("s/a", lambda: s/a), ("a == s", lambda: a == s), ("s == a", lambda: s == a), ("a != s", lambda: a != s), ("s != a", lambda: s != a)]:
                go("%s a=%s s=%s %s" % (n, l, m, op), f)
            if l in ("x", "x^3 + 2*x + 1", "3"):
                for op, f in [("a//s", lambda: a//s), ("a%s", lambda: a%s), ("quo_rem", lambda: a.quo_rem(s)), ("gcd", lambda: a.gcd(s))]:
                    go("%s a=%s s=%s %s" % (n, l, m, op), f)
    for m, s in [("2", SR(2)), ("1/2", SR(1/2)), ("sqrt(2)", sqrt(2)), ("p", p)]:
        for l, a in T:
            for op, f in [("s*a", lambda: s*a), ("a/s", lambda: a/s), ("a == s", lambda: a == s), ("s == a", lambda: s == a), ("a != s", lambda: a != s)]:
                go("%s a=%s s=%s %s" % (n, l, m, op), f)
            if m != "p" and (n, m) != ("Q(z8)", "sqrt(2)"):
                go("%s a=%s s=%s a//s" % (n, l, m), lambda: a//s)
X = QQbar['x'].gen()
go("(x - I)*(x + I)", lambda: (X - I)*(X + I)); go("I/(x + I)", lambda: (I/(X + I)).denominator()); go("I*x^2 + (1 + I)*x - I", lambda: I*X^2 + (1 + I)*X - I)
