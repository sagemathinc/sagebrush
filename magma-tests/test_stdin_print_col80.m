// print of a long point and the next value: no space past column 80, as Magma prints them
y := 10^69; E := EllipticCurve([0,y^2-1]); P := E![1,y]; O := E!0; print P, O;
print P, 5;
x := 10^79; print x, 5;
y := 10^78; print y, 5;
print "a", 10^79, 7;
print P, Matrix(Integers(),1,1,[7]);
print 10^40, 10^37, "\n", 7;
print P, [];
print P, {};
print P, [1..3];
Q<x> := PolynomialRing(Rationals());
g, s, t := Xgcd(x, 1/2);
print P, g;
print P, x + 1;
print P, x^2 - 3*x;
