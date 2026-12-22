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
// func< > with defaults keeps all of its body's values; many defaults
function Pair(x) return x, x + 1; end function;
fp := func<x : q := 0 | Pair(x + q)>; print fp(4);
a1, b1 := fp(4 : q := 3); print a1, b1;
f6 := func<x : q0:=0, q1:=1, q2:=2, q3:=3, q4:=4, q5:=5, q6:=6, q7:=7,
  q8:=8, q9:=9, q10:=10, q11:=11, q12:=12, q13:=13, q14:=14, q15:=15,
  q16:=16, q17:=17, q18:=18, q19:=19, q20:=20, q21:=21, q22:=22,
  q23:=23, q24:=24, q25:=25, q26:=26, q27:=27, q28:=28, q29:=29,
  q30:=30, q31:=31, q32:=32, q33:=33, q34:=34, q35:=35, q36:=36,
  q37:=37, q38:=38, q39:=39, q40:=40, q41:=41, q42:=42, q43:=43,
  q44:=44, q45:=45 | x + q0 + q45>; print f6(1), f6(1 : q45 := 0);
f7 := func<x : q := x, r := q + 1 | [x, q, r]>; print f7(1), f7(1 : q := 5);
// A function as a default
function g2(x : q := function(y) return y, y + 1; end function)
  return q(x); end function; print g2(4);
C := 3; function g3(x : q := (function(y) return C + y; end function))
  return q(x); end function; C := 9; print g3(4);
// Only the declared parameters are parameters
vv := 5; procedure P4(~r : q := vv) r := q; end procedure;
r := 0; P4(~r : vv := 9); print r;
function g9(x : y_ := 0) return x + y_; end function;
print g9(1 : z_ := 7);
g10 := func<x : y := 0 | x + y>; print g10(1 : z := 7);
// A default reads only the parameters before it
function F5(x : a := bb, bb := 4) return a, bb; end function;
function F6(x : a := b, b := 4) return a, b; end function;
// assigned and the library's names
print assigned Sqrt; Sqrt := Sqrt; print assigned Sqrt;
// References: through a forward, a generator, a missing value
forward P10; procedure Q10(~z) P10(~z, ~z); end procedure;
procedure P10(~a, ~b) a := 1; b +:= 1; end procedure;
x := 0; Q10(~x); print x;
procedure Q11(~a, ~b) R<a> := PolynomialRing(Rationals()); print b; end procedure;
x := 0; Q11(~x, ~x); print x;
function F12() return 2, _; end function;
procedure P12(~a, ~b) z, a := F12(); b := 7; end procedure;
x := 0; P12(~x, ~x); print x;
// A function in a func< >'s default or body; a later default's function
C := 3; fa := func<x : q := (function(y) return C + y; end function) | q(x)>;
C := 9; print fa(4);
C := 3; fb := func<x | (function(y) return C + x + y; end function)(x)>;
C := 9; print fb(4);
function fc(x : a := 2, g := function(y) return a; end function)
  return g(x); end function; print fc(0); print fc(0 : a := 5);
fd := func<x : a := 2, g := func<y | a> | g(x)>; print fd(0), fd(0 : a := 5);
// The library's name again once the session's is gone
Sqrt := 9; delete Sqrt; print assigned Sqrt; print Sqrt(16);
function F13() return 2, _; end function;
Sqrt := 9; a, Sqrt := F13(); print assigned Sqrt; print Sqrt(16);
for GrpPerm in [1, 2] do x := GrpPerm; end for; print assigned GrpPerm, x;
function o1(k) h := func<x | (function(y) return k + y; end function)(x)>;
  return h(1); end function; print o1(5);
fe := func<x : q := func<y | (function(w) return w + x; end function)(y)>
  | q(10)>; print fe(1);
// A loop's variable is the loop's: the name as before it, run or not
Sqrt := 9; for Sqrt := 2 to 1 do x := 1; end for; print assigned Sqrt, Sqrt;
Sqrt := 9; for Sqrt in [] do x := 1; end for; print assigned Sqrt, Sqrt;
Sqrt := 9; for Sqrt := 1 to 2 do x := 1; end for; print Sqrt;
Sqrt := 9; for Sqrt in [1, 2] do x := Sqrt; end for; print Sqrt, x;
i := 5; for i in [1, 2] do x := i; end for; print i;
for GrpPC := 1 to 2 do x := 1; end for; print assigned GrpPC;
for GrpPC in [] do x := 1; end for; print assigned GrpPC;
// A witness found is assigned, one not found leaves its name unassigned
Sqrt := 9; print exists(Sqrt){v : v in [17]}; print Sqrt;
Sqrt := 9; print exists(Sqrt){v : v in [17] | v gt 20}; print assigned Sqrt;
print Sqrt(16);
