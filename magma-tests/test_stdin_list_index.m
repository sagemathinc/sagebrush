// Index and Position in a list: it has no universe, each element is compared as by cmpeq
E := EllipticCurve([0,-1,1,0,0]); P := E![0,0]; Q := 2*P;
F := EllipticCurve([GF(7) | 1,3]); A := F![4,1]; B := F![4,6];
L := [* P, Q *]; Index(L, Q); Index(L, E!0); Position(L, P); Index(L, A);
L := [* A, B *]; Index(L, B); Index(L, F!0); Index(L, P);
L := [* 1, P, "a", A *]; Index(L, P); Index(L, A); Index(L, "a"); Index(L, 1); Index(L, Q); Index(L, E);
L := [* *]; Index(L, P);
L := [* 1, 2 *]; Index(L, P); Position(L, A);
L := [* P, Q *]; Index(L, 3); Index(L, 1/2); Index(L, [0,0]);
L := [* 1, 2/1, 2.0, "a", GF(5)!3, [1,2], {1}, <1,2>, true, Integers(), Integers(7)!3, [* 1 *] *];
Index(L, 1/1); Index(L, 2); Index(L, 2.5); Index(L, "b"); Index(L, 3); Index(L, GF(7)!3); Index(L, [1/1,2]); Index(L, [1]);
Index(L, {1}); Index(L, {2}); Index(L, <1,2>); Index(L, <1,3>); Index(L, true); Index(L, false);
Index(L, Integers()); Index(L, Rationals()); Index(L, Integers(7)!3); Index(L, [* 1 *]); Index(L, [* 2 *]);
Index([* GF(5)!3 *], 8); Index([* true *], 1); Index([* 1 *], true);
M := Matrix(2, 2, [1,2,3,4]); v := Vector([1,2]); L := [* M, v *]; Index(L, M); Index(L, v); Index(L, 1);
G := Sym(3); L := [* G, G!(1,2) *]; Index(L, G); Index(L, G!(1,2)); Index(L, 1);
R := recformat<a>; r := rec<R | a := 1>; L := [* r, R, 5 *]; Index(L, R); Index(L, 5); Index([* 1, 2 *], r);
