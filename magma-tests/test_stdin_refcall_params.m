// A procedure call with a reference argument passes every parameter, whatever its name: f, refs, args, kw (#6793)
procedure P(~y : f := 1) y := y + f; end procedure;
y := 1; P(~y : f := 10); y;
procedure Q(~y, z : refs := 2, args := 3, kw := 4) y := y + z + refs + args + kw; end procedure;
y := 1; Q(~y, 5 : refs := 20, args := 30); y;
y := 1; Q(~y, 5); y;
q := Q; y := 1; q(~y, 5 : kw := 40); y;
L := [1, 2]; Append(~L, 3); L;
// A parameter the program doesn't declare is refused before it starts,
// never bound to an argument or a captured name (review of #7438)
procedure P2(~n, f) n +:= f; end procedure;
n := 1; P2(~n : f := 10); print n;
f := 10; procedure R2(~n) n +:= f; end procedure;
n := 1; R2(~n : f := 2); print n;
n := 1; R2(~n : refs := 2); print n;
r2 := R2; n := 1; r2(~n : f := 2); print n;
function G2(x) return x + f; end function;
G2(1 : f := 2);
g2 := G2; g2(1 : f := 2);
function H2(x : q := 1) return x + q; end function;
H2(1 : f := 2);
h2 := H2; h2(1 : r := 2);
H2(1, 2 : q := 1);
print H2(2 : q := 7), h2(2 : q := 8);
procedure S2(~n, y : z := 2) n +:= y + z; end procedure;
n := 1; S2(~n, 1 : w := 3); print n;
n := 1; S2(~n : z := 3); print n;
n := 1; S2(~n, 1 : z := 3); print n;
fu := func< x : k := 1 | x + k >;
print fu(1 : k := 2);
fu(1 : z := 2);
