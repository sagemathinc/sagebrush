# Tate's algorithm over a discrete valuation with a perfect residue field

Texts opened, after the first version of the code, to check it and to give the steps their places (each a lawful
free copy):
[C] J. E. Cremona, Algorithms for Modular Elliptic Curves, 2nd edition,
    https://johncremona.github.io/book/fulltext/chapter3.pdf (posted there with the publisher's permission), section 3.2, printed pages 65 to 68: the conditions for each type over Z at p,
    cited by page. Page 66 says that its presentation follows the author's own program; that program was never
    opened, and the arrangement here doesn't follow it (see "The order"). Page 66 also: "In [65], the algorithm is
    given for curves defined over an arbitrary discrete valuation ring."
[D] T. and V. Dokchitser, A remark on Tate's algorithm and Kodaira types,
    https://arxiv.org/abs/1209.1414v2, pages 1 to 4: over a
    complete discrete valuation ring with perfect residue field, Theorem 1 and Proposition 2 give for each additive
    type a condition on the valuations of a model that holds only for that type, and say that such a model is
    minimal.
Not opened: J. Silverman, Advanced Topics, IV.9; J. Tate, "Algorithm for determining the type of a singular fiber in
an elliptic pencil" ([65] of [C]); T. Saito, "Conductor, discriminant, and the Noether formula of arithmetic
surfaces", cited as the reason why f = v(disc) - m + 1 holds for every perfect residue field ([C], page 65, has the
formula over Q).

What rests on what: the divisions (S2, S6, the moves of double and triple roots) are proved here, for every residue
characteristic. The TYPE and the minimality at the end of S3 to S10 follow from [D] for the model reached. The
Tamagawa number c is [C]'s, with "roots modulo p" read as "roots in k" (page 66, as quoted).
Completing K changes no valuation and no residue, so [D] applies to any discrete valuation.

The order. Each test needs what the ones before it established, so the order isn't a choice: b8 = -a4^2 modulo w^3
only once w^2 | a6 (S3 before S4); w^2 | a4 only once w^3 | b8 (S4 before S5); the cubic P has coefficients in R
only once w^3 | b6 too (S5 before S6). It is the numbering 1 to 10 that [D] uses. It is also the order of
lib/_sage_ec_local.py, which the code follows; [C] was opened after the first version.

v is the valuation, R its ring, m its maximal ideal, w a fixed uniformizer, k = R/m perfect, x[i] = the residue of
x/w^i. The a_i are in R and disc != 0. K may have characteristic 2 or 3. [r, s, t] is the change x = X + r, y = Y +
sX + t; it keeps disc, b2^2 - 24 b4 = c4 and c6. Below, m = 5 and the like is the number of components of the
special fibre.

S1. v(disc) = 0: I0, f = 0, c = 1. [C] page 66.

S2 (for k = F_p the points are those of lib/_sage_ec_local.py, but for the formula with c4 != 0; own derivation of
    that formula, and of all of it for every perfect k). Move the singular point (x0, y0) of the reduced curve to (0, 0). It
    satisfies a1 x + a3 + 2y = 0 and a1 y = 3x^2 + 2 a2 x + a4.
    char k = 2: if a1 != 0 then x0 = a3/a1, y0 = (x0^2 + a4)/a1. If a1 = 0 then x0 = sqrt(a4), and y0 is the square
    root of x0^3 + a2 x0^2 + a4 x0 + a6.
    char k = 3: 4x^3 + b2 x^2 + 2 b4 x + b6 = x^3 + b2 x^2 + 2 b4 x + b6 has the multiple root x0 = -b4/b2 (from its
    derivative 2 b2 x + 2 b4) if b2 != 0, else the cube root of -b6 (b4 = 0 then). y0 = a1 x0 + a3.
    Otherwise: x0 = -b2/12 if c4 = 0 (a triple root), else x0 = (18 b6 - b2 b4)/c4, the double root of 4x^3 + b2 x^2
    + 2 b4 x + b6; y0 = -(a1 x0 + a3)/2.
    Now m contains a3, a4, a6. If b2 is a unit: I_n with n = v(disc), f = 1, m = n. T^2 + a1 T - a2 has two roots in
    k: split, c = n. Else c = 1 for n odd, 2 for n even.
S3. v(a6) = 1: II, m = 1, c = 1. [C] page 67, [D] page 3.
S4. v(b8) = 2: III, m = 2, c = 2. [C] page 67, [D] page 3.
S5 ([C] page 67, [D] page 3). v(b6) = 2: IV, m = 3. c = 3 if T^2 + a3[1] T - a6[2] has its roots in k, else 1.
S6 ([C] page 67, [D] page 3; own derivation of the bounds). A change [0, s, t] gives v(a1), v(a2) >= 1, v(a3), v(a4)
    >= 2, v(a6) >= 3.
    char k != 2: s = -a1/2, t/w = -a3[1]/2 in k. Then a1' in m, v(a3') >= 2; 4 a2' = b2 - a1'^2 in m; 4 a6' = b6 -
    a3'^2 has v >= 3; 4 b8 = b2 b6 - b4^2 gives v(b4) >= 2, and 2 a4' = b4 - a1' a3'.
    char k = 2: s = sqrt(a2), t/w = sqrt(a6[2]) in k. First, v(a3) >= 2, because a3^2 = b6 - 4 a6 and v(4 a6) >= 4;
    and v(a4) >= 2, because in b8 = a1^2 a6 + 4 a2 a6 - a1 a3 a4 + a2 a3^2 - a4^2 every term but the last has v >= 4
    and v(b8) >= 3 (a1 is in m since b2 is). Then a2' = a2 - s a1 - s^2 is in m, v(a3 + 2t) >= 2, v(a4 - s a3 - t a1
    - 2st) >= 2, v(a6 - t a3 - t^2) >= 3.
    P(T) = T^3 + a2[1] T^2 + a4[2] T + a6[3]. Three different roots over the closure: I0*, m = 5, c = 1 + (roots in
    k).
