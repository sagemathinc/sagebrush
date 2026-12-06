// cat binds tighter than * / div mod meet and + - join, and looser than ^ and the unary operators, as Magma 2.18-5
// reads it: the argument types in each error show which operation ran first.
2/1 cat [1];
x := 4; x/2 cat [1];
(1/2)*2 cat [1];
(1/2) + 2 cat [1];
(1/2) - 2 cat [1];
(3/2) div 1 cat [1];
x mod 2 cat [1];
{1} meet {2} cat [1];
2 cat [1] * (1/2);
(1/2) cat [1] + 2;
// a literal zero followed by cat is not a zero denominator: the denominator is 0 cat [1]
1/0 cat [1];
1/0 cat "a";
"a" cat 1/0;
1/(0) cat [1];
// tighter than cat: ^, unary minus, #
"x" cat "y" ^ 2;
-[1] cat [2];
#[1] cat [2];
2^[1] cat [2];
// and as before
[1] cat [2] cat [3];
[1] cat [2] eq [1, 2];
"a" cat "b" cat "c";
S := [1]; S cat:= [2] cat [3]; S;
&cat [[1], [2]];
[1..2] cat [3];
print "end";
// the set operators bind looser than + and -, from the loosest: join, diff, sdiff, meet
1 + {2} meet {2} cat [1];
{2} meet {2} cat [1];
[1] cat [2] meet {3};
1 + [1] cat [2];
{1} join {2} cat [3];
2 * {2} meet {3};
{1,2} meet {2} join {3};
[1] cat {2} + 1;
[1] cat {2} * 2;
{1} meet [2] + 1;
{1} meet [2] * 2;
1 + {2} cat [1];
2 * {2} cat [1];
1 + [2] meet {1};
2 * [2] meet {1};
[1] cat {2} - 1;
{1} join [2] * 2;
{1} diff [2] + 1;
{3} join {1,2} meet {2};
{1,2,3} diff {1} meet {1,2};
{1,2,3} diff {2} join {2};
{1,2} sdiff {2,3} meet {2};
{1,2} sdiff {2} join {2};
{1,2,3} diff {1,2} sdiff {2,3};
{1,2} meet {2} diff {2};
{1} join {2} diff {2};
{1} join {2} sdiff {2};
1 in {1} join {2};
{1} sdiff {1} diff {1};
{1} diff {1} sdiff {1};
{1,2} diff {2} sdiff {2,3};
// long chains of two set operators together: one flat chain of calls
S := {1}; E := {1} diff {1};
S diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E;
S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S meet S sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E sdiff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E;
// a parenthesized chain as an operand counts in its depth
S := {1}; E := S diff S;
S diff (E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E) diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E diff E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E join E;
// one set operator after a deeply parenthesized operand stays a nested call: a recursive function keeps its depth
function F(n)
  S := {1};
  if n eq 0 then return S; end if;
  return ((((((((((((((((((((((((((((((((S)))))))))))))))))))))))))))))))) join $$(n-1);
end function;
F(450);
