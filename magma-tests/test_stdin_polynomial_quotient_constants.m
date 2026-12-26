// A constant quotient is the number it equals, also inside tuples, sequences and sets (Codex on #25035)
P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {<q,0>,<1/2,1>};
#S;
<q,0> in S;
<1/2,1> in S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {<q>,<1/2>};
#S;
<q> in S;
<1/2> in S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {<1/2>,<q>};
#S;
<q> in S;
<1/2> in S;
Universe(S);

P<t> := PolynomialRing(Rationals());
q := (2*t)/(3*t);
S := {<q>,<2/3>};
#S;
<q> in S;
<2/3> in S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := [<q>,<1/2>];
<q> in S;
<1/2> in S;
Index(S,<1/2>);

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {q,1/2};
#S;
q in S;
1/2 in S;
{q} eq {1/2};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
<q> eq <1/2>;
<1/2> eq <q>;
<q> in {<1/2>};
<1/2> in {<q>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {[q],[1/2]};
#S;
[q] in S;
[1/2] in S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {@ <q>,<1/2> @};
#S;
<1/2> in S;
Position(S,<1/2>);

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {* <q>,<1/2> *};
#S;
Multiplicity(S,<1/2>);
Multiplicity(S,<q>);

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {<q,0>};
Include(~S,<1/2,0>);
#S;
Exclude(~S,<1/2,0>);
#S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
S := {<<q>>,<<1/2>>};
#S;
<<1/2>> in S;
<<q>> in S;

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
{<q>} join {<1/2>};
{<q>} meet {<1/2>};
{<q>} eq {<1/2>};
{<q>} subset {<1/2>};

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {<q>,<1>};
#S;
<q> in S;
<1> in S;

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {<1>,<q>};
#S;
<q> in S;
<1> in S;
<GF(5)!1> in S;
<6> in S;

G<g> := PolynomialRing(GF(5));
q := g/g;
[6..8] eq [6,7,8];
q in [6..8];
q in [6,7,8];
q in [1..3];
q in {6..8};
q in {1..3};
q in {6,7};

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {<q>,<GF(5)!1>};
#S;
<GF(5)!1> in S;
<q> in S;

G<g> := PolynomialRing(GF(5));
q := 2*g/g;
q in [2..3];
q in [7..8];
q in [7];
q in [2];
Index([7],q);
Index([6..8],q);

G<g> := PolynomialRing(GF(5));
GF(5)!1 in [6..8];
GF(5)!1 in [6,7,8];
GF(5)!1 in {<1>};
<GF(5)!1> in {<6>};
<GF(5)!1> in {<1>,<GF(5)!1>};

Z<z> := PolynomialRing(Integers());
q := z/z;
S := {<q>,<1>};
#S;
<q> in S;
<1> in S;
<1/1> in S;
<z/z,1/2> in {<1,1/2>};

Z<z> := PolynomialRing(Integers());
q := z/(2*z);
S := {<q>,<1/2>};
#S;
<q> in S;
<1/2> in S;

G<g> := PolynomialRing(GF(5));
q := g/g;
<GF(7)!1> in {<q>};
3;

G<g> := PolynomialRing(GF(5));
q := g/g;
<1/5> in {<q>};
3;

G<g> := PolynomialRing(GF(5));
q := g/g;
<1/6> in {<q>};
<1/2> in {<3*q>};
<1/2,1> in {<3*q,1>};
<1/2,6> in {<3*q,1>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<<6>,2> in {<<q>,2>};
<[6],2> in {<[q],2>};
<[1],2> in {<[q],2>};
[6] in {[q]};
[1..3] in {[q,2*q,3*q]};

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {<q,1>,<1,q>};
#S;
<1,1> in S;
<6,q> in S;
<q,6> in S;
S;

G<g> := PolynomialRing(GF(5));
q := g/g;
Index([<q>,<2>],<2>);
Index([<q>,<2>],<7>);
Position({@ <q>,<2> @},<7>);
Index([1,2],2*q);
Index([6,7],2*q);

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {* <q>,<1>,<6> *};
#S;
Multiplicity(S,<1>);
Multiplicity(S,<6>);
Multiplicity(S,<q>);

G<g> := PolynomialRing(GF(5));
q := g/g;
S := {<q>};
Include(~S,<6>);
#S;
Exclude(~S,<11>);
#S;
Include(~S, <GF(5)!2>);
#S;
Exclude(~S,<2>);
#S;

G<g> := PolynomialRing(GF(5));
q := g/g;
{<q>} eq {<1>};
{<q>} subset {<1>};
{<6>} subset {<q>};
{<q>} meet {<6>};
{<q>} diff {<6>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<6> eq <q>;
<q> eq <6>;
[6] eq [q];
{6} eq {q};
<6,2> ne <q,2>;

G<g> := PolynomialRing(GF(5));
q := g/g;
1 in {<q>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<1,2> in {<q>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<"a"> in {<q>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<true> in {<q>};

G<g> := PolynomialRing(GF(5));
q := g/g;
<q> in {<true>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
<P!(1/2)> in {<q>};
<P!(1/2)> in {<1/2>};
<1/2> in {<P!(1/2)>};
<q> in {<P!(1/2)>};
<t> in {<t/1>};
<t/1> in {<t>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
#{<P!(1/2)>,<q>,<1/2>};
#{<P!2>,<4*q>,<2>,<2/1>};
#{<t>,<t/1>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
Q<s> := PolynomialRing(Integers());
u := s/(2*s);
<u> in {<q>};
<q> in {<u>};
<u> in {<1/2>};
#{<u>,<1/2>};
<s/1> in {<t/1>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
[1/2] in {[q]};
[1,2] in {[2*q,4*q]};
[1..2] in {[2*q,4*q]};
{1/2} in {{q}};
{q} in {{1/2}};
<{1/2}> in {<{q}>};

P<t> := PolynomialRing(Rationals());
q := t/(2*t);
#{{q},{1/2}};
#{{* q *},{* 1/2 *}};
#{[1/2],[q]};

G<g> := PolynomialRing(GF(5));
q := g/g;
{6} in {{q}};
{q} in {{1}};
{1} in {{q}};
#{{q},{1}};
#{[q],[6]};
<{6}> in {<{q}>};
<{1}> in {<{q}>};

G<g> := PolynomialRing(GF(5));
q := g/g;
Index([1,2],1/g);
Index([6,7],2*q);
Index([0..4],3*q);
Index([1/2,1],q);

G<g> := PolynomialRing(GF(5));
q := g/g;
Index([q,2*q],7);
Index([2,1/2],q);

G<g> := PolynomialRing(GF(5));
q := g/g;
Position([1,2],2*q);
Index({@ 1,2 @},2*q);
Index([<1>],<q>);
Index([<6>],<q>);

G<g> := PolynomialRing(GF(5));
q := g/g;
Index([1..3],1/g);

// constants drawn at random (integers, fractions, elements of GF(p)), each written as a number, a constant polynomial
// and a quotient: one element, one place, in tuples, sequences and sets, in every order
seed := 20261226;
draw := procedure(~s, ~r, n) s := (1103515245*s + 12345) mod 2^31; r := (s div 2^8) mod n; end procedure;
ask := function(forms)
  bad := 0;
  for a in forms do
    for b in forms do
      x := a[1]; y := b[1];
      if #{x, y} ne 1 or x notin {y} or y notin {x} then bad +:= 1; end if;
      S := {<x>, <y>};
      if #S ne 1 or <x> notin S or <y> notin S then bad +:= 1; end if;
      S := {<x, 0>, <y, 1>};
      if #S ne 2 or <x, 0> notin S or <y, 1> notin S or <x, 1> notin S or <y, 0> notin S then bad +:= 1; end if;
      S := {@ <x, "a">, <y, "a"> @};
      if #S ne 1 or <x, "a"> notin S or <y, "a"> notin S then bad +:= 1; end if;
      S := {<<x>, 2>, <<y>, 2>};
      if #S ne 1 or <<x>, 2> notin S or <<y>, 2> notin S then bad +:= 1; end if;
      S := {[x], [y]};
      if #S ne 1 or [x] notin S or [y] notin S then bad +:= 1; end if;
      if <x> notin {<y>} or <y> notin {<x>} or <x> ne <y> then bad +:= 1; end if;
    end for;
  end for;
  return bad;
end function;
P<t> := PolynomialRing(Rationals());
Z<z> := PolynomialRing(Integers());
wrong := 0; n := 0; d := 0;
for i in [1..25] do
  draw(~seed, ~n, 41); draw(~seed, ~d, 9);
  c := (n - 20)/(d + 1);
  wrong +:= ask([* <c>, <P!c>, <(c*t)/t> *]);
  wrong +:= ask([* <n - 20>, <Z!(n - 20)>, <((n - 20)*z)/z>, <((n - 20)*(z + 1))/(z + 1)> *]);
end for;
wrong;
for p in [2, 3, 5, 101] do
  F := GF(p); G<g> := PolynomialRing(F);
  for i in [1..8] do
    draw(~seed, ~n, p);
    wrong +:= ask([* <F!n>, <(n*g)/g>, <(n*(g + 1))/(g + 1)> *]);
    q := (n*g)/g; k := n + p; S := {<q>, <n>, <k>}; T := {<k>, <q>};
    if #S ne 1 or #T ne 1 or <n> notin S or <k> notin S or <q> notin S or <F!n> notin T or <n> notin T then wrong +:= 1; end if;
    if <q> notin {<n>} or <n> notin {<q>} or q notin {n} or <q> in {<k>} or q in [k] then wrong +:= 1; end if;
  end for;
end for;
wrong;
