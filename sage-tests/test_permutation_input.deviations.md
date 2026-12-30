# test_permutation_input: recorded deviations from Sage 10.10

Every line of test_permutation_input.out is Sage 10.10's output but one.

| Entry | Input | Sage 10.10, in this program | Sagebrush |
|---|---|---|---|
| 252 | `PermutationGroup([(2.0,1.0)]).gens()` | `((1,2),)` | `((1.00000000000000,2.00000000000000),)` |

Sage's answer depends on what ran before: when the program has made an equal group with whole numbers already, that one is given again. In a program of its own the line prints `((1.00000000000000,2.00000000000000),)` in Sage too. Here the points are always those that were given.
