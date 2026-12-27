# test_residue_scalars_better: recorded deviations from Sage 10.10

Every line of test_residue_scalars_better.out is Sagebrush's. Sage 10.10 raises a ZeroDivisionError for each product and quotient `m*c`, `c*m`, `m/c` there.

- A matrix over QQ whose denominators are odd, times or over an element c of a field of characteristic 2 (GF(2), Zmod(2), GF(4), GF(8), ...): the product of the entries' residues with c. The rationals with odd denominator form a ring, and reduction modulo 2 is a ring homomorphism from it to GF(2), so each entry has one value: 1/3 is 1, 2 is 0. Sage does the same for a vector (`vector(QQ, [1/3])*GF(4,'a').gen()` is `(a)`) and for matrices in every odd characteristic; the test checks each matrix against its rows, taken as vectors.
- A matrix with an even denominator is a ZeroDivisionError in both.
