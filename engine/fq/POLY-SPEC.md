# Polynomials over F_q (src/poly.rs): the proofs

q = p^f. All polynomials are over F_q unless said otherwise. No other program and no text was consulted; each statement is proved here.

**P1. Division by the reversed polynomials.** Let a = q b + r, deg r < deg b, n = deg a, m = deg b, rev(v) = x^(deg v) v(1/x). Then
x^n a(1/x) = rev(q) rev(b) + x^(n-m+1) (x^(m-1) r(1/x)), so rev(q) = rev(a)/rev(b) modulo x^(n-m+1); that is all of rev(q), as
deg q = n - m. The constant term of rev(b) is the leading coefficient of b, a unit. Newton: if b y = 1 + e with x^i | e, then
b y (2 - b y) = (1 + e)(1 - e) = 1 - e^2, right modulo x^(2i).

**P2. Irreducibility.** x^(q^i) - x is the product of all monic irreducible polynomials whose degree divides i: it has no double root
(its derivative is -1), its roots are the elements of F_(q^i), and an element of degree d over F_q lies in that field exactly when d | i.
So a monic a of degree n is irreducible exactly when a | x^(q^n) - x and gcd(x^(q^(n/l)) - x, a) = 1 for each prime l | n. If a is
irreducible, both hold. If both hold, a is square-free and its factors have degrees dividing n; a factor of degree d < n would have
d | n/l for some l and so divide one of the gcds.

**P3. Square-free parts.** Let a = product of g^e over different monic irreducible g. g' isn't 0 (F_q is perfect), so g doesn't divide
g', and the exponent of g in a' is e - 1 if p doesn't divide e, and at least e if it does. So in c = gcd(a, a') it is e - 1 or e, and
w = a/c is the product of the g with p not dividing e. At step i = 1, 2, ... of the loop: w is the product of those g with e >= i, their
exponent in c is e - i; y = gcd(w, c) takes those with e > i, w/y is the product of those with e = i. (The g with p | e are not in w, so
c keeps them unchanged.) At the end c = product of g^e over p | e, a p-th power; c = b(x)^p with b's coefficients the p-th
roots of c's coefficients at the exponents 0, p, 2p, ... The same is done with b, exponents times p. Degrees fall, so this ends.

**P4. By degree.** For a monic square-free a whose factors all have degree >= d, gcd(x^(q^d) - x, a) is the product of those of degree d
(P2). When 2d > deg a and no factor has degree < d, a is irreducible: two factors would have degree sum at least 2d.

For small q the linear factors are taken out before, x - c for each root c; then the least degree is 2 from the start.

**P5. Factors of one degree d.** a = a_1 ... a_r, all different, of degree d. F_q[x]/(a) is the product of r fields with Q = q^d elements.
A random residue s has independent uniform components s_i.
- p odd: the norm s^(1 + q + ... + q^(d-1)) to the power (q-1)/2 is s^((Q-1)/2), whose component is 1 for (Q-1)/2 of the Q values of s_i.
  gcd(t - 1, a) is the product of the a_i with that component 1.
- p = 2: the component of s + s^2 + s^4 + ... (d f terms) is the trace of s_i to F_2, 0 for half of the values.
In both cases a factor falls on one side with probability between 1/3 and 1/2, independently, so for r >= 2 a try separates two given
factors with probability at least 4/9. The result is the same whichever numbers come; only the number of tries depends on them.

**P6. The exponent of b in a** (`remove`). If b divides a, write a = b q. With e the exponent of b^2 in q and q = b^(2e) h, b^2 doesn't
divide h, so the exponent of b in a is 1 + 2e, and one more if b | h. If deg q < deg b, b doesn't divide q (q isn't 0).

**P7. Products over F_p.** Splitting at h, a = a0 + x^h a1 and b = b0 + x^h b1: a b = a0 b0 + x^h ((a0 + a1)(b0 + b1) - a0 b0 - a1 b1) +
x^(2h) a1 b1. A sum of n products of residues is at most n (p - 1)^2; it is taken in one word, or in two, only for as many terms as fit
beside a residue left from before, and then reduced.

**Kronecker's substitution** is proved at the top of poly.rs.
