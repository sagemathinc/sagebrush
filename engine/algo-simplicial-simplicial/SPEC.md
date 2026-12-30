# k.simplicial: finite simplicial complexes and their homology

A Rust library crate, `std` only. Input: a list of facets. Output: faces, boundary maps, homology over Z and Z/p, and new complexes (join, cone, suspension, product, link, star, collapse).

## 1. Definitions and conventions

- **Vertex**: a `u32`. The order of vertices is the numeric order; it fixes every orientation below. There is no separate vertex set: the vertices of a complex are the 0-faces.
- **Complex** K: a finite set of finite sets of vertices closed under taking subsets. Its **facets** are its maximal faces; K is stored as its facets, each sorted increasingly, the list sorted lexicographically. Two complexes are equal exactly when these lists are equal.
- **Void and irrelevant complexes are different.** The *void* complex has no face at all: `facets() == []`, `dim() == None`. The *irrelevant* complex {∅} has the empty face only: `facets() == [[]]`, `dim() == Some(-1)`. `from_facets([])` is void, `from_facets([[]])` is irrelevant.
- **Input facets** may come in any order, repeat, or lie in one another: the complex generated is what counts, so the non-maximal ones are absorbed. A vertex repeated inside one facet is an error (`RepeatedVertex`), not silently a set.
- **f-vector**: `[f_-1, f_0, ..., f_d]`, f_i the number of i-faces; `f_-1 = 1` for every complex but the void one, whose f-vector is `[]`.
- **k-faces** are listed in lexicographic order. This is the basis of C_k.
- **Boundary**: for σ = [v_0 < ... < v_k], ∂σ = Σ_i (-1)^i [v_0..v_i omitted..v_k] (Hatcher, section 2.1). The matrix of ∂_k has one row per (k-1)-face and one column per k-face.
- **Ordinary homology**: C_k for k >= 0 and ∂_0 = 0. **Reduced homology**: the same with C_-1 = Z spanned by the empty face, ∂_0 [v] = [∅]. For the void complex C_-1 = 0 also.
  - void: every group is 0, both kinds. {∅}: ordinary all 0; reduced H_-1 = Z.
  - K with a vertex: reduced H_-1 = 0, and the ordinary H_0 has rank one more than the reduced.
- **Groups**: `Group { rank, torsion }` is Z^rank ⊕ Z/t_1 ⊕ ... ⊕ Z/t_s with 1 < t_1 | t_2 | ... | t_s: the invariant factors, unique. Over Z/p: `rank` is the dimension and `torsion` is empty.
- **p must be prime**: 0, 1 and composite p give `NotPrime`; Z/p with p composite is not a field and "dimension" has no meaning there. Every prime below 2^64 is accepted.
- **Euler characteristic**: Σ_{k>=0} (-1)^k f_k. Reduced: that minus f_-1. Both 0 for the void complex.
- **Join** K * L: faces σ ∪ τ. The vertex sets must be disjoint, else `VertexClash`; `relabel` makes them so. {∅} is the unit; void * L is void.
- **Cone** apex * K, **suspension** {a},{b} * K: joins with one point and with two. New vertices must be new. Hence cone(void) = void, cone({∅}) = a point, suspension({∅}) = two points.
- **Product** K x L: the staircase triangulation of |K| x |L|. Vertices are pairs; the label of (a, b) is its position in the lexicographic list of vertices(K) x vertices(L), which is returned. Facets are the maximal chains (one coordinate moves one step at a time) in σ x τ, for facets σ, τ. If one factor is void the product is void; else if one is {∅} the product is {∅}.
- **Link** of σ: {τ : τ ∩ σ = ∅, τ ∪ σ ∈ K}. **Closed star**: {τ : τ ∪ σ ∈ K}. If σ is not a face of K no τ qualifies, so both are void. The link and star of ∅ are K.
- **Collapse**: a pair (σ, τ), σ ≠ ∅, τ the only face properly containing σ, is removed; repeated until there is none. The pairs are returned in order. The empty face is never used, so a point stays a point. The result depends on the order (fixed: section 3) and is not claimed to be the smallest reachable.

