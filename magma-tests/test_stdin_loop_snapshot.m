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
