# Certificates for Galois groups (engine/galois)

**What it does.** `galois_group_with(f, Proof::Always)` returns Gal(f) = nTk with a
certificate (`src/cert.rs`) that an independent checker (`src/check.rs`) has accepted.
`Proof::WhenCheap` (the default) builds one whenever the descent took a step, within a work
budget (below), and leaves the result unproven if it cannot or would cost more (the descent's
own per-step proofs are retired: the checker re-derives the same integrality and separation
for small steps).
Before this, a step of huge index (A23 > M23: 1.3e15 cosets) rested on 48 bits of p-adic
evidence and `Proof::Always` refused it.

**Why a p-adic value can't prove a huge step.** Integrality of an invariant value
F(r) needs precision about (number of its conjugates) x (bits): 1.3e15 x 50 bits for M23.
The certificate replaces it with exact integer polynomials, whose rationality is given:
anything in Q[y]/(h) has at most deg h conjugates.

**Upper bound, huge index: the factorization certificate.** For a step G > K (K maximal),
take a K-orbit B of k-sets of roots that G does not preserve (tables for degrees 13, 17, 19,
23; a search over all subsets below; e.g. the 253 heptads of the Steiner system S(4,7,23)
for M23 < A23, the 68 sublines PG(1,4) for PSL(2,16):4 < A17). With
theta_S = sum_{i in S} T(r_i):

- h(y) = prod_{S in B} (y - theta_S), and G(y, x), Q(y, x) with integer coefficients such that
  for each root alpha of h, G(alpha, x)/h'(alpha) = prod_{i in S}(x - r_i) and
  Q(alpha, x)/h'(alpha) is its cofactor in f.
- The checker proves (I) h divides h'^2 f_i - sum_{a+b=i} G_a Q_b for every i, modulo word
  primes whose product exceeds a bound on these polynomials at the complex roots of h (a
  norm argument over the deg h conjugates; about 4000 bits for M23), and (II) p-adically, at
  low precision, that the roots of h are the theta_S (Hensel) with the right factors.
- Then every root alpha of h gives a k-set S_alpha, Galois-equivariantly, so Gal(f)
  permutes B: Gal(f) <= Stab_G(B) = K.

Small steps (no such orbit: index-2 sign characters, index <= 120 in all tables) keep the
descent's integrality and separation, re-derived by the checker.

**Lower bound.** Each maximal transitive subgroup M of nTk (the tables' list) is ruled out
by a Frobenius cycle type that M lacks (Dedekind; the checker factors f mod l itself), by
the discriminant, or, when M has every cycle type of nTk, by the non-integrality of an
M-invariant at every Frobenius-fixed coset. A single candidate after the cycle types is
certified by its primes alone.

**Independence.** The checker re-derives everything from f and the tables with exact
arithmetic over Z, F_p, F_q and Z_q/p^J: monic form, discriminant, irreducibility, cycle
types, the roots' validity and lifts, the Frobenius, orbits, bounds, the identity, coset
representatives. It shares no code with the solver (a test pins its imports) but the work
meter, which counts its work and polls the WhenCheap budget: it can stop a check, never pass one.
Trusted: the transitive-group tables, big-integer and word arithmetic, stabilizer chains,
and sagebrush-poly's exact irreducibility test (a fallback when the factor degrees mod primes
don't decide).

**Cost (M23).** About 0.8 s to build (11 Frobenius orbits of 23 heptads each, a product
tree of Kronecker products) and 0.4 s to check (about 70 word primes), against 0.15 s
for the unproven answer. See bench/galois-certificates for the table.

**The WhenCheap budget.** Under `Proof::WhenCheap` the generator and checker together may
spend 4 times the descent's own work, and at least 100M units (about 0.1 s; after a descent
of a few milliseconds, a certificate's fixed costs would otherwise decide). Work is counted in
the engine's meter units (sagebrush-arith's tally), not time, so a row meets the same budget
on every target, wasm included: the generator and checker charge each product of big integers
by a model of its cost (schoolbook, then n^1.5, then transforms), each word product mod p and
each butterfly, and poll the budget between primes, orbits and cosets. Over it, the answer
stays and is unproven, with "certificate skipped: over the WhenCheap budget" in its log;
`Proof::Always` has no budget. The units track time only roughly: on the rows over the budget
the certificate's units are 7-44 times the descent's and its time 3-28 times (M23: 12x and
7x), up to 2.9x apart because the descent's factorizations mod p are charged in the
polynomial crate's lighter units. So M23 and its transforms, 23T1, 23T2, 19T2 and six
degree-12 rows are proven under `Proof::Always` but not by default: 16 of the 1118 test rows
(bench/galois-certificates).

**Sources.** Stauduhar (1973); Geissler and Klueners (2000); Fieker and Klueners (2014);
Soicher and McKay (1985). Test polynomials: arXiv:2608.08538 (M23), Bosman (2007,
PSL(2,16)), Malle (2000, M12, M11, L2(11), Aut(S6), PGL(2,9), M10, L3(3), 3^2.GL2(3)),
Osada (1987, S_n).
