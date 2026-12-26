# test_cc_merge_followup: deviations from Sage 10.10

Lines of `test_cc_merge_followup.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

A base may be any number the field holds, also a negative or complex one; Sage's method raises TypeError.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 1 | `1 pow C7 9.6 - 4.7*I Complex Field with 7 bits of precision` | `1 pow C7 10. - 4.9*I Complex Field with 7 bits of precision` |
| 3 | `1 pow R7 -0.29 - 1.6*I Complex Field with 7 bits of precision` | `1 pow R7 -0.32 - 1.6*I Complex Field with 7 bits of precision` |
| 28 | `2 log SR(-2) base ERR TypeError` | `2 log SR(-2) base 1.0 Complex Field with 7 bits of precision` |

## CC and ComplexField(p) log bases: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RealField(100)(-2).log(SR(RR(1) + RR(2)^-52))`, and `log(...)` of the same | `+infinity + +infinity*I` | `3.1216573840826799510141739469e15 + 1.4148475504056882122328213625e16*I` |
| `log(RealField(7)(-2), SR(1001/1000))` | `(0.70 + 3.2*I)/log(1001/1000)` | `NotImplementedError` |

The first row is Sage's wrong number, which Sagebrush does not copy (the
reference-bug rule). The base is $1 + 2^{-52}$, so $\log b$ is about
$2.22 \times 10^{-16}$, not 0, and $\log_b(-2) = (\log 2 + i\pi)/\log b$
is finite. A 400-bit evaluation gives
`3121657384082679.9510141739469 + 14148475504056882.1223282136249*I`, which
Sagebrush's 100-bit value matches. Sage's infinity is the value of a zero
$\log b$. test/sage-log-near-one.test.ts pins it.

The second row is a gap, backlog #3453. Sage keeps the log of a
non-integral rational symbolic base unevaluated and returns a symbolic
quotient; Sagebrush refuses that in words.
