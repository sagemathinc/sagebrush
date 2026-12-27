// several loops in one for, and what a loop's variable holds after it
for i in [1..3], j in [i+1..4] do <i, j>; end for;
for i in [1..2], j, k in {5, 6} do <i, j, k>; end for;
for i in [1..3], j in [1..3] do if j eq 2 then break; end if; <i, j>; end for;
for i in [1..3], j in [1..3] do if j eq 2 then continue i; end if; <i, j>; end for;
for i in [1..3], j in [1..3] do if i*j eq 4 then break i; end if; <i, j>; end for;
for i in [1..2], i in [3..4] do i; end for;
for x in GF(3), y in GF(3) do if x*y eq 2 then x, y; end if; end for;
f := function(S)
  for x in S, y in S do if x + y eq 5 then return <x, y>; end if; end for;
  return 0;
end function;
f([1..4]); f([1, 2]);
T := [3, 4]; for i in [1, 2], j in T do Append(~T, i); <i, j>; end for; T;
// x, y in S: S is evaluated again for each x
S := [1, 2]; for i, j in S do S := [7]; i, j; end for;
g := function(S) print "called"; return S; end function;
for i, j in g([1, 2]) do i, j; end for;
h := function(S) for i, j in S do S := [7]; print i, j; end for; return 0; end function;
h([1, 2]);
// the variable's old value comes back, after an error too
i := 9; for i in [1..2], j in [3..4] do ; end for; i;
for i in [1..2] do i/0; end for;
i;
for i := 1 to 2 do for i in [5, 6] do i/0; end for; end for;
i;
for m in [1..3] do error "stop"; end for;
m;
for i in [1..2], j in 5 do i; end for;
i;
for i in 5, j in [1..2] do i; end for;
