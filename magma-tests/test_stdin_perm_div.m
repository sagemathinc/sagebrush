// x / y for permutations is x * y^-1; with a number, Bad argument types
G := Sym(4); x := G!(1,2,3); y := G!(2,3,4);
x / y;
y / x;
x / x;
x / 2;
2 / x;
H := Sym(5); z := H!(1,5);
x / z;
x /:= y; x;
print "END";
