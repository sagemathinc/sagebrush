# Sources

- Python documentation, *difflib: Helpers for computing deltas* (3.15 pages, https://docs.python.org/3/library/difflib.html): the tie rule of
  `find_longest_match`, junk and autojunk, `get_matching_blocks`, `get_opcodes`, ratios, `get_close_matches`. Its examples are tests.
- CPython 3.14.10, `Lib/difflib.py`, class `SequenceMatcher` and `get_close_matches`. These functions of `src/lib.rs` are
  adapted from Lib/difflib.py, CPython 3.14.10:

  | function | from | what follows it |
  |---|---|---|
  | `opcodes_of` | `get_opcodes` | every step |
  | `SequenceMatcher::grouped_opcodes` | `get_grouped_opcodes` | every step |
  | `Second::blocks` | `get_matching_blocks` | the stack of ranges, the conditions for pushing, the sort, the merge, the sentinel; new: the parent's core as a bound |
  | `Second::longest` | second half of `find_longest_match` | the four extension loops and their order |
  | `Second::core_by_pairs` | first half of `find_longest_match` | the row recurrence over the occurrences of a symbol; new: a flat array, a budget, an early stop |
  | `Second::new` | `__chain_b` | junk first, then the popularity rule |
  | `get_close_matches` | `get_close_matches` | the filter by three ratios and its order, and the tie order |
  | `quotient` (so `ratio`, `real_quick_ratio`) | `_calculate_ratio` | the documented formula `2M/T`, and `1.0` if `T = 0` |

  In `check/src/lib.rs`, the extension loops of `longest_by_definition` apply the four extension rules in the order of
  `find_longest_match`, as SPEC.md prescribes it; the search before them is a different, cubic one.

  No text was copied. The search in suffix arrays (`core_by_suffixes`), the tables of classes and `common` are different
  methods. Licence: PSF License Version 2; the whole text and a summary of the changes are in LICENSE-PSF.txt, and `PSF-2.0` is in
  both Cargo.toml files. The text agrees character for character with LICENSE.txt of CPython 3.14.10. NOTICE.md needs an entry at the merge:
  its wording is in MERGE.md.
- J. W. Ratcliff, D. E. Metzener, *Pattern Matching: The Gestalt Approach*, Dr. Dobb's Journal, July 1988, section "How the Algorithm Works"
  (archived copy of the magazine's page): the recursion with a stack and the score `2M/T`. The Pennsylvania example is a test.
- G. Nong, S. Zhang, W. H. Chan, *Two Efficient Algorithms for Linear Time Suffix Array Construction*, IEEE Transactions on Computers
  60(10), 2011, 1471-1484, Section 3 (Definitions 3.1 to 3.4, algorithms A3.3 and A3.4): `src/suffix.rs`, `suffix_array`.
- T. Kasai, G. Lee, H. Arimura, S. Arikawa, K. Park, *Linear-Time Longest-Common-Prefix Computation in Suffix Arrays and Its Applications*,
  CPM 2001, LNCS 2089, 181-192, Section 3.2 (Theorems 1 and 2, algorithm GetHeight): `src/suffix.rs`, `longest_common`. The cut at separators
  keeps Theorem 1: the distance to the next separator also falls by one per position.
- The argument in SPEC.md that the suffix array gives the same core, and the stop at the parent's core size, are our own.
- The suffix automaton in `check/` is the standard online construction. It was written without opening a paper; it is used only as a second
  method in a test, and an error in it would show as a disagreement.

Not opened: Gusfield's book, which the queue entry names for the independent check.

# Black box
CPython 3.14.10 `difflib` was run by `check/blackbox.py` (identity of results), `check/timing.py` (time) and `check/fixed.py`
(it writes the expected values of `tests/fixed.rs`).
