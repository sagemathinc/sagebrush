# Sources
Author: a language model (Claude), whose training data may include published programs. No source code of a MIP solver was opened. No text was copied.

- **[AKM]** T. Achterberg, T. Koch, A. Martin, Branching rules revisited, ZIB-Report 04-13 (2004), the preprint of Oper. Res. Lett. 33 (2005) 42-54; opus4.kobv.de/opus4-zib. Read: sections 1, 2, parts of 3.
- **[A]** T. Achterberg, Constraint Integer Programming, dissertation, TU Berlin 2007; opus4.kobv.de/opus4-zib. Read in parts: 5.1 (score function), 5.7, 6.1 to 6.3, 7.1, 7.7, 8.8.
- **[NS]** A. Neumaier, O. Shcherbina, Safe bounds in linear and mixed-integer linear programming, preprint 2002 at optimization-online.org (Math. Programming 99 (2004) 283-296). Read: sections 3 and 4, (5) to (14).
- **[CGS]** K. K. H. Cheung, A. Gleixner, D. E. Steffy, Verifying integer programming results, arXiv 1611.08832. Read: sections 1 to 4.
- **[M]** G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003), issue 14, section 3: `Rng` in the tests, taken over from nu.lp-dual-simplex.
- Not opened: Land and Doig 1960, and Linderoth and Savelsbergh 1999 (no free copy found). What the entry takes from them is used as [A] and [AKM] describe it.

# Function by function
"Own" means a choice or derivation made here.

| Code | Follows |
|---|---|
| `src/exact.rs` | byte for byte the file of nu.lp-dual-simplex; its sources (Shewchuk 1997; Ogita, Rump, Oishi 2005) are in that pack's PROVENANCE.md and in the file |
| bound.rs `Eval::lower` | [NS] (6) to (14); exact sums instead of directed rounding: own |
| bound.rs `Grid` | rounding up an inequality with integer coefficients: [CGS] section 3; common multiples by Euclid's algorithm |
| bound.rs `snap`, `balance`, `interior`; search.rs `safe`, `high` | own |
| search.rs `run` | branch and bound: [AKM] algorithm 1; plunging and its end at a quarter of the gap: [A] 6.3; length limit: own |
| search.rs `split`, child first taken | Martin's rule: [A] 6.1 |
| search.rs `choose`, `gain`, `learn` | [AKM] 2.2, 2.6, algorithm 3, look-ahead 8 is one of the values compared in its section 3; the product score with 1e-6: [A] (5.2); the budget: [A] 5.7, as a fixed switch instead of a gradual one |
| search.rs `fix` | [A] 8.8 |
| search.rs `complete`, `round_off`, `any_split`, `scale`, the gap test, the estimates of noise and of the LP's error, memory count | own |
| the tree as a certificate | a dual vector as proof of an LP bound or of infeasibility: [CGS] section 2; leaves that together cover all cases, so that only the LP results at the leaves count: section 4. Our format keeps the tree, which section 4 flattens |
| `check/src/lib.rs` | own; the identity is [NS] (9) |
| `check/fixed.py` | own: enumeration, with vertices in fractions |
| `tests/fixed.rs` `published_examples` | problems and answers of examples 1 to 3 of [CGS] (sections 2, 3, 4) |
| `check/mipio.py` `mps` | the MPS format as in the MIPLIB files |

# Test data and black boxes
MIPLIB 3 problems from miplib2010.zib.de and miplib.zib.de, downloaded by `check/miplib.py`, not in the pack; optimal values as in the entry and the comments of the files. The affine-space covering problems in `tests/known.rs` are the lines of AG(d, 3); the optima for d = 1, 2 are found by enumeration in the test, and d = 3 has the optimum 18 of stein27, which we could confirm with HiGHS on the MIPLIB file (118 rows; ours are 117). HiGHS was run through scipy.optimize.milp (SciPy 1.18.1) as a black box.