### Where other systems differ (outputs seen from Sage 10.9 and Magma 2.18)
| | here | Sage | Magma |
|---|---|---|---|
| no facets | void | `SimplicialComplex([]) == SimplicialComplex([[]])`, both {∅} | not asked |
| H_-1 of {∅}, reduced | Z | `{}`: not shown | not asked |
| default homology | a required argument | reduced, degrees 0..d | reduced, degrees listed d down to -1 |
| facet [0,0,1] | error | accepted as the "facet" (0,0,1) | a set |
| link of a non-face | void | {∅} | not asked |
| boundary signs | (-1)^i, vertices in numeric order | the same | seen to be the same formula, for its own order of the vertices: numeric for {1,2,3} and {1,2},{1,3},{1,4}, but as if 2 < 0 < 1 for {0,1,2}; its own order of faces |

networkx has no simplicial homology.

## 2. API

```
Limits { max_faces: u64, max_words: u64 }          Limits::default(): 5_000_000 faces, 2^27 words (1 GiB)
Ctx::new(Limits, &mut dyn FnMut() -> bool)         the callback returns true to stop
Complex::from_facets(&[Vec<u32>], &mut Ctx)
K.facets() K.dim() K.is_void() K.contains(&[u32])? K.vertices(ctx)?
K.faces(k, ctx)? K.f_vector(ctx)? K.euler(reduced, ctx)? K.boundary(k, reduced, ctx)? -> SparseMatrix
K.homology(Coeff::Z | Coeff::Fp(p), reduced, ctx)? -> Homology { lowest, groups }
join cone suspension product relabel link star collapse
is_prime(u64) -> bool    ctx.peak_words() -> u64: the most charged at one time    ctx.longest_gap() -> u64
Nat: a nonnegative integer of any size (From<u64>, Ord, to_u64, is_zero, is_one, words, Display in decimal)
```
`Homology.groups[i]` is H_(lowest+i), up to degree d; `lowest` is -1 when reduced, else 0. `group(k)` is the zero group outside that range. For the void complex and for the ordinary homology of {∅}, `groups` is empty.
`boundary(k)`: k may be any `i32`; outside the range the matrix has the right, possibly zero, shape. An argument simplex for `contains`, `link` and `star` may be unsorted; a repeated vertex is an error.

`product` returns the complex and the list of pairs its labels 0, 1, .. stand for. `relabel` takes pairs (old, new): exactly one for each vertex; pairs for other old names are ignored. `collapse` returns the complex and the pairs (σ, τ). A `Ctx` can serve many calls; each starts its memory account at zero.

**Errors**: `RepeatedVertex(v)`, `NotPrime(p)`, `VertexClash(v)`, `MissingLabel(v)`, `NotInjective(v)`, `TooManyFaces { limit }`, `MemoryLimit { limit }`, `TooLarge` (a count over 2^32 - 1, or not addressable), `OutOfMemory` (the allocator refused), `Cancelled`. Nothing is modified on an error: all arguments are shared references.

**Limits.** `max_faces` bounds what an operation lists or makes:
- `f_vector`, `euler`, `homology`, `collapse`: all nonempty faces.
- `faces(k)`, 0 <= k <= d: the faces of dimension k and more. `boundary(k)`, 0 <= k <= d + 1: those of dimension k - 1 and more (0 and more for k = 0). For k outside these ranges nothing is listed and `max_faces` is not looked at.
- Whenever faces are listed by one of the above, it is also refused if one facet alone, with s vertices, has 2^s - 1 > `max_faces` nonempty faces, even if k is so large that fewer would be listed. That comes first, before allocating: a 60-vertex facet costs nothing.
- `join`, `cone`, `suspension`, `product`: the facets of the result (they never list faces). One exception: a `product` with a factor that is void or {∅} is void or {∅} at once, and `max_faces` is not looked at.
- `from_facets`, `vertices`, `contains`, `relabel`, `link`, `star` do not look at `max_faces`; their results are no larger than their input.

Faces are listed dimension by dimension from the top, and the count is compared with the limit after each; before that, the candidates (section 3.1) are bounded by the memory limit. `max_words` bounds the working memory, in 8-byte words, charged before each allocation; the arguments are not counted, results are.

