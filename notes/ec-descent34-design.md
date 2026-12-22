# 3-descent and 4-descent for elliptic curves over Q: design

Status: plan, Dec 22 2026. Sprint workstream A.

## Contract

For E/Q given by a Weierstrass model:

- **4-descent** (from a 2-covering $C: y^2 = g(x)$, $g$ a quartic, everywhere locally soluble):
  - the elements of the 4-Selmer group above $C$, each as a pair of quadrics $(Q_1, Q_2)$ in $\mathbb{P}^3$;
  - each pair minimised and reduced;
  - the covering map to $C$ (degree 4);
  - a point search on the 4-coverings, which finds points of $E$ at about a quarter of the naive height.
- **3-isogeny descent** (when E has a rational 3-isogeny $\phi$): the $\phi$- and $\hat\phi$-Selmer groups in cube classes of $\mathbb{Q}(\sqrt{d})$, and the rank bound they give.
- **Full 3-descent**: $\mathrm{Sel}^{(3)}(E/\mathbb{Q})$ with its size, and each element as a plane cubic $C$ with a covering map $C \to E$ of degree 9, minimised and reduced.
- **Rank bounds** combining $\mathrm{Sel}^{(2)}$, $\mathrm{Sel}^{(3)}$ and $\mathrm{Sel}^{(4)}$ with the torsion.

Guarantees:

- Every covering returned is proved: the covering identity holds as a polynomial identity, and its invariants equal those of E.
- Every Selmer group size is proved under GRH (project policy: proven). The only other dependence is the class and unit groups from the engine's `bnf_relations`, which are GRH-certified.
- A size that cannot be proved within the budget is refused, never guessed.

Speed: within 2x of Magma's `ThreeDescent` and `FourDescent` on the corpus families F1 to F4. F5 is reported, not targeted; the Magma version is 2.18, and FLINT has no descent, so Magma is the only reference.

## Mathematics (papers only; clean room)

Sources (all published; Sage, Magma, PARI, eclib and FLINT are black boxes):

- [CFOSS-I] Cremona, Fisher, O'Neil, Simon, Stoll, "Explicit n-descent on elliptic curves I. Algebra", J. reine angew. Math. 615 (2008).
- [CFOSS-II] same authors, "II. Geometry", J. reine angew. Math. 632 (2009).
- [CFOSS-III] same authors, "III. Algorithms", Math. Comp. 84 (2015).
- [SS] Schaefer and Stoll, "How to do a p-descent on an elliptic curve", Trans. AMS 356 (2004).
- [MSS] Merriman, Siksek and Smart, "Explicit 4-descents on an elliptic curve", Acta Arith. 77 (1996).
- [W] Womack, "Explicit descent on elliptic curves", PhD thesis, Nottingham (2003).
- [CFS] Cremona, Fisher and Stoll, "Minimisation and reduction of 2-, 3- and 4-coverings of elliptic curves", Algebra & Number Theory 4 (2010).
- [F] Fisher, "The invariants of a genus one curve", Proc. LMS 97 (2008).
- [ARVT] Artin, Rodriguez-Villegas and Tate, "On the Jacobians of plane cubics", Adv. Math. 198 (2005).
- [SC] Selmer groups of 3-isogenies: Cohen and Pazuki, "Elementary 3-descent with a 3-isogeny", Acta Arith. 140 (2009).

### Full 3-descent ([SS] for the Selmer group, [CFOSS-II] and [CFOSS-III] for the coverings)

1. **The flex algebra.** $R$ is the étale algebra of the 8 nonzero points of $E[3]$: degree 8 over $\mathbb{Q}$, split into fields by the Galois orbits.
2. **The map to $R$.** For a 3-torsion point $T$, the tangent line $\ell_T$ at $T$ has divisor $3(T) - 3(O)$. The map is $P \mapsto \ell_T(P) \in R^*/R^{*3}$.
3. **The Selmer group** is $\mathrm{Sel}^{(3)} \subset R(S,3)$, cut out by local images at $p \in S$, where $S$ is 3 together with the bad primes, plus the norm and "w" conditions of [SS] §5. $R(S,3)$ comes from the S-unit and class groups of the component fields, via the engine's `bnf_relations`, as the 2-descent through the cubic algebra already does.
4. **Local images.** $\dim E(\mathbb{Q}_p)/3E(\mathbb{Q}_p) = \dim E(\mathbb{Q}_p)[3] + [p = 3]$. Sample points of $E(\mathbb{Q}_p)$, map them, and stop once the span reaches that dimension (the dimension is known exactly, so the stopping rule is exact).
5. **The covering from $\xi \in \mathrm{Sel}^{(3)}$** ([CFOSS-II]): a ternary cubic from the trace form, then minimisation and reduction ([CFS]). The covering map is given by covariants of the cubic ([ARVT]).
6. **Points.** Search on the reduced cubic and map the points found to E.

