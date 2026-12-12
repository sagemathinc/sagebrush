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
