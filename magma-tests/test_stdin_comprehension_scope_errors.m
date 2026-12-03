// A comprehension's set sees the loops after it, not its own variable, and an inner clause's variable from outside
[ <u, v> : u in [0..3], v in [0..u] | u + v lt 4 ];
#[ <u, v> : u in [0..3], v in [0..u] ];
[ <u, v> : u in [0..v], v in [0..3] ];
u := 10;
#[ <u, v> : u in [0..3], v in [0..u] ];
x := 3;
[ <x, y> : x in [0..x], y in [0..1] ];
[ <x, y> : y in [0..1], x in [0..x] ];
[ <y, z> : y in [0..1], z in [0..z] ];
[ <x, y> : x in [], y in [0..x] ];
[ <x, y> : y in [], x in [0..x] ];
[ w : w in [ w^2 : w in [1..3] ] ];
{ x : x in [1..x] };
exists{ t : t in [1..t] | t gt 1 };
// reads evaluated only when reached; a map rule's parameter, a nested comprehension's own variable, an undeclared name first, assigned, a colon in a string, a function's own comprehension
x := 3; [ x : x in (true select [1] else [x]) ];
x := 3; [ <x,y> : x in [0..x], y in [] ];
Z := Integers(); [ x : x in [ 3 @ map< Z -> Z | x :-> x > ] ];
x := 3; [ x : x in [unknown, x] ];
x := 3; [ x : x in (assigned x select [1] else [2]) ];
x := "a"; [ x : x in [x, ":"] ];
[ <p,q> : p in [1], q in [p, ":"] ];
function f() return [ x : x in [1..x] ]; end function; print assigned f;
x := 3; [ x : x in [ j : j in [1..x] ] ];
x := 3; [ x : x in [ x : x in [1..2] ] ];
// an undeclared name in a set that reads its own variable: said first; a clause's own variable that a later clause binds too; a nested comprehension's earlier clause variable that is the enclosing set's own
x := 3;
[ x : x in [x..unknown by #":"] ];
[ x : x in [1..x], x in [1..2] ];
[ x : x in [ <x,j> : x in [1], j in [1..x] ] ];
[ y : y in [ <x,j> : x in [1], j in [1..x] ] ];
// a quantifier's witness in the set is assigned there; a nested comprehension's read from outside it said first
x := 3; [ x : x in (exists(t){ j : j in [1] | true } select [t] else [x]) ];
x := 3; [ x : x in [ <j,k> : j in [1], k in [j, x, missing] ] ];
