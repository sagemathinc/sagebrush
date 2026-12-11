// IsSquare in Integers(m): whether a residue is a square, and Magma's root
IsSquare(Integers(7)!2);
IsSquare(Integers(9)!7);
IsSquare(Integers(15)!4);
IsSquare(Integers(8)!1);
IsSquare(Integers(7)!3);
IsSquare(Integers(12)!0);
IsSquare(Integers(2)!1);
b, r := IsSquare(Integers(7)!5); print b, assigned r;
b, r := IsSquare(Integers(13)!10); print b, r, Parent(r), r^2;
for n in [3, 5, 8, 9, 10, 11, 13, 16, 17, 18, 24, 25, 27, 30, 32, 45, 49, 81, 96, 101, 105, 125, 243, 343] do
  R := Integers(n); out := [];
  for a in [0..n-1] do
    b, r := IsSquare(R!a);
    if b then Append(~out, <a, Integers()!r>); end if;
  end for;
  print n, out;
end for;
// a non-square is false whatever the modulus, before any root is chosen
IsSquare(Integers(192)!17);
IsSquare(Integers(64)!3);
IsSquare(Integers(128)!2);
IsSquare(Integers(320)!7);
IsSquare(Integers(2^130 + 1)!3);
IsSquare(Integers(2^130)!3);
IsSquare(Integers(3 * 2^130)!2);
// past 128 bits: the primes of m that can be found decide a non-square; m found in full is answered in full
IsSquare(Integers(65537^10)!3);
IsSquare(Integers(65537^10)!65537);
IsSquare(Integers(65537^10)!(65537^2*3));
IsSquare(Integers(65537^10)!(5^2*65537^2));
IsSquare(Integers(65537^10)!(2^2*7^4));
IsSquare(Integers(65537^10)!13);
IsSquare(Integers(65537^10 * 3)!2);
IsSquare(Integers(1000003^7)!2);
IsSquare(Integers(1000003^7)!3);
IsSquare(Integers(1000003^7)!(1000003^3));
IsSquare(Integers(4294967311^5 * 65537^3)!3);
