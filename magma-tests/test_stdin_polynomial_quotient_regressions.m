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
// ordinary quotients over Q compute, with no fixed work cap (ENGINE on #1846)
q := t^40/(t^20 + 1); print Degree(Numerator(q)), Degree(Denominator(q)), q*(t^20 + 1) eq t^40;
q := (t + 1)^50/(t - 1)^50; print Degree(Numerator(q)), Degree(Denominator(q)), q*(t - 1)^50 eq (t + 1)^50;
q := (t^120 - 1)/(t^60 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
q := (t^34 - 1)/(t^17 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
q := (t^400 - 1)/(t^200 + 3); print Degree(Numerator(q)), Degree(Denominator(q));
