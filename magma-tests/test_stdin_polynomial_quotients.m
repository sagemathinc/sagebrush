// Quotients of polynomials over Z or Q (not made by FunctionField): membership in the integers and rationals by value, squares and units.
PZ<x> := PolynomialRing(Integers()); PQ<y> := PolynomialRing(Rationals());
1/x in Integers(); x/(x+1) in Rationals(); 1/y notin Integers(); (2*x)/(4*x) in Integers(); (2*x)/(4*x) in Rationals(); 1/PZ!2 in Integers(); 1/PZ!2 in Rationals(); (2*x)/x in Integers(); (x-x)/x in Integers();
y/(2*y) in Integers(); y/(2*y) in Rationals(); (3*y)/y in Integers(); (3*y)/y in Rationals(); 1/x notin Rationals();
IsSquare(1/x); IsSquare(x/(x+1)); IsSquare(1/PQ!2); IsSquare(1/PQ!4); IsSquare(1/PZ!4); IsSquare(x^2/(x+1)^2); IsSquare((x-x)/x); IsSquare(4*y^2/(9*y^2+6*y+1)); IsSquare(1/(1-x)^2); IsSquare(x/(4*x)); IsSquare(-1/x^2); IsSquare((2*x)^2/x^2); IsSquare((y-1/2)^2/(3-y)^2);
IsUnit(x/x); IsUnit(1/x); IsUnit((x-x)/x); IsUnit(y/(y+1));
Sqrt(1/x^2); Sqrt(y^2/(y+1)^2);
