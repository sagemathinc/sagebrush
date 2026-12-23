// A for loop's variable is the loop's own, in a function as at the top level:
// a parameter or a local of its name keeps its value through the loop.
procedure P(~a) for a in [1, 2] do z := a; end for; print a; end procedure;
x := 0; P(~x); x;
// one variable at two references
procedure P(~a, ~b) for a in [1, 2] do z := a; end for; print a, b; end procedure;
x := 0; P(~x, ~x); x;
procedure P(~a, ~b) for a in [1, 2] do b := b + a; end for; end procedure;
x := 0; P(~x, ~x); x;
// leaving by return, by a break of an outer loop, and by an error
procedure P(~a) for a in [1, 2] do if a eq 1 then return; end if; end for; end procedure;
x := 0; P(~x); x;
procedure P(~a)
  for a in [1, 2] do for b in [1] do break a; end for; end for; print a; a := 9;
end procedure;
x := 0; P(~x); x;
procedure P(~a)
  for u in [1, 2] do for a in [5, 6] do continue u; end for; end for; print a;
end procedure;
x := 0; P(~x); x;
procedure P(~a)
  for a in [1, 2] do
    z := 1 div (a - 1);
  end for;
end procedure;
x := 0; P(~x);
x;
// written between two runs of the loop
procedure P(~a)
  for i in [1, 2] do for a in [3] do z := a; end for; a := a + 1; end for;
end procedure;
x := 0; P(~x); x;
// functions
f := function(x, y)
  for x in [1, 2] do for y in [1, 2] do z := x + y; end for; end for; return x, y;
end function;
f(7, 8);
f := function(a) for a := 1 to 3 do z := a; end for; return a, z; end function;
f(8);
f := function(a, b) for a, b in [1, 2] do z := <a, b>; end for; return a, b, z; end function;
f(8, 9);
f := function(a) for a in [1 .. 3] do if a eq 2 then return a; end if; end for; return a; end function;
f(8);
f := function(a) for a in [] do z := a; end for; return a; end function;
f(8);
f := function(: a := 3) for a in [1, 2] do z := a; end for; return a; end function;
f(); f(: a := 6);
f := function() a := 4; for a in [1, 2] do z := a; end for; return a; end function;
f();
f := function() for a in [1, 2] do z := a; end for; a := 4; return a; end function;
f();
// a loop inside a loop of the same name
f := function(a)
  for a in [1, 2] do for a in [7] do z := a; end for; print a; end for; return a;
end function;
f(3);
// after the loop the name is the one outside the function
i := 5;
f := function() for i in [1, 2] do z := i; end for; return i; end function;
f();
f := function(a) for i in [1 .. 2] do z := a; for a in [5] do z +:= a; end for; end for; return z, a; end function;
f(2);
// what a function, a map or a clause made in the loop takes
f := function(a) for a in [1, 2] do g := func< | a >; end for; return g(), a; end function;
f(8);
f := function() for a in [1] do z := function(t) return t + a; end function; end for; return z(3); end function;
f();
f := function() for a in [1] do g := function(a) return a; end function; z := g(9) + a; end for; return z; end function;
f();
f := function() for a in [1] do g := function() a := 3; return a; end function; z := g() + a; end for; return z; end function;
f();
f := function() for a in [1] do z := hom< Integers() -> Integers() | x :-> x + a >; end for; return z(3); end function;
f();
f := function(a) for a in [1, 2] do z := [a^2 : a in [5]]; end for; return a, z; end function;
f(8);
f := function() for a in [1] do z := assigned a; end for; return z; end function;
f();
f := function(a) for a in [1, 2] do delete a; z := assigned a; end for; return z, a; end function;
f(7);
// at the top level, left by a break of the loop around it
for y in [3] do for u in [1, 2] do break y; end for; end for; assigned u;
// the variable isn't written inside its loop
for a in [1, 2] do a := 5; end for;
for a in [1, 2] do a +:= 5; end for;
for a in [[1]] do a[1] := 5; end for;
for a in [1] do for i in [1] do a := 2; end for; end for;
for a in [1] do P<a> := PolynomialRing(Integers()); end for;
for a in [1] do forward a; end for;
procedure Q(~u) u := u + 10; end procedure;
for a in [1, 2] do Q(~a); end for;
for a in [[1]] do Q(~a[1]); end for;
f := function()
  for a in [1, 2] do
    a := 5;
  end for;
  return 1;
end function;
f := function()
  for a in [1] do
    b, a := Explode([1, 2]);
  end for;
  return 1;
end function;
f := function()
  for a in [1] do
    Q(~a);
  end for;
  return 1;
end function;
f := function()
  for qq in [1, 2] do z := qq; end for;
  return qq;
end function;
"end";
