# Rational function fields and their places: what is computed, and why it is right

K = k(t), where k is a finite field or Q. Every statement below is proved here, so no step rests on a text that isn't open.
**Assumed and checked:** k is perfect (every finite field is, and every field of characteristic 0); any other k is refused when the
field is made. **Not assumed:** anything on the characteristic; 2 and 3 are ordinary cases.
Notation: a finite place is a monic irreducible polynomial pi in k[t]; the infinite place is written oo. deg oo = 1. lc is the
leading coefficient.

## F1. The valuations
v_pi(f/g) = the exponent of pi in f minus that in g; v_oo(f/g) = deg g - deg f; v(0) = infinity. Both are well defined, since k[t]
has unique factorization and degrees add in a product. Each is additive on products. v(x + y) >= min(v(x), v(y)): for pi, bring x and
y to a common denominator and take out the common power of pi; for oo, the degree of a sum is at most the larger degree.
**These are all** the discrete valuations of K that are trivial on k. Let O be the ring of one, m its maximal ideal.
- If t is in O, then k[t] is in O and m meets k[t] in a prime ideal. It isn't 0, or v would be trivial on K. So it is (pi) for one pi,
  and the local ring k[t]_(pi) lies in O. That ring is a discrete valuation ring with fraction field K: a ring between it and K that is
  larger contains an element u pi^(-n), u a unit, n > 0, hence 1/pi, hence K. O isn't K, so O = k[t]_(pi) and v = v_pi.
- If t isn't in O, then s = 1/t is in m. The first case for k[s] gives the prime (s), so v is the order at s = 0, which is v_oo.

## F2. Residue fields
At pi: O/m = k[t]/(pi), of degree deg pi over k. At oo: O/m = k. A finite extension of a perfect field is perfect, so all residue fields
are perfect. For k = F_q the residue field at pi has q^(deg pi) elements. No bound is put on that number: elements are one machine
word while it is below 2^64 and a coefficient vector otherwise.

## F3. Uniformizer, residue, lift, shift
The uniformizer w is pi, or 1/t at oo: v(w) = 1. For v(x) >= n:
- at pi, write x/pi^n = f/g with g prime to pi. Its residue is f g^(-1) mod pi. (g is invertible mod pi by the extended Euclidean
  algorithm, pi being irreducible.)
- at oo, write x t^n = f/g with deg f <= deg g. Its residue is lc(f)/lc(g) if the degrees are equal and 0 otherwise.
- lift(c, n) = c~ w^n, c~ the polynomial of degree < deg pi that represents c (a constant at oo). Then v(lift) >= n and its residue at
  level n is c.
- For x in k[t], shift(x, n) = x/pi^n is again in k[t], and pi is a unit at every other finite place, so what is integral there stays so.

## F4. The exponent of pi in f
f = 0 is taken out first (v(0) = infinity). By repeated division: divide while the remainder is 0. With exponent e this takes e + 1 divisions. For large e: form pi, pi^2, pi^4, ...
while they divide f, then go back down, dividing the quotient by each at most once. This gives e, because after the way up the last
pi^(2^j) that divides and all smaller ones are tried in falling order, which writes e in binary. Both ways are kept; the first is the test
of the second.

## F5. The infinite place as a finite one
t -> 1/s is an isomorphism k(t) -> k(s) that takes oo to s = 0 (F1). For f in k[t] and N >= deg f, s^N f(1/s) is in k[s]: its
coefficients are those of f in reverse order, with N - deg f zeros first. So its order at s = 0 is N - deg f.
**Weierstrass models.** The change with scale u takes a_i to u^i a_i. For a_1, ..., a_6 in K, not all 0 (a maximum below runs over the nonzero a_i):
- *Integral at all finite places:* for every pi in a denominator let e_pi = max over i of ceil(-v_pi(a_i)/i), if positive. With
  D = product of pi^(e_pi), v_pi(D^i a_i) = i e_pi + v_pi(a_i) >= 0, and no smaller e_pi will do.
- *Integral at oo:* for a_i in k[t], n = max over i of ceil(deg a_i / i), at least 0. Then s^(i n) a_i(1/s) is in k[s], by the first
  paragraph with N = i n >= deg a_i, and no smaller n will do.
The discriminant is multiplied by D^12, or s^(12 n).
The two choices are least together among pure scalings: deg(D^i a_i)/i = deg D + deg(a_i)/i, so n = max(0, deg D + a constant), and the
least D gives the least n. This is not yet a global minimal model, which needs changes of x and y too.

