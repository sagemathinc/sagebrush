// a collection with a permutation group as its universe makes the cycles written in it, as G!(1, 2) does
S8 := Sym(8);
gens := { S8 | (1,2,3,4,5,6,7), (2,4,3,7,5,6), (1,8)(2,7)(3,4)(5,6) };
#gens;
s := [ S8 | (1,2), (3,4,5) ]; s;
t := { S8 | }; t;
print [ Order(g) : g in { S8 | (1,2), (1,2,3) } ];
L := [ S8 | exists(w){ k : k in [5,6] | k gt 5 } select (1,2) else (1,3) ]; L; print w;
x := (1,2);
print "END";
