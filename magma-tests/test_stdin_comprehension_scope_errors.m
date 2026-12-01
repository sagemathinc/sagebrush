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
