# Provenance

## Read
- Donald E. Knuth, *Dancing Links*, arXiv cs/0011047v1 (2000), the whole paper. Used: "Solving an exact cover problem" (algorithm X), "The dance steps" (cover, uncover, the smallest column, the leftmost one in a tie), "Applications to tetrasticks" (secondary columns, and the conversion to a plain problem), "Applications to queens" (the rows, the organ pipe order, the table). The code was written from the description; the program `dance.w` that the paper mentions was not read.
- Published values used in the tests, from the same paper:
  - the matrix (3) and its solution, rows 1, 4 and 5;
  - Scott's problem (twelve pentominoes on the chessboard without its centre): 1568 rows, and with the X at 23, 24 and 33 (P not turned over) 19, 20 and 26 solutions in 10,421, 12,900 and 14,045 nodes;
  - 6 x 10 pentominoes: 2339 solutions, which the paper credits to C. B. and J. Haselgrove, Eureka 23 (1960), not read;
  - N queens for N = 6, 8, 10, 12: nodes and R-nodes.
- OEIS, read on the entries' pages: A002860 (Latin squares), A004003 (domino tilings of a 2n x 2n square), A000110 (Bell numbers).

## Not read
- Donald E. Knuth, *The Art of Computer Programming*, volume 4B (2022), section 7.2.2.1. Named in the queue entry; nothing here rests on it.

## Our own
The cursor and its check, the pages, the treatment of equal options in counts, the linear-time grouping of equal options, the memory bound, and the proofs in SPEC.md. That a replay can follow the list sizes with a priority structure, because it never undoes anything, was pointed out in review; the code (a plain tournament tree) and its tests were written for this pack. The hash is FNV-1a with its 64-bit constants, from G. Fowler, L. Noll, K. Vo, D. Eastlake, T. Hansen, *The FNV Non-Cryptographic Hash Algorithm*, RFC 9923 (2026), section 2 for the method and the program text in section 8 for the two numbers (FNV64prime, FNV64basis; nothing else was taken from it). It is taken here over 32-bit words instead of octets, so its values are not those of the RFC; no property of it is relied on except that different problems usually differ.

## Fixed numbers in the tests
`tests/published.rs`: the published values above. `tests/fixed.rs`: worked out by `check/fixed.py` from SPEC.md, with plain lists and Python integers and without the pack; a few by hand, as the comments there say. Two numbers in `tests/published.rs` are this pack's own: 14,460 nodes for the other form of the P, and one node more than the paper for our root.

## Black box
Sage 10.9, `dlx_solver`: outputs on seven tiny inputs (SPEC.md section 8), counts and timings on five families (RESULTS.md). No source, docstring or help text of it was opened.

## Dependencies
None besides the Rust standard library.

## Changed when it was brought in
`Problem::solutions_as_found` (src/search.rs): the same pages with each solution in the order of the search, not sorted. Its test is tests/as_found.rs.
