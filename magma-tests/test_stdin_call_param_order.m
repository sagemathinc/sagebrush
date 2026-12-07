// a call's parameters (: P := v) are evaluated before its arguments, as Magma does: in a print, a procedure call with a reference, a multiple assignment, a sequence's comprehension and a function's body
function M(x) print x; return x; end function;
function F(x : P:=0) return x+P; end function;
print F(M(1) : P:=M(2));
print F(M(1) : P:=5), F(4 : P:=M(6));
function G(x, y : P:=0, Q:=0) return x+y+P+Q; end function;
print G(M(1), M(2) : P:=M(3), Q:=M(4));
procedure R(~a, b : P:=0) a := a + b + P; end procedure;
z := 10; R(~z, M(1) : P:=M(2)); print z;
function H(x : P:=0) return x, P; end function;
u, v := H(M(7) : P:=M(8)); print u, v;
print [F(M(i) : P:=M(10*i)) : i in [1..2]];
function W(n) return F(M(n) : P:=M(n+1)); end function; print W(3);