**Cancellation**: the callback is called at the start of every operation and then about every 2^16 elementary steps; a `true` ends the call with `Cancelled`. A step is one vertex, matrix entry, face or list item read or written (more for a search or a division), also inside comparisons of long facets. `ctx.longest_gap()` gives the most steps counted between two calls; the tests hold it to 2^17 for every operation, with facets of up to 2^18 vertices. Not divided further: a sort of 2^11 numbers (counted as 2^15 steps), one operation on two big numbers, building the heap of section 3.2 from its list of rows, freeing memory, and one pass over the list of facets for each of: the largest dimension, the kept facets after absorption. `longest_gap()` does not count the last three, nor the building of the heap (the filling of its list is counted). Freeing memory takes longest: with the default limits, on a busy machine, up to 0.22 s was seen between two calls (homology of 1.5 million disjoint edges), and up to 0.38 s from the last call to the return (3 million points absorbed by 1.5 million edges). Larger limits allow longer.

**Independence of the machine.** No hashing, no randomness, no clock: the same input gives the same output everywhere. The crate builds for 32-bit wasm; counts are checked against 2^32 and against the address space.

## 3. Algorithms and proofs

**Why a crate.** The entry's stated home is a Python module over the engine's integer and mod-p matrices. A Rust crate was preferred, and it uses `std` only. The engine's Smith form (`arith::smith::smith_form`) computes transforms that are not needed here; its invariants-only route takes square nonsingular input; both stop by unwinding, not by an error value, and allocate through their own account. What homology needs after the sparse reduction is small, so section 3.4 to 3.6 is a self-contained version of it. If the engine later exposes "rank and invariant factors" with this pack's limits and errors, `smith.rs` and `nat.rs` can be replaced by it.

**3.1 Faces.** From the largest dimension down. The k-faces are the k-dimensional facets and the boundaries of the (k+1)-faces; or, all subsets of size k+1 of the facets. Whichever makes fewer candidates is used; they are sorted and repetitions dropped.

**3.2 Unit pivots.** ∂_k is held by sparse columns. While some entry (r, b) is 1 or -1, multiples of column b are subtracted from the others to clear row r; row r and column b are then set aside. Rows with few entries come first, and in the row the shortest column. This is the matrix form of cancelling a pair of cells (discrete Morse theory; an elimination of this kind for homology is in Dumas et al., section 3).
*Claim.* If t pivots were used and M is what is left, then ∂_k is equivalent over Z to I_t ⊕ M. *Proof.* Column operations by integer multiples are unimodular. After clearing row r with a unit at (r, b), integer multiples of row r clear column b, and since row r is zero elsewhere this changes nothing else. Induct.
Entries are `i64` of absolute value at most 2^62. A pivot that would make a larger one is not used (then); the matrix is unchanged and correct at that point.

