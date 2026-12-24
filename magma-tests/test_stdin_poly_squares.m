// IsSquare, Sqrt and IsUnit of polynomials, reals, rational functions and matrices (#2924, #3064): a polynomial's
// square root, not "false" for every one.
P<x> := PolynomialRing(Rationals());
Z<t> := PolynomialRing(Integers());
G<u> := PolynomialRing(GF(7));
IsSquare(x^2); IsSquare(4*x^2); IsSquare(P!0); IsSquare(P!4); IsSquare(P!(1/4)); IsSquare(P!2); IsSquare(P!-4);
IsSquare(2*x^2); IsSquare(x); IsSquare(-x^2); IsSquare(x^2 - 2*x + 1); IsSquare((3*x - 2)^2/9); IsSquare((x^2 - 3)^4); IsSquare(x^4 + x^2 + 1/4);
IsSquare(x^2 + 2*x + 4); IsSquare(x^4 + 2*x^3 + 3*x^2 + 2*x + 4); IsSquare(x^5*(x + 1)^2); IsSquare(x^6*(x + 1)^2);
b, s := IsSquare(x^2); Parent(s); b, s := IsSquare(x); b; assigned s;
IsSquare((3*t - 2)^2); IsSquare((-t + 1)^2); IsSquare(2*t^2); IsSquare(t^4 + 2*t^2 + 2); IsSquare((2*t^2 + t - 5)^6); IsSquare(9*(2*t + 4)^2); IsSquare(Z!0);
b, s := IsSquare(4*t^2); Parent(s);
IsSquare((3*u - 2)^2); IsSquare(G!0); IsSquare(G!2); IsSquare(G!3); IsSquare(4*(u^2 + u + 3)^2); IsSquare(3*u^2); IsSquare(u^3); IsSquare(u^2 + 1);
F2<y> := PolynomialRing(GF(2)); IsSquare(y^2 + 1); IsSquare(y^2 + y); IsSquare(F2!1);
F4<a> := GF(4); R4<z> := PolynomialRing(F4); IsSquare(z^2 + a); IsSquare(a*z^2 + 1); IsSquare(z^2 + a*z);
F9<c> := GF(9); R9<v> := PolynomialRing(F9); IsSquare((c*v + 1)^2); IsSquare(c*v^2); IsSquare((v + c)^4); IsSquare(R9!c^2);
Sqrt(x^2 - 2*x + 1); Sqrt(4*t^2); Sqrt(2*u^2); Sqrt(P!0);
Sqrt(x);
Sqrt(3*u^2);
F<w> := FunctionField(Rationals()); IsSquare(w^2); IsSquare((-w + 1)^2); IsSquare((w^2 - 1)^2/(w + 3)^2); IsSquare(F!(4/9)); IsSquare(w); IsSquare(2*w^2); IsSquare(F!0);
IsSquare(2.25); IsSquare(-2.25); IsSquare(0.0); IsSquare(-4); IsSquare(-1/4);
IsSquare([1]);
IsSquare(Integers());
IsSquare(Matrix(Rationals(), 1, 1, [4]));
IsUnit(G!3); IsUnit(u); IsUnit(G!0); IsUnit(1.5); IsUnit(0.0); IsUnit(w); IsUnit(F!0);
IsUnit(Matrix(GF(5), 2, 2, [1,2,3,4])); IsUnit(Matrix(GF(5), 2, 2, [1,2,2,4])); IsUnit(Matrix(Rationals(), 2, 2, [1,2,3,4])); IsUnit(Matrix(Integers(), 2, 2, [1,2,3,5])); IsUnit(Matrix(Integers(), 2, 2, [1,2,3,4]));
IsUnit(Matrix(Integers(), 1, 2, [1,2]));
IsUnit([1]);
IsUnit(Integers());
