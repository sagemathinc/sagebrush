# test_character_operations: deviations from Sage 10.10

Every line of test_character_operations.out is Sage 10.10's output of the file. The rows below are not in it; Sage's values
were run on Sage 10.10, and `test/character-operations.test.ts` pins Sagebrush's.

## Groups on other points: restriction and induction go by the points

Sage compares the places of the points in the two domains, not the points. With `S4 = SymmetricGroup(4)`,
`L = SymmetricGroup(['a','b','c','d'])`, `M = SymmetricGroup([2,3,4])`, `Q = PermutationGroup([(3,4)])`,
`s = S4.irreducible_characters()[3]`, `l = L.irreducible_characters()[3]`, `m = M.irreducible_characters()[1]` and
`P = PermutationGroup([('a','b','c')], domain=['a','b','c','d'])`:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `Q.trivial_character().induct(M).values()` | `GAPError` | `[3, 1, 0]` |
| `m.restrict(Q).values()` | `GAPError` | `[2, 0]` |
| `s.restrict(L).values()`, `l.restrict(S4).values()` | `[3, 1, -1, 0, -1]` | `GAPError` |
| `P.trivial_character().induct(S4).values()` | `[8, 0, 0, 2, 0]` | `GAPError` |
| `(s + l).values()` | `[6, 2, -2, 0, -2]` | `GAPError` |

Proof. `(3,4)` moves only the points 3 and 4 of `M`, so `Q` is a subgroup of `M`; inducing its trivial character gives the
permutation character on the 6/2 = 3 cosets: 3 at the identity, 1 at a transposition, 0 at a 3-cycle. A permutation of the
letters a, b, c, d moves none of 1, 2, 3, 4, so `S4` and `L` have only the identity in common and neither contains the other.

## Equal groups with different class orders or ambient groups

Let `G = SymmetricGroup(4)`, `H = PermutationGroup(['(1,2,3,4)', '(1,2)'])`,
`A = AlternatingGroup(4)`, `S = G.subgroup([G('(1,2,3)'), G('(2,3,4)')])`,
`chi = G.irreducible_characters()[3]`, `eta = H.irreducible_characters()[3]`,
`a = A.irreducible_characters()[1]`, `s = S.trivial_character()` and
`t = A.trivial_character()`. In both systems `G == H` is `True`. `chi` and
`eta` are the same function on this group, with values `[3, 1, -1, 0, -1]` and
`[3, 1, 0, -1, -1]`, because the two objects list their conjugacy classes in
different orders. `S` and `A` have the same elements.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `(chi + eta).values()` | `[6, 2, -1, -1, -2]` | `[6, 2, -2, 0, -2]` |
| `(chi - eta).values()` | `[0, 0, -1, 1, 0]` | `[0, 0, 0, 0, 0]` |
| `(chi + a).values()` | `[6, 0, -1, 0, -1]` | `GAPError` |
| `chi == eta` | `False` | `True` |
| `chi.tensor_product(eta).values()`, `(chi*eta).values()` | `GAPError` | `[9, 1, 1, 0, 1]` |
| `chi.scalar_product(eta)` | `GAPError` | `1` |
| `s.tensor_product(t).values()`, `(s*t).values()`, `(t*s).values()` | `GAPError` | `[1, 1, 1, 1]` |
| `s.scalar_product(t)` | `GAPError` | `1` |

A sum of class functions is defined pointwise: `(f + g)(x) = f(x) + g(x)`.
Sage adds the value lists by position, without matching the classes. On the
double transpositions `chi` and `eta` both take the value -1, so their sum is
-2 there, not -1. Sagebrush evaluates the second function at the first one's
class representatives. Pointwise products and the scalar product
`1/|G| * sum f(x) * conj(g(x))` (Isaacs, Character Theory of Finite Groups,
definition 2.16) are defined in the same way, since both functions have the
same domain. `chi + a` has no meaning: the domains differ, and `chi` and `a`
have values on different classes. Sage raises `GAPError` for `a + chi`, as
Sagebrush does for both orders.

## Induction with values that are not cyclotomic integers

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `ClassFunction(A, [1/3, 3, 5, 7]).induct(G).values()` | `GAPError` | `[2/3, 0, 6, 12, 0]` |
| `ClassFunction(A, [1, 1, 1/2, 1]).induct(G).values()` | `GAPError` | `[2, 0, 2, 3/2, 0]` |

Induction is defined for every complex class function by
`f^G(g) = 1/|H| * sum f(x*g*x^-1)` over the `x` in `G` with `x*g*x^-1` in `H`
(Isaacs, definition 5.1). At the identity the first row gives
`24/12 * 1/3 = 2/3`. The second row's 3-cycles form two classes in `A` and one
in `G`, so the value is `1/2 + 1 = 3/2`. In 13 probes Sage raised `GAPError`
exactly when an induced value was not a cyclotomic integer: it accepts
`ClassFunction(A, [1/2, 3, 5, 7])`, with result `[1, 0, 6, 12, 0]`.

## Known gap: the LaTeX of a partition

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `latex(SymmetricGroup(5)('(1,2,3)').cycle_type())` | a Young diagram, as an `array` of empty boxes | `\left[3, 1, 1\right]` |
| `latex(Partition([]))` | `{\emptyset}` | `\left[\right]` |

This is not a correction of Sage. Sagebrush does not draw the diagram yet and
typesets the list of parts, the form in which a partition prints.
