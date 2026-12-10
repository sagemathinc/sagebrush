// cat with a sequence emptied after a hole (#3491): it keeps the universe of its first defined element, and cat keeps the common universe (the rationals) of both sides
s := []; s[2] := 7; Remove(~s, 1); Remove(~s, 1);
s cat [{"a"}];
t := s cat [1/2]; t; Universe(t);
s cat [2];
Remove(~t, 1); Append(t, 3/2); Universe(t);
u := [1/2] cat s; Remove(~u, 1); Append(u, 3/2);
u := s cat s; u; Append(u, 3); Universe(u);
s := []; s[2] := {1}; Remove(~s, 1); Remove(~s, 1);
s cat [{"a"}];
s cat [{2}];
s := []; s[3] := 1/3; Remove(~s, 1); Remove(~s, 1); Remove(~s, 1);
Universe(s cat [5]);
// the same without a hole, and the integers with the rationals in a cat
s := [7]; Remove(~s, 1); t := s cat [1/2]; Remove(~t, 1); Append(t, 3/2);
s := [1/3]; Remove(~s, 1); u := s cat [5]; Universe(u); Remove(~u, 1); Append(u, 1/2);
s := [7]; Remove(~s, 1); u := s cat [2]; Remove(~u, 1); Universe(u);
u := [1] cat [1/2]; u; Universe(u); Remove(~u, 1); Remove(~u, 1); Append(u, 1/3);
u := [1..3] cat [1/2]; u; Universe(u);
u := [1] cat [2]; Remove(~u, 1); Remove(~u, 1); Universe(u);
// sets and sequences as elements: their elements' universes must meet
[{1}] cat [{"a"}];
s := [{1}]; Remove(~s, 1); s cat [{"a"}];
[{1}] cat [{1/2}];
[{* 1 *}] cat [{* "a" *}];
{{1}} join {{"a"}};
{{1}} meet {{"a"}};
a := []; a[2] := 1; [a] cat [["x"]];
[a] cat [[2]];
[[1]] cat [[1/2]];
