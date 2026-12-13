# RealField(p) against floats and other fields at the lower precision, and hashes that agree with
# it (audit B1590 item 4): RealField(80)(1) + 2^-53 == 1.0 and hash(x) == hash(1.0).
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
R = RealField(80)
x = R(1) + R(2)**-53
show("80 1+2^-53 vs 1.0", lambda: (x == 1.0, hash(x) == hash(1.0), {x: 7}.get(1.0), x != 1.0, x < 1.0, x > 1.0, x <= 1.0, 1.0 == x))
y = R(1) + R(2)**-52
show("80 1+2^-52 vs 1.0", lambda: (y == 1.0, y == 1.0 + 2.0**-52, hash(y) == hash(1.0 + 2.0**-52), y > 1.0))
z = R(1)/3
show("80 1/3 vs float", lambda: (z == 1/3., hash(z) == hash(1/3.), z > 1/3., z < 1/3.))
v = RealField(200)(2)**-60 + 1
show("200 vs RR", lambda: (v == RR(1), hash(v) == hash(RR(1)), v == 1, v == 1.0))
show("80 vs RDF", lambda: (x == RDF(1), hash(x) == hash(RDF(1))))
show("80 integral hash", lambda: (hash(R(3)) == hash(3), hash(R(0.5)) == hash(0.5)))
show("80 huge", lambda: (R(2)**2000 == float('inf'), R(2)**2000 > 1e308))
show("80 nan", lambda: (R('nan') == float('nan'),))
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
R = RealField(80)
a = R(2^60 + 1)
show("int big", lambda: (a == 2^60 + 1, a == int(2^60 + 1), hash(a) == hash(2^60 + 1), hash(a) == hash(float(2^60)), a == float(2^60)))
show("inf", lambda: (R('inf') == float('inf'), hash(R('inf')) == hash(float('inf'))))
b = RealField(100)(1) + RealField(100)(2)**-90
show("mp vs mp", lambda: (b == R(1), R(1) == b, hash(b) == hash(R(1)), b > R(1)))
show("RDF vs 80", lambda: (RDF(1) == R(1) + R(2)**-53, RR(1) == R(1) + R(2)**-53))
# equal values hash equal: one set element, a dict lookup hit (the hash contract ruled on #12799)
R80 = RealField(80); R100 = RealField(100); R40 = RealField(40); R200 = RealField(200)
pairs = [("80 1+2^-53 / 1.0", R80(1) + R80(2)**-53, 1.0),
         ("100 1+2^-90 / R80 1", R100(1) + R100(2)**-90, R80(1)),
         ("200 1+2^-60 / RR 1", R200(1) + R200(2)**-60, RR(1)),
         ("200 1+2^-60 / RDF 1", R200(1) + R200(2)**-60, RDF(1)),
         ("100 1/3 / 80 1/3", R100(1)/3, R80(1)/3),
         ("80 1/3 / float", R80(1)/3, 1/3.),
         ("80 2^2000 / inf", R80(2)**2000, float('inf'))]
for lab, a, b in pairs:
    show(lab, lambda: (a == b, hash(a) == hash(b), len({a, b}), {a: 7}.get(b)))
# Codex's round-1 review of #12798: RR keeps its exponent range, directed rounding, equal keys of two
# precisions, literals after x + 0, underflow against a float
def show2(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
R = RealField(80); S = RealField(40)
x = R(2)^-2000; y = R(2)^2000
show2("1 range", lambda: (x == RR(0), x > RR(0), y == RR('inf'), y < RR('inf')))
U = RealField(80, rnd='RNDU'); u = U(1) + U(2)^-55; v = RR(1) + RR(2)^-52
show2("2 rndu", lambda: (u == v, u < v, u == RR(1)))
a = R(2)^2000; b = S(2)^2000
show2("3 big keys", lambda: (a == b, hash(a) == hash(b), {a: 7}.get(b)))
a2 = R(2)^-2000; b2 = S(2)^-2000
show2("3 small keys", lambda: (a2 == b2, hash(a2) == hash(b2), {a2: 7}.get(b2)))
show2("3 inf keys", lambda: (R('inf') == S('inf'), hash(R('inf')) == hash(S('inf')), {R('-inf'): 7}.get(S('-inf'))))
t = 1.2345678901234567
show2("4 t+0", lambda: {t + 0: 7}.get(t))
show2("4 t*1", lambda: {t * 1: 7}.get(t))
x5 = R(1) + R(2)^-53; f = float(1)
show2("5 order", lambda: (x5 == f, hash(x5) == hash(f), {x5: 7}.get(f), len({x5, f})))
t6 = 1.2345678901234567e-400
show2("6 underflow", lambda: (t6 == float(0), t6 == RDF(0), t6 == RR(0)))
show2("7 80 vs 80-inf float", lambda: (R(2)^2000 == float('inf'), hash(R(2)^2000) == hash(float('inf'))))
show2("9 80 1/3 float", lambda: (R(1)/3 == 1/3., len({R(1)/3, 1/3.})))
# Codex final round on #12798: literals against floats, mixed fields in directed rounding, floats of directed-rounding fields
def show3(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
t = 0.3333333333333333
show3("lit 16 digits", lambda: (t == float(t), t == RDF(t), t == RR(t), hash(t) == hash(RR(t)), {t: 7}.get(RR(t)), len({t, RR(t)})))
t2 = 0.1234567890123456
show3("lit 16 digits b", lambda: (t2 == float(t2), t2 == RDF(t2), t2 == RR(t2), hash(t2) == hash(float(t2))))
H = RealField(100); U = RealField(80, rnd='RNDU'); D = RealField(80, rnd='RNDD')
x = H(1) + H(2)^-90
show3("H vs U", lambda: (x == U(1), x > U(1), U(1) < x))
z = H(1)/3
show3("H vs D", lambda: (z == D(z), z > D(z), z == U(z), z < U(z)))
a = U(1)/3; f = float(a)
show3("U float", lambda: (a == f, a == RDF(f), a == RR(f), a < f, hash(a) == hash(f)))
b = D(1)/3; g = float(b)
show3("D float", lambda: (b == g, b == RDF(g), b == RR(g), b > g, hash(b) == hash(g)))
