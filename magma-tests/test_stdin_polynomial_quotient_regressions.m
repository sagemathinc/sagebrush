// Expected values and errors from the Magma 2.18-5 review of PR #1846.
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
