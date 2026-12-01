// Degree of a permutation: the number of points it moves (Degree of the group: the points it acts on)
G := Sym(9); y := G ! (4,5,6)(7,9,8);
Degree(y);
Degree(G);
print Degree(G!1), Degree(G!(1,2)), Degree(Id(G));
D := DihedralGroup(5); print Degree(D.1);
print "END";
