// (x, y) of permutations is the commutator x^-1 y^-1 x y; (x, y, z) is ((x, y), z)
G := Sym(9);
x := G ! (1,2,4)(5,6,8)(3,9,7);
y := G ! (4,5,6)(7,9,8);
(x, y);
x^-1*y^-1*x*y;
(x, y, x);
((x, y), x);
(x, x);
c := (y, x); c;
(x, 2);
H := Sym(4); z := H!(1,2);
(x, z);
(z, x);
print "END";
