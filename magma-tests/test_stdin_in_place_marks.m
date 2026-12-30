// what is put in or taken out in place leaves S knowing of its universe what a copy of S would
M := MatrixRing(Integers(), 2);
S := {}; Include(~S, M!1); Include(~S, M!2); T := S; S eq {1, 2}, T eq {1, 2};
Q := []; Insert(~Q, 1, M!1); Insert(~Q, 1, M!2); Type((Q cat [3])[3]);
Q := []; Include(~Q, M!1); Include(~Q, M!2); Type((Q cat [3])[3]);
Q := []; Append(~Q, M!1); Append(~Q, M!2); Type((Q cat [3])[3]);
Q := [M!1, M!2, M!3]; Remove(~Q, 1); Type((Q cat [3])[3]);
Prune(~Q); Append(~Q, M!5); Type((Q cat [3])[3]);
Exclude(~Q, M!2); Q; Type((Q cat [3])[2]);
// Insert takes a sequence or a list, and says so before it looks at the position
S := {1, 2}; Insert(~S, 2, 4); S;
S := {@ 1, 2 @}; Insert(~S, 2, 4); S;
S := <1, 2>; Insert(~S, 1, 5); S;
T := Insert({* 1, 2 *}, 1, 5);
T := Insert({}, 0, 5);
T := Insert({1, 2}, 2^40, 1);
T := Insert({1, 2}, 5, "a");
T := Insert(5, 1, 5);
T := Insert(func<x | x>, 1, 2);
S := [1 .. 4]; Insert(~S, 2, 9); S;
// elements taken out of a set one after the other
S := {1 .. 24}; for i in [1 .. 24] do Exclude(~S, i); if i in {7, 18, 22} then S; end if; end for; #S;
S := {<i, 1> : i in [1 .. 40]}; for i in [1 .. 38] do Exclude(~S, <i, 1>); end for; S; Include(~S, <1, 1>); #S;
S := {* i mod 5 : i in [1 .. 60] *}; for i in [1 .. 55] do Exclude(~S, i mod 5); end for; S;
