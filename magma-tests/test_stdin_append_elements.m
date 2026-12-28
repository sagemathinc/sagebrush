// What is kept of an element of a sequence or list stays as it is when the sequence grows and is written into.
rf := recformat<a>;
procedure t()
  S := [[0,0]]; Append(~S,[0,0]); r := rec<rf|>;
  for i in [1..3] do
    S[1][1] +:= i;
    if S[1][1] eq 3 then r`a := S[1]; end if;
    Append(~S,[i,i]);
  end for;
  print r`a[1], S[1][1];
end procedure; t();
// a record's field
S := [[1]]; Append(~S,[2]); r := rec<rf|>; r`a := S[1]; Append(~S,[3]); S[1][1] := 9; r`a[1], S;
S := [[1]]; Append(~S,[2]); r := rec<rf|>; r`a := S[1]; Append(~S,[3]); r`a[1] := 9; r`a[1], S;
S := [[1]]; Append(~S,[2]); r := rec<rf | a := S[1]>; Append(~S,[3]); S[1][1] := 9; r`a[1], S;
S := [* [1] *]; Append(~S,[2]); r := rec<rf|>; r`a := S[1]; Append(~S,[3]); S[1][1] := 9; r`a[1], S;
S := [rec<rf | a := 1>]; Append(~S,S[1]); r := rec<rf|>; r`a := S[1]; Append(~S,S[2]); S[1]`a := 9; r`a`a, S[1]`a;
S := [rec<rf | a := [1]>]; Append(~S,S[1]); r := rec<rf|>; r`a := S[1]`a; Append(~S,S[2]); S[1]`a[1] := 9; r`a, S[1]`a;
S := [[[1]]]; Append(~S,[[2]]); r := rec<rf|>; r`a := S[1][1]; Append(~S,[[3]]); S[1][1][1] := 9; r`a, S;
S := [[1],[2]]; Append(~S,[3]); r := rec<rf|>; r`a := S[1..2]; Append(~S,[4]); S[1][1] := 9; r`a, S;
S := [[1],[2]]; Append(~S,[3]); r := rec<rf|>; r`a := S[[2,1]]; Append(~S,[4]); S[1][1] := 9; r`a, S;
// an error's object
S := [[1]]; Append(~S,[2]); e := Error(S[1]); Append(~S,[3]); S[1][1] := 9; e`Object, S;
// a witness
S := [[1]]; Append(~S,[2]); exists(w){x : x in [S[1]]}; Append(~S,[3]); S[1][1] := 9; w, S;
S := [[1]]; Append(~S,[2]); exists(w){S[i] : i in [1..2]}; Append(~S,[3]); S[1][1] := 9; w, S;
S := [[1]]; Append(~S,[2]); forall(w){x : x in [S[1]] | false}; Append(~S,[3]); w[1] := 9; w, S;
// an optional argument
procedure p(~A : first := A[1])
  Append(~A,[2]); first[1] := 9; first;
end procedure;
S := []; Append(~S,[1]); p(~S); S;
procedure q(~A : first := A[1])
  Append(~A,[2]); A[1][1] := 9; first;
end procedure;
S := []; Append(~S,[1]); q(~S); S;
// the same without an Append between
S := [[1],[2]]; r := rec<rf|>; r`a := S[1]; S[1][1] := 9; r`a, S;
S := [[1],[2]]; e := Error(S[1]); S[1][1] := 9; e`Object, S;
S := [[1],[2]]; exists(w){x : x in S}; S[1][1] := 9; w, S;
// tuples, lists, sets and functions
S := [[1]]; Append(~S,[2]); T := <S[1], S[2]>; L := [* S[1] *]; U := {S[1]}; V := [S[1]]; f := func<| S[1]>;
Append(~S,[3]); S[1][1] := 9; T; L; U; V; f(); S;
S := [{1}]; Append(~S,{2}); r := rec<rf|>; r`a := S[1]; Append(~S,{3}); Include(~S[1], 9); r`a, S[1];
S := [[1]]; S cat:= [[2]]; r := rec<rf|>; r`a := S[1]; S cat:= [[3]]; S[1][1] := 9; r`a, S;
S := [[1]]; for i in [1..5] do Append(~S, S[#S] cat [i]); end for; S; #S[3], S[3] eq S[4], [1] in S, 5 in S[6];
// an optional argument that is given
procedure h(: T := []) T[1] := 77; T; end procedure;
S := [[1]]; Append(~S,[2]); h(: T := S[1]); S;
S := [1,2]; h(: T := S); S; h(); h();
procedure k(~A : T := []) Append(~A,[3]); A[1][1] := 9; T; end procedure;
S := [[1]]; Append(~S,[2]); k(~S : T := S[1]); S;
g := function(: T := [5]) Append(~T, 6); return T; end function; g(); g(); S := [1]; g(: T := S), S;
