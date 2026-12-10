// # of a map is Magma's coset-table error, whatever the map (#3491)
F := map<Integers() -> {[1], [1,2,3]} | n :-> [1,2,3]>; #F;
f := map<{1,2} -> {1,2} | [<1,2>,<2,1>]>; #f;
f := pmap<{1,2} -> {1,2} | [<1,2>]>; #f;
f := map<Integers() -> Integers() | x :-> x, y :-> y>;
#(f*f);
#Inverse(f);
#Coercion(Integers(), Rationals());
#f; "continued";
#[f];
print 1 + #f;
print 1 +
#f;
"done";