### 4-descent ([MSS], [W], [CFOSS-III])

1. Start from a 2-covering $y^2 = g(x)$; the existing 2-descent gives these, through `engine/ap/src/quartic.rs`.
2. $L = \mathbb{Q}[\theta]/(g)$, a quartic algebra. The 4-Selmer elements above $C$ are $\xi \in L^*$ with norm the leading coefficient times a square, the right local images at $S$ and the right class-group conditions.
3. The quadric pair is $Q_1$ from $g$ and $Q_2 = \mathrm{tr}(\xi \cdot \ldots)$, as in [MSS]; then minimisation and reduction ([CFS]).
4. Search for points on the intersection of the two quadrics, then map them to C and on to E.

### 3-isogeny descent ([SC])

$E: y^2 = x^3 + d(ax + b)^2$ form. The $\phi$-Selmer group lies in $K^*/K^{*3}$ with $K = \mathbb{Q}(\sqrt{d})$ (or $\mathbb{Q}^*/\mathbb{Q}^{*3}$ when $d$ is a square). Only quadratic class groups are needed, so this is fast. It is the second method in the cross-check of full 3-descent sizes.

## Independent correctness checks (sprint rule: no visible expected values)

Each check is written separately from the algorithm, in its own module:

1. **Covering identity**:
   - 3-coverings: $E(\pi(P)) \equiv 0 \bmod C$, as a polynomial identity in $\mathbb{Q}[x,y,z]$;
   - 4-coverings: the same modulo the ideal $(Q_1, Q_2)$, through a Gröbner or normal form.
2. **Invariants**: the Aronhold invariants $S, T$ of the cubic, and the pencil invariants of $(Q_1, Q_2)$ through $\det(xA - yB)$, a quartic with invariants $I, J$. Both must equal $(\lambda^4 c_4, \lambda^6 c_6)$ of E.
3. **Local solubility**: every covering is soluble over $\mathbb{R}$ and over $\mathbb{Q}_p$ for each bad $p$ and for $p = 3$ (or 2). The test is Hensel lifting, separate from the Selmer computation.
4. **Inequivalence**: distinct Selmer elements give coverings that are not equivalent; compare minimised invariants and the class in $R^*/R^{*3}$, recomputed from the covering.
5. **Size cross-checks**, two methods each:
   - $\#\mathrm{Sel}^{(3)}$ by full 3-descent vs 3-isogeny descent, where a 3-isogeny exists. The exact sequence relates the two, which gives a bound and a parity.
   - $\#\mathrm{Sel}^{(3)} = 3^{r + t_3} \cdot \#\mathrm{Sha}[3]$, with $r$ the certified rank (rank = ord, proved). The $\mathrm{Sha}[3]$ side uses the analytic Sha order, which is a cross-check only, never an input.
6. **Points**: every point found satisfies the equation of E exactly, and its preimage lies on the covering.

The oracle tables (Magma's `ThreeDescent`/`FourDescent` counts, and ranks and Sha from Cremona's tables, both black box) are generated and frozen by a harness the implementer does not import. The tests compare against them only in the harness.

## Corpus (seeded, frozen with SHA256SUMS)

| Family | Content | Purpose |
|---|---|---|
| F1 | every isogeny class of conductor < 1000 | bulk correctness, rank 0 to 2 |
| F2 | curves with $3 \mid \#\mathrm{Sha}$ (analytic), conductor < 20000 | Sel^(3) larger than E(Q)/3E(Q) |
| F3 | curves with $\mathrm{Sha}[2] \ne 0$ (571a1, 960d1, ...) | 4-descent sharpens the 2-descent bound |
| F4 | with and without a rational 3-isogeny, matched in conductor | the two 3-descent routes |
| F5 | rank 3 and 4 (5077a1, 234446a1), and large $\lvert\Delta\rvert$ | the degree-8 class groups; scale |

