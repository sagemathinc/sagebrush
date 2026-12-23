// Integers, rationals, residues and prime field elements in collections of residues (each literal's universe is Integers(m))
S := {Integers(3)!1}; Include(~S, 2); S;
S := {Integers(3)!1}; Include(S, Integers(6)!5);
Integers(6)!1 in S; 1/2 in {Integers(3)!2}; GF(3)!1 in S; 5 in S; 4 in S;
S := {Integers(6)!1}; Include(S, Integers(3)!2);
Integers(3)!2 in S; Integers(3)!1 in S;
S := [Integers(6)!1, 2]; Index(S, 8); Index(S, 5); Exclude(S, 7); Insert(S, 1, 9); Append(S, -1);
S[1] := 11; S;
S := {@ Integers(6)!1, 2 @}; Index(S, 8); Include(S, -1);
S := {* Integers(6)!1, 2 *}; Include(S, 8);
S := {Integers(6)!1, 2}; Exclude(S, 8); 9 notin S;
Integers(6)!(Integers(3)!2); Integers(12)!(Integers(3)!2); Integers(3)!(GF(3)!2);
// the universe of an empty range, and of the image of an empty sequence
Universe([2..1]); Universe([5..1 by 2]);
Z := Integers(); f := Coercion(Z, Rationals()); Universe(f([Z|])); f([Z|]); Universe(f([1, 2])); f([]);
