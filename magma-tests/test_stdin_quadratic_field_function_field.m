// QuadraticField(d) after a function field over the integers: its defining polynomial in that field's named ring, and a function field made after it keeps that ring's names
F<u> := FunctionField(Integers());
P<t> := IntegerRing(F);
print Numerator(u);
K := QuadraticField(5);
print K;
G := FunctionField(Integers());
print Numerator(u);
print "end";
