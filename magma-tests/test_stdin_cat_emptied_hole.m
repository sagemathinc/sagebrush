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
// an emptied side's universe kept by a cat whatever its sample (false, "", 0)
s := []; s[2] := false; Remove(~s, 1); Remove(~s, 1); t := s cat [];
t cat ["x"];
t := [] cat s;
t cat ["x"];
s := []; s[2] := ""; Remove(~s, 1); Remove(~s, 1); t := s cat [];
t cat [2];
s := [0]; Remove(~s, 1); t := s cat []; t cat [1/2];
// a finite field's elements as elements' elements: with the integers, one characteristic, never the rationals or another
F<a> := GF(4); G<b> := GF(9); H<c> := GF(8);
#({{1}} join {{F!1}});
#({{1}} meet {{F!1}});
#([{1}] cat [{F!1}]);
#([{* 1 *}] cat [{* F!1 *}]);
#([<1>] cat [<F!1>]);
#([{a}] cat [{b}]);
#([[a]] cat [[b]]);
#([{a}] cat [{c}]);
#({{a}} join {{c}});
#({{a}} join {{b}});
#([{a}] cat [{1/2}]);
#([{GF(3)!1}] cat [{a}]);
// an empty set's declared universe
#([{Integers() | }] cat [{"x"}]);
#([{* Integers() | *}] cat [{* "x" *}]);
#([{Integers() | }] cat [{1/2}]);
#([{Integers() | }] cat [{Rationals() | }]);
#([{Integers() | }] cat [{F!1}]);
#([[Integers() | ]] cat [["x"]]);
#([{F | }] cat [{1}]);
#([{}] cat [{"x"}]);
#([{true}] cat [{1}]);
"done";
