// for x, y in S: which names S sees when it is evaluated for x, and for y
r := rec< recformat< x > | x := [1, 2] >;
for x, y in r`x do x, y; end for;
for i, j in [i : i in [1, 2]] do i, j; end for;
for i, j in [k + i where i is 1 : k in [1, 2]] do i, j; end for;
for i, j in (func<i | [i..i+1]>)(3) do i, j; end for;
for i, j in {@ i*j : i in [1..2], j in [1..2] @} do i, j; end for;
for x, y in [func<x | x^2>(3), func<z | z + 1>(3)] do x, y; end for;
// its own variable and the later ones have no value yet
x := [1, 2]; y := 7;
for x, y in x do x, y; end for;
for x, y in [y, 1] do x, y; end for;
x; y;
for x, y in [z*x : z in [1, 2]] do x, y; end for;
for t, b in [1, 2, t] do t; end for;
for t, b in {@ 1, b @} do t; end for;
// an earlier one has
n := 0;
for x, y in n eq 0 select [1, 2] else [x, 9] do x, y; n +:= 1; end for;
for x, y in assigned x select [5, 6] else [1, 2] do x, y; end for;
for x, y in assigned y select [5, 6] else [1, 2] do x, y; end for;
delete y;
for x, y in assigned y select [5, 6] else [1, 2] do x, y; end for;
f := function()
  n := 0;
  for x, y in n eq 0 select [1, 2] else [x, 9] do
    print x, y; n +:= 1;
  end for;
  return n;
end function;
f();
f := function(y)
  for x, y in assigned y select [5, 6] else [1, 2] do print x, y; end for;
  for x, y in [y, 3] do print x, y; end for;
  return y;
end function;
f(11);
f := function()
  for x, y, z in assigned y select [3] else [1, 2] do print x, y, z; end for;
  return 0;
end function;
f();
procedure P(~s, S)
  for u, v in S do s +:= u*v; end for;
end procedure;
s := 0; P(~s, [1, 2, 3]); s;
