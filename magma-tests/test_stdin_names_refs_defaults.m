// Distinct names stay distinct: a name ending in _ is never another's Python spelling
list := 1; list_ := 2; list__ := 3; print list, list_, list__;
int := 5; int_ := 6; print int, int_;
f := function() return list + list_; end function; print f();
g := function(list_, list) return list_ - list; end function; print g(10, 3);
_mx := 1; _mx_ := 2; print _mx, _mx_;
abs_ := 4; abs := 3; print abs, abs_;
print assigned list_, assigned zz_;
h := function(a_) b_ := a_ + 1; return b_; end function; print h(1);
print y_;
// A built-in name is not assigned until the session assigns it
print assigned GrpPC, assigned GrpPerm, assigned Sqrt, assigned Integers, assigned RngIntElt, assigned FldRat;
GrpPC := 9; print assigned GrpPC;
k := function() return assigned GrpPerm; end function; print k();
// One variable passed at two references is one variable in the procedure
procedure P(~a,~b) a:=1; b+:=1; end procedure; x:=0; P(~x,~x); print x;
y:=0; z:=0; P(~y,~z); print y, z;
procedure Q(~a,~b,~c) a := [5]; c := c cat b; Append(~b, 1); end procedure;
u := [0]; v := [7]; Q(~u, ~v, ~u); print u, v;
procedure R(~a, ~b) a := [1]; b[1] := 2; a cat:= [3]; end procedure; s := []; R(~s, ~s); print s;
procedure T(~a, b, ~c) a +:= b; c *:= 2; end procedure; w := 3; T(~w, 4, ~w); print w;
procedure V(~a, ~b) a := 10; end procedure;
procedure U(~a, ~b) V(~a, ~b); b +:= 1; end procedure;
q := 0; U(~q, ~q); print q;
q1 := 0; q2 := 0; U(~q1, ~q2); print q1, q2;
// An optional parameter's default is read at the call, its parameters bound
b := 9; procedure D(~a, b : q := b) a := q; end procedure; X := 0; D(~X, 2); print X;
b := 9; d1 := function(b : q := b) return q; end function; print d1(3), d1(3 : q := 4);
c := 1; d2 := function(x : q := c) return q; end function; c := 5; print d2(0);
d3 := function(x : q := x + 1, r := q * 10) return q, r; end function; print d3(4);
d4 := function(x : q := x + 1) x := 100; return q; end function; print d4(4);
d5 := function(x : q := [x, c]) return q; end function; print d5(7);
d6 := func<x : q := x + 1 | x * q>; print d6(3), d6(3 : q := 2);
d7 := function(x : q := <x, 1>, z := 0) return q, z; end function; print d7(2);
p := procedure(~s : t := #s) s := t; end procedure; S := [1, 2, 3]; p(~S); print S;
d8 := function(x : q := yy) return q; end function;
fib := function(n : acc := [n]) if n le 1 then return acc; end if; return $$(n - 1 : acc := acc cat [n - 1]); end function; print fib(4);
WIDTH := 80; print assigned WIDTH;
_NEST_MAX := 100; print assigned _NEST_MAX;
TRUE_ := true; print assigned TRUE_;
print assigned Sqrt, assigned RngIntElt, assigned GrpPC;
