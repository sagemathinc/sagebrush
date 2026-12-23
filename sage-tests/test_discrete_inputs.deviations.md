# Where these inputs differ from Sage 10.9 on purpose

Rows left out of test_discrete_inputs.sage, with the reason.

- `Permutation('[1, 3, 2]')` is `[1, 3, 2]`; Sage reads the brackets as a cycle and gives `[3, 1, 2]`. The string is
  how Sage prints the permutation `[1, 3, 2]`, so it is read back as that one. `Permutation('[]')` is `[]` for the
  same reason (a ValueError in Sage).
- Spaces around cycles are read (`' (1,2)'`, `'(1,2) (3)'`); Sage refuses them. The cycles are the same ones.
- `4/2` and `3/1` are the integers 2 and 3 wherever an integer is asked for (`g^(4/2)`, `Partitions(3/1)`,
  `Permutations(3/1)`, a channel's number of errors); Sage refuses a rational number whatever its value. `Combinations(q)`
  and `Subsets(q)` take a rational number q, 4/2 too, as the collection of q alone, as in Sage. `1/2` is refused with
  Sage's exception, but for the cases below.
- NumPy's integers count as integers (`Permutations(np.int64(3))`); Sage refuses them.
- A length, rank or shift that is no integer is refused where Sage lets it through: `Partitions(5, length=1/2)` (empty in
  Sage), `Combinations(3, 1/2)`, `lfsr_autocorrelation(L, 3, 1/2)` (shift 0 in Sage), and a channel's `(1/2, 1)` errors.
- `lfsr_autocorrelation(L, p, k)` takes L with period p for every k, so that C(-k) = C(k). Sage reads a negative index from
  the end of L (`[1, 2, 3, 4, 5]` with p = 5: 9 at k = 1 and 44/5 at k = -1), and k > len(L) is its IndexError.
- `crystals.KirillovReshetikhin(ct, r, s)` with s < 0 is a ValueError; Sage makes an object for types B, C and D.
  Reals with an integer value (`2.0`) are integers here for every type; in Sage only for some. With s = 0 it is the
  crystal of one element for every type that has it, also for `['E', 7, 1]`, r = 7, and `['D', 4, 1]`, r = 4, where Sage
  has a NotImplementedError and an IndexError, though it gives 1 for the others.
- `stirling_number2(n, k)` with k near n is computed for every n: `stirling_number2(10^12, 10^12 - 2)` is a MemoryError in
  Sage, `stirling_number2(10^30, 10^30)` an OverflowError.
- `GF(9, 'a', impl='pari_ffelt')` is a field of its own, as in Sage, with Sage's orders of `list()` and `sorted()`; an
  element of `GF(9, 'a')` is converted into it by its coefficients (a TypeError in Sage).

`test_discrete_exact.sage` has a row, with its reason, for each of these.
- `stirling_number2` of negative numbers is an OverflowError of Sage's library for some arguments and a number for
  others. Here it is the value that S(n, k) = k S(n - 1, k) + S(n - 1, k - 1) gives at all integers, with S(n, 0) = 0
  for n != 0 and S(0, k) = 0 for k != 0: S(-n, -k) is the unsigned `stirling_number1(k, n)` for n, k > 0, and 0 if just
  one of n and k is negative. Sage's `stirling_number1` follows the same rule at negative numbers.
- `lfsr_sequence([], [], 0)` is `[]`, and a sequence of plain integers is accepted; Sage raises TypeError for both.
- `Partitions(5, min_length=6)` and `Partitions(5, min_part=6)`, both empty, print the condition that was given; Sage
  prints `Partitions of the integer -1`.
- `SymmetricGroup(n).orbit(i)` lists the orbit in increasing order; Sage lists it as it was found, from i on. The orbit
  is the same set.
- A count that would need more than a quarter of the memory (`Partitions(10^12, length=5).cardinality()`,
  `stirling_number1(10^9, 5*10^8)`) is refused with a MemoryError before it is begun; Sage computes on.
- `Mod(1, 9) < GF(9, 'a').gen()` and comparing a vector over GF(4) with one over GF(8) are TypeErrors; Sage compares them.