**3.3 Columns that need not be built.** Maps are taken from the top dimension down. Let R be the pivot rows of ∂_{k+1}, B its pivot columns.
*Claim.* Dropping the columns R of ∂_k changes neither its rank nor its nontrivial invariant factors. *Proof.* P = ∂_{k+1}[R, B] has determinant ±1: ordered by pivots, the column operations of 3.2 (among pivot columns, each only from earlier pivots) make it triangular with units on the diagonal. From ∂_k ∂_{k+1} = 0, restricted to the columns B: ∂_k[:, R] P + ∂_k[:, R'] ∂_{k+1}[R', B] = 0, R' the other rows. So ∂_k[:, R] = -∂_k[:, R'] ∂_{k+1}[R', B] P^-1: the columns R are integer combinations of the others, and integer column operations make them 0. (∂_{k+1} may itself have had columns dropped: the identity only uses columns that are there.)

**3.4 Rank of the rest**, proved. The rest falls into blocks: rows are connected when a column has entries in both (union-find). Up to the order of rows and columns it is the block sum of these, so its rank is the sum of theirs, and 3.4 to 3.6 treat each block M by itself, dense; the primes are computed once, for the largest bound. By Hadamard's inequality every minor is at most H = 2^b, b computed from the row norms, or the column norms if better, always rounded up. The s = floor(b/61) + 1 largest primes below 2^62 are used; a search that came down to 2^61 would end with `TooLarge`. So all exceed 2^61, and their product exceeds 2^(b+1) >= 2H. The rank r over Q is at least the rank modulo each prime. If all of those were below r, every one of the primes would divide a nonzero r x r minor, which is then larger than H: impossible. So r is the largest rank found, and the search stops early only at min(rows, columns).
Primality: strong pseudoprime tests to the 12 prime bases up to 37. The least composite passing them exceeds 3.18 * 10^23 (Sorenson and Webster, Theorem 1.1), so for 64-bit numbers this is a proof.
Arithmetic modulo an odd n < 2^64 is Montgomery's, R = 2^64 (Handbook of Applied Cryptography, Fact 14.29). Here n' = n^-1 mod R, without the minus sign of the book: for 0 <= T < n R and U = T n' mod R, T - U n is divisible by R and (T - U n) / R, which is T R^-1 modulo n, lies strictly between -n and n; n is added if it is negative. n' comes from x -> x (2 - n x): if n x = 1 + e then n x (2 - n x) = 1 - e^2, so the number of correct low bits doubles, from 3 (x = n, as n^2 = 1 mod 8), and five steps give more than 64.

**3.5 A multiple of the torsion.** The pivot rows and columns modulo the best prime give an r x r minor D, not 0 modulo that prime. |D| <= H, so D follows from its residues modulo the s primes by the Chinese remainder theorem, solved in mixed radix (Garner's algorithm; Handbook of Applied Cryptography, Algorithm 14.71): D = v_0 + p_0 (v_1 + p_1 (v_2 + ...)), each v_i found modulo p_i from the ones before. The product t_1 ... t_r of the invariant factors is the gcd of all r x r minors (Dumas et al., section 4), so it divides D.

**3.6 Invariant factors.** M is brought to diagonal form modulo m = |D|: rows and columns are reduced by a pivot g = gcd(entry, m) until it divides everything left. Over Z/m the diagonal determines the ideals (gcd(t_i, m)); for i <= r, t_i divides m, so gcd(t_i, m) = t_i. In detail: over Z/m, M is equivalent to diag(t_1, .., t_r, 0, ..). The elimination's operations are row and column operations over Z/m, and scaling the pivot row by the cofactor s of g is not a unit operation when s is not a unit; the code never scales the row: it subtracts (y/g) s times the pivot row from a row whose first entry is y, which leaves y - (y/g) s x = y - (y/g) g = y mod g, x the pivot entry (the pivot entry itself is left as it is, and stands for g, since x and g generate the same ideal). The ideals generated by the i x i minors are the same for equivalent matrices, and on a diagonal with g_1 | g_2 | ... they are generated by g_1 ... g_i; by the structure theorem for modules over the quotient Z/m of Z, the cokernel determines the g_i as divisors of m. If only zeros are left the remaining factors are m itself.
The numbers: `u64` for m < 2^63, else `Nat`, whose division is the schoolbook one in base B = 2^64 (Knuth's Algorithm D; Handbook of Applied Cryptography, Algorithm 14.20 with Notes 14.22 and 14.23). A quotient digit q is estimated from above by the leading two digits of the remainder u over the leading digit of the divisor v (n digits, top bit set), and lowered while q (v_1 B + v_2) exceeds the leading three digits of u, which only happens while q v > u. When it stops, u - q v > -q B^(n-2) > -B^(n-1) >= -v, so q is at most 1 too large, and then v is added back once.

*Blocks together.* The cokernel of a block sum is the sum of the cokernels, so the factors of all blocks give ⊕ Z/a_i, whose invariant factors are wanted. They are kept as a chain from the largest down. A new x passes down the chain: at c, Z/c ⊕ Z/x ≅ Z/lcm(c, x) ⊕ Z/gcd(c, x) (Chinese remainder theorem, prime by prime), so c becomes the lcm and x the gcd. The chain stays one: the next c' divides c, so lcm(c', gcd(c, x)) divides lcm(c, x). Equal values are kept once with their number.

**3.7 Collapses.** σ ≠ ∅ has exactly one proper coface iff it has exactly one coface τ one dimension up: if that τ had a coface ρ = τ ∪ {v}, then σ ∪ {v} would be a second one. For each face the number of cofaces one dimension up and the exclusive or of their numbers are kept; with count 1 the latter is τ. First-in first-out queue, started with the free faces of the highest dimension first, in lexicographic order. When a pair (σ, τ) goes, the faces whose count becomes 1 join the queue in this order: the facets of τ, the one without its first vertex first, then without its second, and so on; then the facets of σ in the same way. A removal can only lower counts, so each face enters once.

**3.8 Homology.** With r_k = rank ∂_k: H_k has rank f_k - r_k - r_{k+1} and torsion the invariant factors above 1 of ∂_{k+1} (Dumas et al., section 1, with the proof). Over Z/p: the same with ranks modulo p; the reduction 3.2 and 3.3 is over Z with unit pivots, so it holds modulo p. ∂_0 to the empty face is onto, rank 1.

**3.9 The operations.**
- *Join*: σ ∪ τ determines σ and τ (disjoint vertices), and inclusion is componentwise, so the facets are the unions of facets.
- *Product*: the faces are the chains in the product order whose projections are faces. A maximal such chain has projections σ, τ that are facets, and moves one step in one coordinate at a time: C(|σ| + |τ| - 2, |σ| - 1) of them for each pair. That this triangulates |K| x |L| is not proved here: Hatcher, section 3.B, "The Simplicial Cross Product" (the simplices of Δ^m x Δ^n by the edge paths in a grid, and the product of two complexes), who refers to Eilenberg and Steenrod, p. 68. Tested: homology of RP^2 x RP^2 against Künneth, and Euler characteristics.
- *Link, star*: with F over the facets containing σ, the F \ σ, respectively the F; F \ σ ⊂ G \ σ implies F ⊂ G, so all are maximal.

**Cost.** n faces of dimension at most d, m facets. Faces: O(d n' log n') comparisons for n' <= (d+2) n candidates. `from_facets`: O(size log size), plus, when facets have different sizes, a comparison with the larger facets at each one's rarest vertex: up to m^2 comparisons in the worst case, each up to the larger facet's length. The reduction 3.2 has no better bound than cubic in the number of faces, with fill-in; in practice it is nearly linear on the examples we timed. It is quadratic when an edge lies in very many triangles that have no free edge, as in a disc whose boundary is wound n times round a triangle. For each block of the rest, r x c with b as above: up to 2 (b/61 + 1) eliminations of r c min(r, c) steps modulo word primes, and one elimination modulo m, each step of which takes about L^2 word operations when m has L words. Merging the factors of the blocks takes a pass over the distinct values so far for each factor. A complex can be built whose rest has a large connected block: then time grows, the memory limit and the cancel callback hold.

## 4. Proved, and only tested
- Proved, given correct arithmetic: 3.2 to 3.8, so homology over Z and Z/p is exact, not probabilistic.
- Tested only: the code against these proofs, and that the staircase product triangulates the product (cited, 3.9).
- `max_words` accounts for vectors by their length and 4 words each. Not counted: a few vectors of at most 64 entries, and temporaries of single big numbers.

## 5. The check
`check/check.py` (Python, standard library, shares nothing with `src/`) rebuilds everything from sets of tuples. A claimed homology over Z is accepted when: the ranks are those found modulo two or more random 61-bit primes (a nonzero minor proves "at least"; "at most" fails with probability below 2^-40); the top group is claimed free (it consists of cycles only, a subgroup of a free group); and the torsion in every other degree agrees, at every prime dividing the gcd G of some maximal minors, with an elimination over Z modulo a power of that prime. Every invariant factor divides G, so no prime is missed. When G has a large part that is not factored, the result is reported separately as checked only for the primes below 100. Homology over Z/p is recomputed by elimination modulo p and tied to that over Z by the universal coefficient theorem. The checker must refuse broken results: 23 homology claims by hand; from right answers for 65 complexes, reduced and ordinary, every one of a list of changes in every degree (rank up or down, a factor added, removed, repeated or changed, torsion moved to a neighbouring degree, a group too many or too few); and 13 broken products, collapses and boundary matrices.

## 6. Left out
Relative homology, cohomology and cup products, generators and induced maps, persistent homology, a search for optimal Morse matchings, isomorphism tests, a library of named complexes, coefficients Z/n with n composite and larger finite fields (their homology follows from that over Z by universal coefficients), Q (the ranks over Z).
