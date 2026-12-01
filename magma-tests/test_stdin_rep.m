// rep{ e : x in S | P }: the first e, in the order the loops take, for which P holds (Magma Handbook worked examples)
print rep{ x : x in [5,3,4] };
print rep{ x : x in [5,3,4] | x lt 5 };
print rep{ -x : x in [5,3,4] };
print rep{ x : x in {5,3,4} };
print rep{ x^2 : x in [5,3,4], y in [1,2] | x ne 5 };
print rep{ <x,y> : x in [2,1], y in [9,8] };
print rep{ <x,y> : x in [2,1], y in [9,8] | x eq 1 };
S := {@ 5, 3, 4 @}; print rep{ x : x in S };
print Type(rep{ x : x in [5,3,4] });
print rep{ x : x in [2..100] | IsPrime(x) and x gt 50 };
n := 3; print rep{ s : s in ["ab", "abc", "abcd"] | #s eq n };
function F(L) return rep{ x : x in L | x mod 2 eq 0 }; end function;
print F([1, 7, 6, 8]);
T := rep{ [x, x] : x in [4] }; T[1] := 0; T;
print rep{ x : x in [5,3,4] | x gt 9 };
print "AFTER";
print rep{ x : x in [] };
print "END";
