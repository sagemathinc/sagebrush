# polredabs and polredbest for absolute number fields: design note

## Contract
- `polredabs(K)` returns the canonical defining polynomial of K: isomorphic fields give the same polynomial. The definition is PARI's documented one, restated here in our own words:
  1. Take every primitive algebraic integer of K whose $T_2$ norm ($\sum_\sigma |\sigma(\alpha)|^2$) is minimal among primitive integers.
  2. Of their characteristic polynomials, keep those of smallest $|\mathrm{disc}|$.
  3. Order polynomials $x^n + a_1x^{n-1} + \dots + a_n$ by the sequence $(|a_1|, a_1, |a_2|, a_2, \dots, |a_n|, a_n)$, lexicographically, and return the smallest.
- With the map: return also the image of the user's generator as a polynomial in the new root, so `K.optimized_representation()` can give the isomorphism both ways.
- `polredbest(K)` (later): small, not canonical, polynomial time (LLL only).
- Target: within 3x of the reference at degree at most 12 (the stream target); correct first.

## Algorithm (Cohen GTM 138, 4.4.12; Cohen–Diaz y Diaz 1991)
1. Integral basis of the maximal order (existing Round 2; disc factoring is the same cost the reference pays).
2. The $T_2$ Gram matrix of the basis, from the complex embeddings (roots of f) at high precision.
3. LLL-reduce the basis for that form (the existing `reduce_order`), then take the smallest $T_2$ among primitive vectors found so far as the bound $B$.
4. Fincke–Pohst enumeration of all $x$ with $Q(x) \le B(1 + \varepsilon)$, modulo $\pm$. For each candidate, take the exact characteristic polynomial; it is primitive iff that polynomial is squarefree. Shrink $B$ as smaller primitive elements appear.
5. Keep candidates whose $T_2$ equals the minimum, then apply rules 2 and 3 exactly on the integer polynomials.

## Exactness
- $T_2$ is a real algebraic number, so minimality is decided numerically. Comparisons use interval enclosures at increasing precision. Enclosures are computed at 128 bits, then at 512 bits for what still overlaps; two values whose enclosures overlap at 512 bits count as tied. This is the one numerical step, and it is documented in the docstring.
- Everything after the tie set (characteristic polynomials, discriminants, the lexicographic rule) is exact.

## Checks (independent of any reference output)
- The output defines the same field: an isomorphism certificate from goal (a), $f(\varphi(a)) = 0$.
- Canonicity: polredabs of random Tschirnhaus transforms of K gives the same polynomial.
- Minimality: a slower full enumeration at a larger bound finds no primitive element of smaller $T_2$ (test-only).
- The returned map is a field map (certificate) and its inverse composes to the identity.

## Pieces and order
1. Python, simplest correct version (Fincke–Pohst in Python, exact polynomials) behind `K.polredabs()`/`polredabs(f)` and `K.optimized_representation()`; certified on the hidden-oracle corpus.
2. Speed: Fincke–Pohst and characteristic polynomials in the engine (Rust); the enumeration bound from the LLL basis.
3. Magma `OptimizedRepresentation`: its documented definition may differ from PARI's canonical form; to be decided against the oracle, separately.

## Risks
- Fields with many subfields have many small elements (the reference warns of exponential behaviour); the enumeration is metered and refuses honestly with an estimate.
- Sage's `optimized_representation` may use the non-canonical `polredbest`; the target API is settled from the oracle's answers, not assumed.

## As built (Dec 22)
- `engine/classgroup/src/nf/polred.rs`: the enumeration uses the existing `short_vectors` (Fincke–Pohst) on the Gram matrix of an LLL basis (`nf/embed.rs`). The bound is the smallest $T_2$ of a primitive vector among the basis vectors and their pairwise sums and differences, else the image of $f$'s root. More than 200000 short vectors is refused with a clear message.
- Characteristic polynomials come from the shared multimodular `sagebrush_arith::zmat::charpoly`; a test cross-checks it against Berkowitz.
- Candidates are sorted by floating $T_2$; ties within a relative $10^{-6}$ of the first primitive one go to the certified enclosures (128, then 512 bits).
- Quadratic fields don't enumerate: $P$ is $x^2 - d/4$ or $x^2 - x - (d-1)/4$ for the field's discriminant $d$ (the integers $k$, with $T_2 = 2k^2$, filled the list for a large $d$).
- `K.optimized_representation()` is in `lib/_sage_nf_maps.py`, loaded on first use: it checks $P(\alpha) = 0$ in $K$ and builds both maps with the certified `hom`, the inverse by linear algebra over $\mathbb{Q}$. The optimized field is interned like any other, its generator's name is validated and gets `1` or `_1` added, and it keeps the field's embedding (the value of $\alpha$ under it), all as Sage 10.10.
- Of the roots of $P$ in $K$, the one returned is the generator $g$ if $P$ is its polynomial, $-g$ if $P$ is that of $-g$, and Sage's choice for a quadratic field; otherwise any root, which may be a conjugate of Sage's.
