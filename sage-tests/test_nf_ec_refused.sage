# a curve over a number field, given by rational elements of it, is refused, not made over QQ (Sage makes it: 12, 8 and 8)
for F in (QuadraticField(-3, "s3"), QuadraticField(-1, "i5"), QuadraticField(2, "a2"), CyclotomicField(3)):
    for nm, f in (("[0, 1]", lambda: EllipticCurve([F(0), F(1)])), ("[0, 1] mixed", lambda: EllipticCurve([F(0), 1])), ("[-1, 0]", lambda: EllipticCurve([-1, F(0)])), ("five", lambda: EllipticCurve([F(0), 0, 0, 0, F(1)])), ("tuple", lambda: EllipticCurve((F(0), F(1)))), ("two", lambda: EllipticCurve(F(0), F(1))), ("j", lambda: EllipticCurve(j=F(5))), ("from_j", lambda: EllipticCurve_from_j(F(1728))), ("vector", lambda: EllipticCurve(vector([F(0), F(1)])))):
        try: print(nm, f().base_ring())
        except (NotImplementedError, TypeError) as e: print(nm, "|", type(e).__name__)
print(EllipticCurve(QQ, [QuadraticField(2)(0), 1]).torsion_order(), EllipticCurve([0, 1])(QuadraticField(2)(2), 3))