## F6. Divisors
A divisor is a finite sum D = sum n_P P. deg D = sum n_P deg P, over k. **Sign:** div(x) = sum v_P(x) P, zeros positive.
deg div(x) = 0: for x = c * product pi^(e_pi), v_oo(x) = -sum e_pi deg pi.
D is principal exactly when deg D = 0: then x = product of pi^(n_pi) over the finite part has v_oo(x) = -(deg D - n_oo) = n_oo.
k is the full constant field of K: an element x != 0 algebraic over k has valuation 0 everywhere (if v(x) < 0, then in a monic
equation of degree n over k the term x^n alone has the least valuation, so the sum isn't 0; the same for 1/x), so it has no pi in it and is a constant.

## F7. Riemann-Roch spaces and the genus
L(D) = {x in K : x = 0 or div(x) + D >= 0}. Let h = product of pi^(n_pi) over the finite places. Then
    L(D) = { f/h : f in k[t], f = 0 or deg f <= deg D },
so its dimension is max(0, deg D + 1), with basis t^i/h, 0 <= i <= deg D.
Proof. The conditions at the finite places say v_pi(x h) >= 0 for all pi, that is f = x h in k[t]. The one at oo says
deg h - deg f + n_oo >= 0, and deg h + n_oo = deg D.
So l(D) = deg D + 1 for every D with deg D >= -1, and the genus, max over D of deg D + 1 - l(D), is 0.

## F8. The differential dt
div(dt) = -2 oo. At pi: d(pi) = pi'(t) dt, and pi'(t) is a unit at pi, since pi has no double root (k is perfect). So dt is a unit times
the differential of the uniformizer. At oo: t = 1/s, dt = -s^(-2) ds. Its degree is -2 = 2g - 2.

## F9. Ideals
Of the finite maximal order k[t]: every nonzero fractional ideal is (h) for one monic h in K. For f1, ..., fr, not all 0, write f_i = g_i/d with a
common denominator d; then (f1, ..., fr) = (gcd(g1, ..., gr)/d). Of the infinite maximal
order O_oo: every nonzero fractional ideal is (t^(-n)), n the least valuation of a generator.

## F10. Counting places of F_q(t)
Let N_d be the number of finite places of degree d. Then sum over e | d of e N_e = q^d: t^(q^d) - t has no double root (its derivative
is -1) and its roots are F_(q^d); a monic irreducible pi divides it exactly when k[t]/(pi) embeds in F_(q^d), that is deg pi | d. So
d N_d = sum over e | d of mu(d/e) q^e (Moebius inversion). oo is one more place of degree 1. The list of places is checked against it.

## F11. Curves over k(t): which places are looked at (k finite)
The model is made integral at the finite places with D, and at oo with n (F5); a singular curve (disc = 0) is refused. At a place where
the integral model has a unit as discriminant the reduction is good. So the places of bad reduction are among the irreducible factors of
disc, and oo if 12 n > deg disc (v_oo of the discriminant there is 12 n - deg disc, by F5). Each of these is given to Tate's algorithm
(engine/ec-local, with its own SPEC); those that turn out good are left out. The minimal model at each place is that algorithm's own; no
global minimal model is claimed.
A place t = a of degree 1 is moved to t = 0 by the automorphism t -> t + a; there valuation, residue and division by w^n are read off
the coefficients. At other places they are F3 and F4.
Residue characteristic p > 3: c4, c6 and disc are computed once for the curve. An automorphism of K carries them along, and at oo they
are s^(4n) c4(1/s), s^(6n) c6(1/s), s^(12n) disc(1/s), because c4, c6, disc are sums of terms of weight 4, 6, 12 in the a_i. v(disc) is
the exponent found in factoring it.

## F12. The conductor's laws, which the tests use
For g = 0 and a curve that isn't constant, L(E, T), the product over all places of 1/(1 - a_v T^d + q^d T^(2d)) (good) and
1/(1 - a_v T^d) (bad; a_v = 1, -1, 0 for split, nonsplit, additive), is a polynomial of degree N = deg n - 4, n the conductor, and its
inverse roots are of absolute value q and permuted by a -> q^2/a. **Text opened:** D. Ulmer, Elliptic curves over function fields,
arXiv:1101.1939, Lecture 1, (9.1) and Theorem 9.3. So with L = sum c_i T^i: c_N = +-q^N and c_(N-i) = +-q^(N-2i) c_i with the same sign.
A conductor exponent, or a sign of split or nonsplit, that is wrong changes N or the series.
This law says nothing about Tamagawa numbers. They are compared between the two ways (from c4, c6 and by Tate's algorithm) where both
apply, and under changes of model and of t.

## What is refused, in words
k not perfect; k neither finite nor Q; a place given by a polynomial that isn't irreducible; the residue of an x with a pole; an element 0
where its divisor is asked for; a curve with discriminant 0.

## Second ways of computing (the tests)
F4 slow against fast; F3 residue(lift(c)) = c, residue at level 0 is a ring homomorphism, and
res_(m+n)(x y) = res_m(x) res_n(y); F6 sum of deg P * v_P(x) = 0 with factors found
independently; F7 by linear algebra over k from the inequalities alone; F10 by listing; F5 the valuation at oo against that at s = 0.
