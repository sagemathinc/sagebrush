# Where these inputs differ from Sage 10.9 on purpose

Rows left out of test_discrete_inputs.sage, with the reason.

- `Permutation('[1, 3, 2]')` is `[1, 3, 2]`; Sage reads the brackets as a cycle and gives `[3, 1, 2]`. The string is
  how Sage prints the permutation `[1, 3, 2]`, so it is read back as that one. `Permutation('[]')` is `[]` for the
  same reason (a ValueError in Sage).
- Spaces around cycles are read (`' (1,2)'`, `'(1,2) (3)'`); Sage refuses them. The cycles are the same ones.
- `4/2` and `3/1` are the integers 2 and 3 wherever an integer is asked for (`g^(4/2)`, `Partitions(3/1)`,
  `Permutations(3/1)`); Sage refuses a rational number whatever its value. `1/2` is a TypeError in both.
- `stirling_number2` of negative numbers is an OverflowError of Sage's library for some arguments and a number for
  others. Here it is the value that S(n, k) = k S(n - 1, k) + S(n - 1, k - 1) gives at all integers, with S(n, 0) = 0
  for n != 0 and S(0, k) = 0 for k != 0: S(-n, -k) is the unsigned `stirling_number1(k, n)` for n, k > 0, and 0 if just
  one of n and k is negative. Sage's `stirling_number1` follows the same rule at negative numbers.
- `lfsr_sequence([], [], 0)` is `[]`, and a sequence of plain integers is accepted; Sage raises TypeError for both.
- `Partitions(5, min_length=6)` and `Partitions(5, min_part=6)`, both empty, print the condition that was given; Sage
  prints `Partitions of the integer -1`.
- `SymmetricGroup(n).orbit(i)` lists the orbit in increasing order; Sage lists it as it was found, from i on. The orbit
  is the same set.
