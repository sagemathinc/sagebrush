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
// (arguments no signature takes: Magma's "Bad argument types", at the call)
print Evaluate(1, 1);
print Evaluate();
x := Evaluate(1, 1);
Evaluate(2);
Evaluate(1/2, 3);
// (24 calls nested: a plain call's depth, no more)
Pg<z> := PolynomialRing(Integers()); g := z + 1;
a := Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, Evaluate(g, 0))))))))))))))))))))))));
print a;
