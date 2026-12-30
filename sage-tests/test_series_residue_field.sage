# Series with the residue field of a prime of a number field: nothing comes from QQ (a TypeError),
# while GF(11) and QQ meet in a product; residues add and multiply among themselves.
x = polygen(QQ, 'x')
K.<a> = NumberField(x^2 + 5)
R.<t> = PowerSeriesRing(QQ)
L.<u> = LaurentSeriesRing(QQ)
def show(f):
    try:
        r = f()
        print(r, '|', parent(r))
    except (TypeError, ArithmeticError) as e:
        print(type(e).__name__)
for F in (K.prime_above(11).residue_field(), K.prime_above(3).residue_field(), GF(11)):
    c = F(2)
    for f in (1 + t + O(t^3), u^-1 + 1 + O(u^2)):
        for h in (lambda: c*f, lambda: f*c, lambda: f/c, lambda: f + c):
            show(h)
    P = PowerSeriesRing(F, 'y'); y = P.gen()
    show(lambda: c*(1 + y + O(y^3)))
    show(lambda: (1 + y + O(y^3))/c + c)
    show(lambda: (1 + y + O(y^3))*(1/2))
F = K.prime_above(11).residue_field()
print(F.gen(), F.lift_map()(F.gen()), K.prime_above(3).residue_field().gen())