S7 ([C] pages 67 and 68, [D] Proposition 2). P has a double root, not triple: I_n*, m = n + 5. [r, 0, 0] with r/w =
    the root makes v(a2) = 1, v(a4) >= 3, v(a6) >= 4.
    For n = 1, 2, ...:
    n = 2j - 1: v(a3) >= j+1, v(a4) >= j+2, v(a6) >= 2j+2. Q = Y^2 + a3[j+1] Y - a6[2j+2].
    n = 2j:     v(a3) >= j+2, v(a4) >= j+2, v(a6) >= 2j+3. Q = a2[1] X^2 + a4[j+2] X + a6[2j+3].
    Q with two different roots over the closure ends the loop: c = 4 if they are in k, else 2. A double root q is
    moved to 0, by t = q w^(j+1) or r = q w^(j+1), which gives the bounds of the next n (each checked term by term:
    2q = -a3[j+1] and q^2 + a3[j+1] q - a6[2j+2] = 0; 2 a2[1] q + a4[j+2] = 0; r^3 and 3r^2 have v >= 3j+3 and
    2j+2).
    THE LOOP ENDS. When round n begins, v(disc) >= n + 6. For n = 2j - 1: v(b2) >= 1, v(b4) >= j+2, v(b6) >= 2j+2,
    v(b8) >= 2j+3, so the terms b2^2 b8, 8 b4^3, 27 b6^2, 9 b2 b4 b6 have v >= 2j+5, 3j+6, 4j+4, 3j+5, all >= 2j+5 =
    n + 6. For n = 2j: v(b4) >= j+2, v(b6) >= 2j+3, v(b8) >= 2j+4, and the terms have v >= 2j+6, 3j+6, 4j+6, 3j+6,
    all >= n + 6. disc isn't 0, so n <= v(disc) - 6. (Own derivation. It agrees with [D], Proposition 2: v(d) >= n +
    6.)
S8 ([C] page 68, [D] page 3). P has a triple root: [r, 0, 0] moves it to 0: v(a2) >= 2, v(a4) >= 3, v(a6) >= 4.
    Y^2 + a3[2] Y - a6[4] with different roots: IV*, m = 7, c = 3 if they are in k, else 1.
S9 ([C] page 68, [D] page 3). Else [0, 0, t] moves the double root to 0: v(a3) >= 3, v(a6) >= 5. v(a4) = 3: III*, m
    = 8, c = 2.
S10 ([C] page 68, [D] page 3). v(a6) = 5: II*, m = 9, c = 1.
S11 ([C] page 68). Else a_i := a_i / w^i, v(disc) drops by 12, back to S1. So the number of rounds is at most
    v(disc)/12 + 1.

Conductor exponent in S1 to S10: f = v(disc) - m + 1 ([C] page 65; Saito), disc of the minimal model. No bound on f
is assumed.

Multiple roots in k (own derivation). T^2 + bT + c, char 2: double iff b = 0, root sqrt(c); else with T = bZ the
roots are in k iff the trace of c/b^2 to F_2 is 0 (Artin-Schreier). T^3 + bT^2 + cT + d with discriminant 0: triple
iff b^2 = 3c, the root -b/3, or in characteristic 3 the cube root of -d; else the double root is (9d - bc) / (2(b^2
- 3c)), in characteristic 2 it is sqrt(c) (the root of the derivative T^2 + c). Number of roots in F_q: the degree
of gcd(T^q - T, P).

The quick way, only for char k >= 5, and only in engine/ec-local: lib/_sage_ec_nf_local.py always takes S1 to S11 (own choice, because it saves the search; own derivation: it follows from S1 to
S11 for the model y^2 = x^3 + Ax + B, A = -c4/48, B = -c6/864, which is integral then). While v(c4) >= 4 and v(c6)
    >= 6: divide (c4, c6, disc) by (w^4, w^6, w^12). Then v(disc) = 0: I0. v(c4) = 0: I_n, n = v(disc), split iff
    -c6 is a square in k (at S2, c6 = -b2^3 modulo m and T^2 + a1 T - a2 has discriminant b2). v(disc) = 2, 3, 4, 8,
    9, 10: II, III, IV, IV*, III*, II*, with c = 1, 2, (3 or 1), (3 or 1), 2, 1; for IV and IV* c = 3 iff B/w^2, or
    B/w^4, is a square in k. v(disc) = 6: I0*, P = T^3 + A[2] T + B[3]. Everything else is I_n* and goes the long
    way.

# Provenance

The code (lib/_sage_ec_nf_local.py) follows engine/ec-local, which was written just before it and follows this repository's
own version over Q, lib/_sage_ec_local.py (engine/ec-local/PROVENANCE.md says in what). The invariants, the discriminant and the change of
model it imports from that file. The two texts [C] and [D] were opened
afterwards, to check it and to give the steps their places. [C]'s presentation follows its author's program, which is
copyleft: that program was never opened, and nothing of the presentation's arrangement was taken. No source of Sage, PARI,
Magma or any other program was opened. Remembered of such programs: of Sage, one round of the algorithm, perhaps closely, and in outline
the public names of its local data, and that a uniformizer with valuation at most 0 elsewhere keeps a model integral; of eclib, [C]'s
author's program, the arrangement in outline, through the book. engine/ec-local/PROVENANCE.md has it part by part. Test data: made with fixed seeds.
