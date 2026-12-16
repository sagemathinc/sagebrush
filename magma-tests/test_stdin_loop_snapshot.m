// A for loop runs over its sequence's value when the loop starts: a later
// change to a variable in it, or to the variable looped over, is not seen.
S := [1]; for x in [ S, S ] do print x[1]; S[1] := 9; end for; print S;
S := [1]; for x in [ S : j in [1..2] ] do print x[1]; S[1] := 9; end for; print S;
S := [1]; for x in [* S, S *] do print x[1]; S[1] := 9; end for; print S;
S := [1]; for x in [* S : j in [1..2] *] do print x[1]; S[1] := 9; end for; print S;
S := [1]; for x in < S, S > do print x[1]; S[1] := 9; end for; print S;
S := [1]; for x in { S } do print x[1]; S[1] := 9; end for; print S;
S := [1, 2]; for x in S do print x; S[2] := 9; end for; print S;
S := [1, 2]; for x in S do print x; Append(~S, 7); end for; print S;
T := [[1], [2]]; for x in T do print x[1]; T[2][1] := 9; end for; print T;
S := [1]; R := [S, S]; for x in R do print x[1]; R[2][1] := 9; end for; print R;
S := [1]; for x in [ [S], [S] ] do print x[1][1]; S[1] := 9; end for;
S := [1]; for i in [1..2] do X := [S]; print X[1][1]; S[1] := 9; end for;
S := [1]; T := [S, S]; S[1] := 9; print T;
// Nested loops: the inner loop's sequence is taken again on each pass.
S := [1, 2]; for i in [1..2] do for x in S do printf "%o ", x; end for; S[1] := 5; end for; print "";
// Elements of a set, an indexed set and a multiset are values too.
S := [1]; for x in { S } do S[1] := 9; print x[1]; end for;
S := [1]; for x in {@ S @} do S[1] := 9; print x[1]; end for;
S := [1]; for x in {* S, S *} do S[1] := 9; print x[1]; end for;
// A change made before the loop reaches an element is not seen.
S := [1]; T := [S, S]; for x in T do S[1] := 9; T[2][1] := 7; print x[1]; end for; print S, T;
// Records.
R := rec< recformat< a, b > | a := [1], b := 2 >; for x in [R, R] do R`a[1] := 5; print x`a[1]; end for; print R`a;
// Writing into the loop's own variable's container in place, then reading it after the loop.
S := [[1], [2]]; for x in S do S[2][1] := 9; end for; print S;
// Nested loops over the same sequence.
S := [1, 2]; for x in S do for y in S do S[2] := 5; printf "%o%o ", x, y; end for; end for; print S;
// A loop entered again after its collection changed sees the new value, and still keeps it.
M := [[1], [2]]; c := [0]; for k in [1..2] do for y in M do c[1] +:= y[1]; end for; end for; print c;
M[1] := [5]; for y in M do M[1][1] := 9; print y[1]; end for; print M;
