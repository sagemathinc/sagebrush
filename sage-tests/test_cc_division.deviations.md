# test_cc_division: deviations from Sage 10.10

Lines of `test_cc_division.out` that are Sagebrush's; every other line is Sage's.

The line that counts: how many of the field's own values differ from the exact ones rounded once. All other lines print the exact ones, to several hundred bits, rounded once, and are Sage's output.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

At an infinite point the value is the limit where there is one, as in C99's Annex G (same section).

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 32 | `values that differ from the exact one rounded once: 33 of 93` | `values that differ from the exact one rounded once: 0 of 93` |
| 34 | `nan,nan \| nan,-0x0.0p+0` | `0x0.0p+0,0x0.0p+0 \| 0x0.0p+0,-0x0.0p+0` |
| 35 | `-inf,-inf: 0x1.555552d90abd7p-2,0x1.d208a24452ee3p-14 \| 0x1.80000165e9f76p+1 \| 0x1.80000165e9f76p+1` | `-inf,-inf: 0x1.555552d90abd7p-2,0x1.d208a24452ee2p-14 \| 0x1.80000165e9f77p+1 \| 0x1.80000165e9f77p+1` |
| 37 | `nan,nan \| 0x0.0p+0,nan` | `-0x0.0p+0,0x0.0p+0 \| 0x0.0p+0,0x0.0p+0` |
| 42 | `nan,nan \| nan,nan` | `nan,inf \| inf,nan` |