## Order of work

0. **A0, local power classes** in number fields (engine op; see "As built").
1. **A1, harness**: corpus, oracle tables, and the checker (items 1 to 4 and 6 above). Negative runs: break a covering on purpose and check that the checker refuses it.
2. **A2, 4-descent** on the existing 2-coverings: the quartic algebra, quadric pairs, minimisation and reduction, point search.
3. **A3, 3-isogeny descent.**
4. **A4, full 3-descent**: the flex algebra, $\mathrm{Sel}^{(3)}$, coverings, minimisation and reduction.
5. **A5, the caller switch**:
   - Magma `ThreeDescent`, `FourDescent`, `ThreeIsogenyDescent`;
   - Sage `three_selmer_rank()`;
   - rank bounds and `gens()` using 4-coverings.
   
   One PR per caller; user-visible changes go to the coordinator first.

## Risks

- **Degree-8 class groups** (full 3-descent when the flex algebra has a large field factor) may be slow. Mitigation: row H (subexponential class groups) feeds this; meanwhile the operation is metered with an estimate and refuses with a time estimate, not by guessing.
- **Minimisation at 3** for cubics, and at 2 for quadric pairs, is the delicate part of [CFS]. The checker's invariant test catches wrong minimisation (the invariants must stay minimal and equal to E's).
- **Magma 2.18 is old** (2012); where its output looks wrong, cross-check against the theory (sizes against rank and Sha) before calling our row wrong.

## As built

### A0, found while planning: local power classes in number fields

Both descents need the class of an element $\alpha \in L^*$ in $\prod_{\mathfrak{P} \mid p} L_\mathfrak{P}^*/L_\mathfrak{P}^{*m}$, for $m = 2$ (4-descent) and $m = 3$ (3-descent), at each $p \in S$. The 2-descent through the cubic algebra does this by hand, for cubic algebras only.

The engine already has maximal orders, prime decomposition, valuations and the S-unit relations (`bnf_relations`). What is missing is the structure of $(\mathcal{O}/\mathfrak{P}^k)^*$ with a discrete logarithm. Plan, from the theory in Cohen, "Advanced Topics in Computational Number Theory", ch. 4 (book; no code read):

- **$\mathfrak{P} \nmid m$:** the coordinates are $v_\mathfrak{P}(\alpha) \bmod m$ and the $m$-th power residue character of $\alpha \pi^{-v}$ in $\mathbb{F}_q^*/\mathbb{F}_q^{*m}$.
- **$\mathfrak{P} \mid m$:** a unit is an $m$-th power in $L_\mathfrak{P}$ if and only if it is one modulo $\mathfrak{P}^k$, with $k = \lfloor e\, m\, v_p(m)/(p-1) \rfloor + 1$. The coordinates are its image in $(\mathcal{O}/\mathfrak{P}^k)^* / (\cdot)^m$, through the filtration $1 + \mathfrak{P}^i$.

This becomes one engine op, `nf_local_classes(f, p, m, elements)`. It returns the coordinates and the dimensions, and the descents call it for every $p \in S$. It replaces direct local solubility tests on candidate coverings, whose number grows like $2^{\dim L(S,2)}$.

### A2 plan, from Fisher, "Some improvements to 4-descent on an elliptic curve" (ANTS VIII, 2008), §3 to §5

Let $C: Y^2 = g(X)$, where $g$ has leading coefficient $a$, and let $F = \mathbb{Q}[\theta] = \mathbb{Q}[X]/(g)$ be its flex algebra.

