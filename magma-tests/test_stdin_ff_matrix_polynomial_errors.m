// Magma 2.30-1, B2031
F := GF(2); A := Matrix(F,1,1,[1]); Matrix(F,1,1,[A[1]]);
F := GF(2); P<x> := PolynomialRing(F); Evaluate(x, Matrix(F,1,1,[1]));
P<x> := PolynomialRing(GF(2)); Q<y> := PolynomialRing(GF(4)); Resultant(x, y+1);
P<x> := PolynomialRing(Integers());
Evaluate(x, []);
Derivative(0);
P<x> := PolynomialRing(GF(2)); Resultant(x, x+1);
