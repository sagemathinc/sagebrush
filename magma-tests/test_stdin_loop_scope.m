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
// a comprehension's variable named as a reference, which a witness inside it writes through another reference
procedure Pair(~i, ~j)
  ok := exists(i){i : i in [1..3] | exists(j){j : j in [1..3] | i+j eq 5}};
  print ok, i, j;
end procedure;
x := 0; y := 0; Pair(~x, ~y); x, y;
x := 0; Pair(~x, ~x); x;
procedure P(~i, ~j)
  ok := forall(j){i : i in [1..3] | forall(j){j : j in [1..3] | i+j le 5}};
  print ok, i, j;
end procedure;
x := 0; y := 0; P(~x, ~y); x, y;
x := 0; P(~x, ~x); x;
procedure P(~i, ~j)
  s := [<i, j> : i in [1..3] | exists(j){j : j in [4..6] | i+j eq 7}];
  print s, i, j;
  s := [i+k : k in [i..i+1], i in [1..3] | exists(j){j : j in [1..6] | i+j+k eq 9}];
  print s, i, j;
  s := [ (exists(j){j : j in [i..3] | i+j eq 4} select func<t | t+i>(j) else 0)
    + (assigned i select 1 else 0) : i in {1, 2} ];
  print s, i, j;
end procedure;
x := 10; y := 20; P(~x, ~y); x, y;
x := 10; P(~x, ~x); x;
procedure P(~i, ~j)
  s := [[i : i in [1..i]] : i in [2..3] | exists(j){i : t in [1]}];
end procedure;
x := 10; P(~x, ~x);
// a witness can't be the variable of a comprehension it is in, but for a set of a clause after it
s := [i : i in [1..2], j in [1..2] | exists(j){k : k in [5..6]}];
s := [exists(i){k : k in [1..2]} select i else 0 : i in [1..3]];
s := {i : i in [1..3] | exists{j : j in [1] | exists(i){k : k in [1..2]}}};
s := <1 : i in [1..(exists(i){k : k in [2..3]} select 2 else 0)]>;
s := [* 1 : i in [(exists(j){k : k in [2]} select 2 else 0)], j in [1] *];
s := rep{i : i in [1..3] | exists(i){k : k in [1..2]}};
ok := exists(i, j){<i, j> : i in [1], j in [1] | exists(j){k : k in [2]}};
procedure P(~i, ~j)
  s := [i : i in [1..3] | forall(i){k : k in [1..2]}];
end procedure;
s := [1 : i in [1..2], j in [1..(exists(i){k : k in [2..3]} select i else 0)]]; s, i;
s := [ i : i in [1..3] | func<x | exists(i){k : k in [1..2]} select i else 0>(1) eq 1 ]; s, i;
t := <exists(i){k : k in [2..3]}, [Integers() | i : i in [5..6]], i>; t;
// a witness that finds nothing unassigns the other reference too
procedure P(~a, ~b)
  ok := exists(a){t : t in [1] | false};
  print assigned a, assigned b;
end procedure;
x := 5; y := 6; P(~x, ~y); assigned x, y;
x := 5; P(~x, ~x);
procedure P(~a, ~b)
  ok := exists(a){t : t in [1] | false};
  print [assigned b : b in [1..2]], [assigned a : a in [1..2]], assigned b;
end procedure;
x := 5; P(~x, ~x);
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
