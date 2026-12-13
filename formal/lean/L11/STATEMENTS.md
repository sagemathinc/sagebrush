# L11 proposed statements — exact LU row permutations

Master pin: `9c7a18506a5593d672532444863ac3247b49abe8`, resolved using `gh api repos/sagemathinc/sagebrush/commits/master` immediately before this packet. Raw response retained. The targets are the next ready survey item after L10: actual `engine/nd/src/lu.rs::swap_rows` and `laswp`, unmodified modules included by path.

Statement review: CLEAR before proof authoring. The reviewed clarifications are included below.

## Data and exact specification

Pivot entries are zero-based row indices relative to each column start, not a one-based or k0-relative convention.

Values are the backend's F64 data, moved without floating-point operations; equality means exact data equality, not a real-number approximation. Let $N$ be the input slice length and $W$ the supported usize maximum (32 or 64 bits). Slice length is bounded by W. Define a transparent mathematical transposition on a list $v$ by setting index x to the old value at y and then index y to the old value at x. All accesses in the successful contracts below are in range. Ordered composition means increasing iteration index, using the output of the preceding transposition.

## swap_rows

For arbitrary usize lda, cols, i and p:

1. If i=p, the extracted function succeeds and returns the input slice exactly, without any span or indexing premise.
2. If cols=0, it succeeds and returns the input exactly, with no row/stride premise.
3. Otherwise, assume for every natural j<cols that i+j*lda<N and p+j*lda<N. The actual extracted function succeeds, preserves length, and returns exactly the ordered composition, j=0 through cols-1, of transpositions (i+j*lda,p+j*lda). These bounds also establish that all checked multiplication/addition and range increments fit usize. No lda>0 premise is imposed: repeated addresses when lda=0 follow their actual ordered composition.
4. The exact composition is a permutation of the original data and preserves every position not in those pairs. As a matrix corollary, if i,p<lda, distinct columns have disjoint pairs; row i and p are exchanged in every selected column and padding/other positions are unchanged. All values, including NaNs, infinities and signed zeros, are copied without arithmetic.

## laswp

For arbitrary usize lda, cols, k0, k1 and pivot slice ipiv, let K be the natural interval [k0,k1), empty when k0>=k1.

5. If cols=0 the extracted function succeeds and returns the input exactly, without inspecting pivots or forming a suffix.
6. In the general contract assume j*lda<=N for every j<cols, and, for every j<cols and k in K, k<ipiv.length, k<N-j*lda and ipiv[k]<N-j*lda. The extracted function succeeds, preserves length and returns this exact mathematical composition: for each j in increasing order, retain the prefix of length j*lda and replace the suffix by the ordered transpositions (k,ipiv[k]), k in K. This is equivalent to swapping the full-list positions (j*lda+k,j*lda+ipiv[k]) in that same column-major execution order. No primality, pivot provenance or numeric validity premise is used.
7. It is a permutation and preserves every position not in the listed pairs. Under k,ipiv[k]<lda for every k in K, different columns are disjoint, so column-major execution equals applying each pivot row interchange to all columns in pivot order. Pivot order is not reversed.
8. Empty K gives identity, provided the suffix offsets still fit. Unlike swap_rows' equal-row branch, laswp forms the suffix before entering its inner loop: no unconditional success claim is made for invalid suffix offsets when cols>0. The general conditions deliberately allow cols=0, lda=0, k0>k1, repeated pivots, self swaps and non-injective/overlapping columns where the code permits them.

## Scope and acceptance

The exact ordered list action and checked indexing of the actual extracted bodies are the primary theorems. Pure list permutation/frame/column-order lemmas are separate transparent consequences. Caller relationships in getf2/getf2b/getrf_rec/getrs will be inventoried as audited links, not proofs of LU, pivot choice, triangular solves or floating-point arithmetic. No Rust source change, opaque model, proof hole or extra axiom is permitted. Same pinned Charon/Aeneas/Lean/Mathlib stack as accepted packets; plain lake build, standard axioms only, fresh byte-identical generation, source binding, native diagnostics, frozen SHA256SUMS, independent rebuild, and own spot VM deletion.

## Extraction type boundary observed during proof

The generated name F64 is an implicit arbitrary type parameter, rather than a concrete numeric float model. The implementation uses only data movement. All implementation proofs quantify over arbitrary element types; BitVec 64 is one admissible instantiation. The exact formal result is a permutation of data in the extracted representation. No theorem of Rust/IEEE-754 layout or numeric float semantics is claimed. The native diagnostics separately check actual Rust bit patterns, including NaN payloads and signed zeros. See TRUSTED_DEFINITIONS.md and logs/type-binding.log.
