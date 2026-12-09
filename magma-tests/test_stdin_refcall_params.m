// A procedure call with a reference argument passes every parameter, whatever its name: f, refs, args, kw (#6793)
procedure P(~y : f := 1) y := y + f; end procedure;
y := 1; P(~y : f := 10); y;
procedure Q(~y, z : refs := 2, args := 3, kw := 4) y := y + z + refs + args + kw; end procedure;
y := 1; Q(~y, 5 : refs := 20, args := 30); y;
y := 1; Q(~y, 5); y;
q := Q; y := 1; q(~y, 5 : kw := 40); y;
L := [1, 2]; Append(~L, 3); L;
