// Fields given by a polynomial: orders, groups and points
R<t> := PolynomialRing(GF(3));
F<a> := ext< GF(3) | t^2+1 >;
E := EllipticCurve([F | a, 1]);
#E;
AbelianGroup(E);
Order(E![0,1]);
P := E![2, a+1];
7*P;
Points(E, a+2);
F<a> := ext< GF(3) | t^2+t+2 >;
E := EllipticCurve([F | a, 1]);
#E;
Points(E, a);
Order(E![a^2, a^2]);
R<t> := PolynomialRing(GF(2));
F<a> := ext< GF(2) | t^4+t^3+1 >;
E := EllipticCurve([F | 1,0,0,0,a]);
#E;
Order(E![a^2, a^5]);
// two fields of four elements in one program
D := EllipticCurve([GF(4) | 1,0,0,0,1]);
#QuadraticTwist(D);
K<b> := ext< GF(2) | t^2+t+1 >;
C := EllipticCurve([K | 1,0,0,0,1]);
Points(C, 1);
#QuadraticTwist(C);
// a large field
K<b> := ext< GF(2) | t^32+t^7+t^3+t^2+1 >;
E := EllipticCurve([K | 1,0,0,0,1]);
Points(E, 1);
#E;
#Points(E, b);
#QuadraticTwist(E);
