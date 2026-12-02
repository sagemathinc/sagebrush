// integer intrinsics' values and errors as Magma 2.18's (audit B131)
f, u, r := Factorization(1); print f; print u; print assigned r;
f, u, r := Factorization(-12 : Proof := false); print f; print u; print assigned r;
print Factorisation(1/1);
f, u, r, s := Factorization(12);
// Gcd and Lcm of residues: of the ideals they generate
R := Integers(12);
print GCD(R!8, R!6), GCD(R!9, 0), GCD(R!7, 0), GCD(R!0, R!0), GCD(R!8, R!9), GCD(R!4, R!10);
print Type(GCD(R!8, R!6)), Parent(GCD(R!8, R!6));
print LCM(R!4, R!6), LCM(R!2, R!3), LCM(R!8, R!9), LCM(R!0, R!5), LCM(R!1, R!1), LCM(R!10, R!4);
print Gcd([R!8, R!6, R!3]), Lcm([R!2, R!3]);
print GCD(R!8, 6), GCD(6, R!8), GCD(Integers(4)!2, 0), Lcm(Integers(4)!2, 0);
print GCD(R!8, Integers(10)!2);
print GCD(1.0, 1);
print LCM(1, 1.0);
print GCD(1/2, 1.0);
// XGCD of a sequence of at most two integers
g, s := XGCD([1]); print g, s;
g, s := XGCD([6, 10]); print g, s;
g, s := XGCD([-7]); print g, s;
g, s := XGCD([0]); print g, s;
g, s := XGCD([-4, 6]); print g, s;
print XGCD([]);
// Modexp
print Modexp(3, -1, 7);
print Modexp(0, -1, 2);
print Modexp(2, -2, 4);
print Modexp(1, 2);
print Modexp(1, 2, 3, 4);
// IsPrime, NextPrime and PreviousPrime of what isn't an integer
print IsPrime(0.0), IsPrime(7.0), IsPrime(2.5), IsPrime(7/1);
print IsPrime(0/1 : Proof := true);
print IsPrime(0.0 : Proof := true);
print NextPrime(GF(2)!0);
print NextPrime(1.0);
print PreviousPrime(GF(5)!3);
// Valuation's signatures
print Valuation(1, 2/1);
print Valuation(1/2, 2/1);
print Valuation(4, 2.0);
print Valuation(1);
print Valuation(1, 2, 3);
print Valuation(12, 2), Valuation(12/5, 2);
// residues across rings and empty, XGCD of empties, Valuation of a field's element, IsPrime's parameters
A := Integers(12); C := Integers(10);
x := LCM(A!4, C!2); print x, Parent(x);
print LCM(C!2, A!4);
GCD(A!4, C!2);
x := GCD([A|]); print x, Parent(x); y := LCM([A|]); print y, Parent(y);
XGCD([Rationals()|]);
g, s := XGCD([]); print g, s, Universe(s);
Valuation(GF(7)!4, 2/1);
Valuation(GF(5)!1);
IsPrime(1/2 : Proof := 1);
IsPrime(0.5 : Proof := 1);
IsPrime(7 : Proof := 1);
// emptied and declared-empty sequences: XGCD's bad types name their element type
A := Integers(12); s := Remove([A!4], 1);
XGCD(s);
XGCD(Remove([3/2], 1));
XGCD([A|]);
XGCD([GF(5)|]);
XGCD(Remove([4], 1));
XGCD([Integers()|]);
// GCD and LCM of a sequence emptied of residues: the ring's 0 and 1
A := Integers(12); s := Remove([A!4], 1);
x := GCD(s); print x, Parent(x);
y := LCM(s); print y, Parent(y);
// emptied sequences through a hole, a sort, of sequences: XGCD, GCD and LCM by their element type
A := Integers(12);
s := []; s[2] := 4; Remove(~s, 1); Remove(~s, 1); g, c := XGCD(s); g, c, Universe(c);
XGCD(Sort(Remove([A!4], 1)));
XGCD(Remove([[1]], 1));
s := []; s[2] := A!4; Remove(~s, 1); Remove(~s, 1); XGCD(s);
NextPrime(Remove([RngIntElt], 1));
s := Sort(Remove([A!4], 1)); GCD(s), Parent(GCD(s)), LCM(s), Parent(LCM(s));
S := []; S[2] := 3; S := Remove(S, 1); S := Remove(S, 1); XGCD(S);
S := []; S[2] := A!4; S := Remove(S, 1); S := Remove(S, 1); GCD(S), LCM(S);
// emptied after a hole, of elements that aren't integers: XGCD names their type
s := []; s[2] := false; Remove(~s, 1); Remove(~s, 1); XGCD(s);
s := []; s[2] := RngIntElt; Remove(~s, 1); Remove(~s, 1); XGCD(s);
S := []; S[2] := "s"; S := Remove(S, 1); S := Remove(S, 1); XGCD(S);
S := []; S[2] := [1]; S := Remove(S, 1); S := Remove(S, 1); XGCD(S);
// emptied after a hole, of sets and tuples: XGCD names them; of integers: a set made from it still joins a set of rationals
s := []; s[2] := {1}; Remove(~s, 1); Remove(~s, 1); XGCD(s);
s := []; s[2] := <1,2>; Remove(~s, 1); Remove(~s, 1); XGCD(s);
s := []; s[2] := {Integers()|}; Remove(~s, 1); Remove(~s, 1); XGCD(s);
s := []; s[2] := <>; Remove(~s, 1); Remove(~s, 1); XGCD(s);
S := []; S[2] := 3; Remove(~S, 1); Remove(~S, 1); T := Seqset(S); print T join {1/2};
