// Isqrt, Intseq and Seqint: rewritten from public sources: Magma 2.18's printed answers;
// R. P. Brent and P. Zimmermann, Modern Computer Arithmetic, section 1.7. The .out is Magma's own output.
print "isqrt small", [Isqrt(n) : n in [0..26]];
print "isqrt near squares", [Isqrt(k^2 - 1) - k : k in [1, 2, 3, 10^8, 2^53, 10^40]], [Isqrt(k^2) - k : k in [1, 10^8, 2^53 + 1, 10^40]], [Isqrt(k^2 + 2*k) - k : k in [1, 10^8, 2^53 + 1, 10^40]];
print "isqrt large", Isqrt(2*10^100);
print "digits", Intseq(1234, 10), Intseq(1234), Intseq(6, 2), Intseq(255, 16), Intseq(10^31 + 5, 10^30);
print "digits of zero", Intseq(0), Intseq(0, 7), Intseq(0, 7, 2), Intseq(0, 7, 0);
print "padded", Intseq(6, 2, 5), Intseq(6, 2, 3), Intseq(6, 2, 2), Intseq(6, 2, 0), Intseq(8, 2, 9);
print "powers of the base", [Intseq(3^k, 3) : k in [0..5]], [Intseq(3^k - 1, 3) : k in [0..5]];
print "large base", Intseq(2^200, 2^64), Intseq(10^40, 10^40), Intseq(10^40 - 1, 10^40);
print "back", Seqint([4, 3, 2, 1], 10), Seqint([4, 3, 2, 1]), Seqint([0, 0, 1], 3), Seqint([9, 9]);
print "back, none", Seqint([], 10), Seqint([]), Seqint([Integers() | ], 2), Seqint([0, 0, 0], 5);
print "back, each length", [Seqint([1..k], 11) : k in [1..10]];
print "back, large base", Seqint([1, 0, 2^64 - 1], 2^64), Seqint([1..5], 10^20);
print "there and back", &and[Seqint(Intseq(n, b), b) eq n : n in [0, 1, 99, 10^20, 3^300 + 1], b in [2, 3, 10, 97, 2^53, 2^64 + 13]];
print "there and back, padded", &and[Seqint(Intseq(n, b, 50), b) eq n and #Intseq(n, b, 50) ge 50 : n in [0, 7, 10^20], b in [2, 10, 1000]];
x := 7^11833;
d := Intseq(x, 10);
print "ten thousand digits", #d, d[1], d[#d], &+d, Seqint(d, 10) eq x, #Intseq(x, 2), #Intseq(x, 1000);
print "universe", Universe(Intseq(0, 2)), Append(Intseq(0, 2), 3);
// zeros above the digits add nothing, however many and whatever the base
b := 2^65536; print Seqint(Intseq(42, b, 32768), b), Seqint([0 : i in [1..100000]], b), Seqint([5, 1] cat [0 : i in [1..20000]], b) eq b + 5;
print Seqint([1, 2, 3] cat [0 : i in [1..50000]]), Seqint(Intseq(b^3 + 7, b, 10000), b) eq b^3 + 7;
