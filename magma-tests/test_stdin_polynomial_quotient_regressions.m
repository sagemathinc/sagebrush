// Expected values and errors from the Magma 2.18-5 review.
F<u> := FunctionField(Rationals());
R := IntegerRing(F);
a := R.1/(R.1+1);
a;
Parent(a) eq F;

P<t> := PolynomialRing(Rationals());
Z<y> := PolynomialRing(Integers());
q := t/(t+1);
(t^100-1)/(t^100-1);
Parent((t^100-1)/(t^100-1)) eq F;
#{q,q};
(t/(P!1)) eq y;
q + y;
q in FunctionField(Rationals());
q div [1,2];
q /:= t-t;

same := (2*t)/(2*t+2);
S := {q,same};
#S;
F<v> := FunctionField(Rationals());
same in S;

// The numerator is a unit, so there is no polynomial gcd to compute.
Degree(1/(t^513+1));
print "end";
// ordinary quotients over Q compute, with no fixed work cap
q := t^40/(t^20 + 1); print Degree(Numerator(q)), Degree(Denominator(q)), q*(t^20 + 1) eq t^40;
q := (t + 1)^50/(t - 1)^50; print Degree(Numerator(q)), Degree(Denominator(q)), q*(t - 1)^50 eq (t + 1)^50;
q := (t^120 - 1)/(t^60 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
q := (t^34 - 1)/(t^17 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
q := (t^400 - 1)/(t^200 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
// sets of quotients with denominator 1 and of the numbers and polynomials they equal; membership of what the field doesn't take; a sparse quotient over the integers printed; arithmetic with a polynomial of degree 300
P<x> := PolynomialRing(Rationals());
Z<y> := PolynomialRing(Integers());
F := FunctionField(Rationals());
#{(x+1)/(x+1), 1};
#{(x+1)/(P!1), x+1};
#{x+1, (x+1)/(P!1)};
"a" in F;
y in F;
1/2 in F;
q := 1/(y^2048+1); Degree(q); q;
a := x^40/(x^20+1);
Evaluate(a*x^300, 1);
Evaluate(a+x^300, 1), Evaluate(a-x^300, 1), Evaluate(a/x^300, 1);
b := y^40/(y^20+1);
Evaluate(b*y^300, 1);
// a constant quotient over Z in a set with the rational it equals; notin's error names notin
#{(Z!1)/(Z!2), 1/2};
#{1/2, (Z!1)/(Z!2)};
"a" notin F;
