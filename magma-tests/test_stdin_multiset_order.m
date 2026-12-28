// A multiset hands out its elements in order, as a set does (#26048).
[x : x in {* 3, 1, 2 *}];
for x in {* 5, 3, 5, 1 *} do x; end for;
S := {* 7, 2, 7, 4, 2, 2 *}; [x : x in S]; &cat[Sprint(x) cat " " : x in S];
<x : x in {* 9, 4, 9 *}>;
{* 10 - x : x in {* 1, 3, 2 *} *};
Include(~S, 1); [x : x in S];
exists(t){x : x in {* 9, 4, 6 *} | x gt 3}; t;
[2^70 - x : x in {* 2^70, 1, 2^65, 1 *}];
&+[x : x in {* 2, 1, 1 *}], #{* 3, 1, 1 *}, Multiplicity({* 3, 1, 1 *}, 1);
