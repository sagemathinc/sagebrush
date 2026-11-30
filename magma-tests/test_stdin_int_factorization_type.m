// An integer's factorization is its own type, RngIntEltFact, printed and
// indexed as the sequence of <prime, exponent> pairs.
F := Factorization(12);
print Type(F);
print F;
print #F, F[1], F[2][1];
print [p[1] : p in F];
print Type(F[1]);
print F eq [<2,2>,<3,1>];
G, u := Factorization(-360);
print G, u, Type(G);
print Type(Factorisation(7));
// Divisors of a factorization: those of the number factored
print Divisors(Factorization(1));
print Type(Factorization(1));
print Factorization(1);
print Divisors(F);
print Divisors(G) eq Divisors(360);
print Divisors(Factorization(2^10 * 3^2));
print #Divisors(Factorization(2^5 * 3^4 * 5^3 * 7^2 * 11));
// a sequence is not a factorization
Divisors([]);
print Divisors(12);
Divisors(0);
Divisors(-4);
print Divisors(Factorization(-4));
// Codex review of #2693: the type's name, changes in place, ranges, an empty one's index, arity
F := Factorization(12);
print Type(F) eq RngIntEltFact, ISA(Type(F), SeqEnum), ISA(RngIntEltFact, Str);
G := Append(F, <5,1>); print Type(G), Divisors(G);
G := Append(F, <3,1>); print Type(G);
Divisors(G);
H := Factorization(12); Append(~H, <3,1>); print Type(H);
H := Factorization(12); H[1] := <4,1>; print Type(H), Divisors(H);
H := Factorization(12); Insert(~H, 3, <5,1>); print Type(H);
print Type(Reverse(F)), Type(F cat Factorization(5));
Divisors([1..3]);
Factorization(1)[1];
Divisors(6, 3);
