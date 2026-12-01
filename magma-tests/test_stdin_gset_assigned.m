// An orbit keeps its type (GSet) when assigned, copied into a sequence or passed on, as Magma prints it
G := PermutationGroup< 6 | (1,2,3), (4,5) >;
O := Orbits(G);
O;
print O;
P := O;
P[2];
o := Orbit(G, 4);
o;
print Type(o), Type(O[1]);
S := [ o, Orbit(G, 1) ];
S;
H := Sym(4);
Q := Orbits(H);
Q;
f := func< x | x >;
f(o);
