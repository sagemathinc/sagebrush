// A perfect group with a normal subgroup of order 8, simple primitive groups of prime power degree
G := sub<Sym(8) | (1,2)(3,4)(5,6)(7,8), (2,3,5)(4,7,6), (2,4)(6,8)>;
N := NormalClosure(G, sub<G | G.1>); #G, #N, IsNormal(G,N), IsSimple(G);
IsSimple(Alt(9));
G := sub<Sym(9) | (3,5,6,7,9,8,4),
  (1,3,2)(4,7,8)(5,6,9)>;
#G, IsSimple(G);
G := sub<Sym(8) | (3,6,7)(4,5,8),
  (1,8,2)(4,5,6)>;
#G, IsSimple(G);
G := sub<Sym(13) | (1,10,4)(6,9,7)(8,12,13),
  (1,3,2)(4,9,5)(7,8,12)(10,13,11)>;
#G, IsSimple(G);
G := sub<Sym(17) | (3,9,11,17,4,14,8,15,13,10,7,5,12,6,16),
  (1,9,2)(3,14,6)(4,12,11)(7,16,10)(13,17,15)>;
#G, IsSimple(G);
G := sub<Sym(7) | (1,4)(6,7),
  (1,3,2)(4,7,5)>;
#G, IsSimple(G);
IsSimple(sub<Sym(9) | (1,2,3,4,5,6,7), (2,3)(4,7)(1,8), (1,9)(2,3)(4,5)(6,7)>);
IsSimple(sub<Sym(16) | (1,2)(3,4)(5,6)(7,8)(9,10)(11,12)(13,14)(15,16), (1,3)(2,4)(5,7)(6,8)(9,11)(10,12)(13,15)(14,16)>);
// the images of a collection of elements of a subgroup
G := Sym(3); H := sub<G | (1,2)>;
S := Generators(H)^G.1; Universe(S) eq G; S;
T := S join S; [<x in H, x in Set(H)> : x in T];
Q := [H.1]^G.1; Universe(Q) eq G; Q; Append(~Q, G.1); Q;
R := [H|H.1]^G.1; Universe(R) eq G;
R := {@H.1@}^G.1; Universe(R) eq G;
R := {*H.1*}^G.1; Universe(R) eq G;
R := {H|}^G.1; Universe(R) eq H;
R := [{1,2}|1]^G.1; R; Universe(R);
R := {{1,2}|1}^G.1; R; Universe(R); Include(~R, 5); R;
x := <H.1,1>^G.1; x;
R := [{H.1}]^G.1; R; Universe(R[1]) eq G;
O := Orbit(G, {H.1}); [Universe(x) eq G : x in O]; O;
// indexed sets are equal in any order
U := {@1,2,3@}; Orbit(G,U); U^G.1; U^G.1 in Orbit(G,U);
G9 := Sym(9); U := {@ i : i in [1..9] @}; #Orbit(G9,U);
Orbit(G,{@1,2@}); Orbit(G,{@{1,2},{3}@}); Orbit(G,[{@1,2@}]); #Orbit(G9,{@1,2,3@}), #Orbit(G9,[1,2,3]);
// the elements of larger groups
#Set(Sym(9)), #Set(Alt(9));
// groups of many points
#Set(CyclicGroup(1001)), #Set(DihedralGroup(1000)), #{Order(g) : g in CyclicGroup(1200)};
