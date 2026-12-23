// A witness exists(a){ } or forall(a){ } binds: the references passed the same
// variable see it, and a function made in a loop has its own names.
procedure P(~a, ~b)
  for b in [5] do ok := exists(a){t : t in [b]}; end for;
  print a, b;
end procedure;
x := 0; P(~x, ~x); x;
y := 1; P(~x, ~y); x, y;
procedure P(~a, ~b)
  ok := forall(a){t : t in [7] | false};
  print a, b;
end procedure;
x := 0; P(~x, ~x); x;
procedure P(~a, ~b)
  ok := exists(a){t : t in [1] | false};
  print assigned a, assigned b;
end procedure;
x := 0; P(~x, ~x); assigned x;
x := 0; y := 1; P(~x, ~y); assigned x, y;
procedure P(~a, ~b, ~c)
  ok := exists(a, c){<t, t + 1> : t in [7]};
  print a, b, c;
end procedure;
x := 3; y := 4; P(~x, ~x, ~y); x, y;
P(~x, ~y, ~x); x, y;
P(~y, ~x, ~x); x, y;
procedure P(~a, ~b)
  if exists(a){t : t in [7]} and b eq 7 then print "seen"; end if;
end procedure;
x := 3; P(~x, ~x);
procedure P(~a, ~b)
  g := func<u | exists(a){t : t in [7]} select a else 0>;
  h := func<u | exists(a){t : t in [7]} select b else 0>;
  print g(1), h(1), a, b;
end procedure;
x := 3; P(~x, ~x); x;
for a in [1] do
  g := func<a | exists(a){j : j in [3]} select a else 0>; print g(2), a;
  h := func<x | exists(a){j : j in [3]} select a else 0>; print h(2), a;
  m := map<Integers() -> Integers() | x :-> exists(a){j : j in [3]} select a else 0>;
  print m(2), a;
end for;
function F()
  for a in [1] do
    g := func<x | exists(a){j : j in [3]} select a else 0>; print g(2), a;
  end for;
  return 0;
end function;
F();
for a in [1] do
  s := [1 : z in [1] | exists(a){j : j in [3]}];
end for;
function F()
  for i in [1] do
    delete i;
    print assigned i;
    i;
  end for;
  return 0;
end function;
F();
procedure Q(~x) print x; end procedure;
function F(a)
  for a in [[1]] do
    z := Q(~a[1]);
  end for;
  return 0;
end function;
for a in [[1]] do
  z := [Q(~a[1])];
end for;
for a in [1] do
  z := Q(~a);
end for;
y := [9]; z := Q(~y);
y := [9]; u, v := Q(~y);
y;
// a statement refused inside a loop leaves no loop behind
for a in [1] do
  a := 2; for b in [1] do b := 3; end for;
end for;
a := 4; b := 5; a, b;
function F() for a in [1] do a := 2; end for; return 0; end function;
a := 6; ok := exists(b){t : t in [7]}; a, b;
for a in [1] do
  x := ;
a := 8; a;
