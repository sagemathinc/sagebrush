// a parameter's name given twice (positional, a func< >'s, a named parameter's, a reference's): Magma's error at the second, and the session goes on
function F(x,x) return 1; end function;
print assigned F;
G := func< a, b, a | a >;
print assigned G;
function H(y : y := 2) return y; end function;
print assigned H;
procedure P(~z, z) z := 1; end procedure;
print assigned P;
print 7;
