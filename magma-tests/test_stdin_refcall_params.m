// A procedure call with a reference argument passes every parameter, whatever its name: f, refs, args, kw (#6793)
procedure P(~y : f := 1) y := y + f; end procedure;
y := 1; P(~y : f := 10); y;
procedure Q(~y, z : refs := 2, args := 3, kw := 4) y := y + z + refs + args + kw; end procedure;
y := 1; Q(~y, 5 : refs := 20, args := 30); y;
y := 1; Q(~y, 5); y;
q := Q; y := 1; q(~y, 5 : kw := 40); y;
L := [1, 2]; Append(~L, 3); L;
// Declared parameters still bind, directly and through a variable (review of #7438)
function H2(x : q := 1) return x + q; end function;
h2 := H2;
print H2(2 : q := 7), h2(2 : q := 8);
procedure S2(~n, y : z := 2) n +:= y + z; end procedure;
n := 1; S2(~n, 1 : z := 3); print n;
s2 := S2; n := 1; s2(~n, 1 : z := 4); print n;
fu := func< x : k := 1 | x + k >;
print fu(1 : k := 2);
function Depth(n : k := 1)
    if n eq 0 then return k; end if;
    return Depth(n - 1 : k := 1);
end function;
print Depth(900);