1. **Candidates.** The candidates are $\xi \in F(S,2)$ with $N_{F/\mathbb{Q}}(\xi) \equiv a \bmod \mathbb{Q}^{*2}$, taken modulo the image of $\mathbb{Q}(S,2)$. $S$ is 2 together with the primes dividing $a \cdot \mathrm{disc}(g)$. $F(S,2)$ comes from `bnf_relations` on the monic model $a^3 g(X/a)$; the norm condition is linear algebra over $\mathbb{F}_2$.
2. **Quadrics.** Expand $X - \theta = \xi (x_1 + x_2\theta + x_3\theta^2 + x_4\theta^3)^2$ in powers of $\theta$. The coefficients of $\theta^2$ and $\theta^3$ give the pair $(A, B)$, and $\det(AX + B)$ is $g$ up to a constant. The map to $C$ is $X = -T_1/T_2$, through $\mathrm{adj}(\mathrm{adj}(A)X + \mathrm{adj}(B))$ (§3).
3. **Local conditions at each $p \in S$ and at infinity.**
   - The coverings soluble over $\mathbb{Q}_p$ form a coset of a subgroup $W_p$: the image of $C(\mathbb{Q}_p)$ under $x \mapsto x - \theta$ in $F_p^*/\mathbb{Q}_p^* F_p^{*2}$, with coordinates from `nf_local_classes` ($m = 2$).
   - The image is computed exactly by a tree of $p$-adic discs, with no dimension formula to get wrong. On a disc $x_0 + p^k \mathbb{Z}_p$ the class of $x - \theta$ is constant once $k e_\mathfrak{P} \ge v_\mathfrak{P}(x_0 - \theta) + 2 v_\mathfrak{P}(2) + 1$ for every $\mathfrak{P} \mid p$. Then $g(x)$ has a constant square class as well, since $g(x)/g(x_0)$ is a norm of a square, so one test at $x_0$ decides whether the whole disc lies on $C$.
   - Near a $p$-adic root $\theta_i$ of $g$ (a degree-1 prime), $g(x) = (x - \theta_i) h(x)$ forces the class at that component to be the class of $g'(\theta_i)$. That ends the descent into the disc.
   - The discs at infinity use $t = 1/x$ and the element $a - t\theta'$. Their centre $t = 0$ is a point exactly when $a \in \mathbb{Q}_p^{*2}$.
   - The descent has a depth cap. Reaching it is an error, never an answer.
   - The op returns true valuations as well as the classes, so that the constancy test can be applied.
4. **Count check (no rational 2-torsion).** In $E[2](\mathbb{Q}) \to S^{(2)} \to S^{(4)} \to S^{(2)}$ the map $\iota_*$ is injective. So a nonempty fiber above $C$ has exactly $\#S^{(2)}(E)$ elements. Any other size is an internal error, never an answer.
5. **Equivalence** (§5; what the harness found on 57b1): the map from quadric intersections to $F^*/\mathbb{Q}^* F^{*2}$ is injective only modulo $\langle \xi_2 \rangle$, the class of $C$. So two Selmer elements can give coverings that are equivalent as coverings of $E$. Our output lists one covering per class, and the harness compares class counts.
6. **Minimisation and reduction** of the quadric pair: Cremona, Fisher and Stoll (arXiv 0908.1741), §5 and §6.
7. **Points.** Search on the reduced pair, map to $C$ and then to $E$, and check each point exactly.

### A2, as built so far (Dec 22)

- `lib/_sage_ec_four.py`: `four_descent(g)` returns the classes and quadric pairs. It also has `covering_map` (Fisher §3, through the adjugate pencil), `search_points` (naive, on the unreduced pair) and `point_to_E` (each point checked on E).
- **Conventions found by testing:**
  - With $Q_2, Q_3$ the coefficients of $\theta'^2$ and $\theta'^3$ in $\xi z^2$ (monic model $h$, $T^3$ coefficient $b$), $\det(Q_3 T + bQ_3 - Q_2) = h(T)$. The pair is therefore $(aQ_3,\ bQ_3 - Q_2)$, and every pair is checked to satisfy $\det(AX + B) = c \cdot g(X)$.
  - In the $x$-chart of the local image, $\beta = a$.
- **Checks against Magma** (`FourDescent` counts on 4 quartics from 37a1, 571a1 and 681b1): all equal. On 571a1, no nontrivial 2-covering lifts, which proves rank 0 where 2-descent gives 2.
- **Missing:**
  - reducible flex algebras;
  - the count check;
  - minimisation and reduction (CFS §4.3, §4.4 and §6.4). Without them a nontrivial $\xi$ gives levels like $2 \cdot 10^{17}$ and coefficients like $10^{10}$, which makes the point search useless there.
