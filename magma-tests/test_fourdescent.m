// FourDescent: the number of 4-coverings above a 2-covering y^2 = quartic
// and their type (the models are other, equally valid, choices than
// Magma's: only counts are compared)
P<x> := PolynomialRing(Rationals());
C := HyperellipticCurve(x^4 + 4*x + 4);
C;
L := FourDescent(C);
Type(L), #L, Type(L[1]);
[#FourDescent(HyperellipticCurve(f)) : f in [x^4 - 3, (x^2 + 1)*(x^2 - 7), 2*x^4 + 3*x^3 - x + 7,
    5*x^4 + 2*x^3 - 5*x^2 + 2*x + 5, -3*x^4 + 4*x^3 + 104*x^2 - 68*x - 916, 4*x^4 - 235*x^2 + 4]];
HyperellipticCurve(x^4/3 + x - 1);
HyperellipticCurve(-x^4 + 1);
