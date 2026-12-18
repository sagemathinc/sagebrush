// Calls through a variable (located at their "(") pass every parameter, whatever its name: line, col, f, pos, args, kw
function AddLine(n : line := 0) return n + line; end function;
g := AddLine;
print g(1 : line := 6);
procedure ShowCol(n : col := 0) print n + col; end procedure;
p := ShowCol;
p(1 : col := 8);
function H(n : f := 1, pos := 2, args := 3, kw := 4) return n + f + pos + args + kw; end function;
h := H; print h(1 : f := 10, pos := 20, args := 30, kw := 40);
h(1 : f := 10, pos := 20);
