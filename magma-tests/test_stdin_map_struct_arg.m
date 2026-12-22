// a map applied to a structure that isn't an element of its domain: Magma's error
Z := Integers(); Q := Rationals(); q := hom< Z -> Z | x :-> x >;
q(Q);
P<s> := PolynomialRing(Rationals()); p := hom< P -> P | x :-> x >;
p(P);
C15 := CyclicGroup(15);
h := hom< C15 -> C15 | g :-> g^3 >;
im := h(Sym(15));
v := Q @ q;
w := [ Q @ q ];
print "END";
