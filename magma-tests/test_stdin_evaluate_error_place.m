// Evaluate's errors are said at the "(" of its call, as other located intrinsics': finite-field incompatible rings,
// a rational, a rational function's denominator, bad argument types, a nested call (#1681)
F<a> := GF(4); K<b> := GF(9);
P<x> := PolynomialRing(F);
print Evaluate(x + a, b);
print "after1";
print Evaluate(x + a, 1/2);
print "after2";
R<s> := FunctionField(Rationals());
print Evaluate(1/s, 0);
print "after3";
print Evaluate(x + a, "abc");
print "after4";
print   Evaluate(x^2+1,   Evaluate(x + a, b));
print "after5";
