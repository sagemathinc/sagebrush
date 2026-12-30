# al.s-difflib: longest-block matching compatible with Python's `difflib.SequenceMatcher`

## What is computed

Symbols are `u32` ids; equal ids are equal elements. `a` and `b` are sequences of symbols, `junk` is a list of symbols (order and
repetition don't matter), `autojunk` is a flag. The reference is CPython 3.14 `Lib/difflib.py` (the behaviour is the same in 3.13).

**Kinds of symbols.** Decided by `b` only.
- *junk*: listed in `junk`.
- *popular*: `autojunk` is set, `|b| >= 200`, the symbol is not junk, and it occurs more than `floor(|b|/100) + 1` times in `b`.
- *indexed*: every other symbol of `b`.

**`find_longest_match(alo, ahi, blo, bhi)`** on `a[alo..ahi]`, `b[blo..bhi]`:
1. Core: among all `(i, j, k)` with `k >= 1`, `a[i..i+k] = b[j..j+k]` inside the ranges and all symbols indexed, the largest `k`, then
   the smallest `i`, then the smallest `j`. If there is none, the core is `(alo, blo, 0)`.
2. Extend left, then right, while the neighbours are equal and not junk (so popular symbols are absorbed).
3. Extend left, then right, while the neighbours are equal and junk.

All extensions stay inside the ranges. If `alo >= ahi` or `blo >= bhi` the answer is `(alo, blo, 0)`.

**`matching_blocks`**: start with the full ranges; take the longest match; if its size is positive keep it and treat the parts before it
(both non-empty) and after it (both non-empty) in the same way. Sort by `i`, merge blocks adjacent in both sequences, append `(|a|, |b|, 0)`.

**`opcodes`**: the gaps between blocks as Replace, Delete or Insert and the blocks as Equal, in order. Both empty: no opcodes.

**`grouped_opcodes(n)`**: the first and last opcode, if Equal, are cut to their last and first `n` elements; an Equal opcode longer than `2n`
ends a group after `n` elements, and the next group starts with its last `n`. A group that is a single Equal is dropped. `n = 0` is
allowed and gives empty Equal ranges at the group borders, as in Python.

**Ratios**, as `f64`, `T = |a| + |b|`, all `1.0` if `T = 0`: `ratio = 2M/T` with `M` the sum of block sizes; `quick_ratio = 2Q/T` with `Q` the
size of the multiset intersection; `real_quick_ratio = 2 min(|a|, |b|)/T`. The integers are exact and the value is one correctly
rounded division, so it is Python's value bit for bit.

**`get_close_matches(word, list, n, cutoff)`**: every candidate is `a`, the word is `b`, no junk, autojunk on. Candidates with
`ratio >= cutoff` (compared in `f64`) are ordered by ratio descending, then by the candidate itself descending (lexicographic order of ids;
use code points to get Python's string order), then by position ascending. The first `n` positions are returned.

## Differences from the queue entry
The entry says that `find_longest_match` gives `(alo, blo, 0)` when no indexed block exists. CPython still runs steps 2 and 3 from
there, so it returns a non-empty block when `a[alo] = b[blo]` is popular or junk: with every symbol junk, `"ab"` against `"ab"` gives
`(0, 0, 2)`. The pack follows CPython. Only the right extensions can act in that case, since the core sits at the lower corner.

## Differences from CPython
1. CPython's `get_grouped_opcodes` overwrites the first and last entry of the cached opcode list, so a later `get_opcodes` on the same object
   no longer tiles the sequences, which the documentation of `get_opcodes` promises (first tuple starts at 0, each starts where the
   previous one ends). Here the functions don't influence each other.
2. A range that ends after its sequence is `Err(BadRange)`; CPython raises `IndexError` or not depending on the data. Negative
   indices don't exist here.
3. `get_grouped_opcodes` with negative `n` doesn't exist here.

## Input range and errors
`|a|, |b| <= MAX_LEN = 2^31 - 2` (positions are `u32`), and the same for the junk list, the word and each candidate, checked before any allocation. Errors: `TooLong`, `BadRange`, `BadCount` (`n = 0` in close matches),
`BadCutoff` (outside `[0, 1]`, or NaN), `Cancelled`. Nothing panics on any input, except that running out of memory aborts, as
everywhere in std. The cancel callback returns `true` to stop; it is polled at least every 2^16 steps of the searches. Between polls there
can be one linear pass over the data, or a sort of the preparation.

## Method and cost
Preparation sorts `(symbol, position)`: `O((|a| + |b|) log)`. One longest match uses the diagonal recurrence over the occurrences of
each `a[i]` in `b`, as CPython does, with a flat array. Its cost is the number of equal pairs, up to `|a||b|`. After
`16 (|a'| + |b'|) + 4096` pairs on ranges of lengths `|a'|, |b'|` it is abandoned, and the core is found in `O(|a'| + |b'|)` with a suffix array (SA-IS) and
its LCP array. So one longest match is linear in the ranges, apart from a binary search per element of `a'`.

The recursion uses an explicit stack and can be as deep as the number of blocks. A range is cut out of its parent range, so its core is not
longer than the parent's; the pair search stops at the first row that reaches the parent's size, because later rows can only tie with a
larger `i`. This makes long chains of equally long blocks cheap. No subquadratic bound is claimed for the whole recursion: inputs with many nested
ranges of slowly decreasing core sizes, or with frequent symbols in long chains, can cost far more than one search. Memory is linear.

**Why the suffix array gives the same core.** The text is `a'` and `b'`, each with every run of symbols that can't be in a core replaced by one separator,
joined by a separator. Cap the LCP of neighbours at the first separator. Let `L` be the largest capped LCP of two
neighbours of different origin. All suffixes starting with one common block of length `k` are contiguous, and if both origins occur among them, two
neighbours differ in origin, so `L >= k`; and `L` itself is attained by a common block. Suffixes sharing their first `L` symbols form maximal
runs with capped LCP `>= L`. In each run with both origins take the smallest `i` and the smallest `j`; the runs are disjoint, so the run with the
smallest `i` gives the entry's tie rule. The order chosen for symbol ids has no influence.

## What is proved, what is tested
Proved above: equality of the two core searches. Tested only: identity with CPython (see RESULTS.md).
This is not an LCS or a minimal diff.
