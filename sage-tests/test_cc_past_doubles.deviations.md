# test_cc_past_doubles: deviations from Sage 10.10

Lines of `test_cc_past_doubles.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 19 | `rpow2: 1.79769313486227e308` | `rpow2: 1.79769313486232e308` |
| 31 | `div0: NaN + NaN*I` | `div0: +infinity + +infinity*I` |
| 40 | `sqn: 1.22464679914735e-16 + 2.00000000000000*I \| 0x1.1a62633145c07p-53 0x1.0000000000000p+1` | `sqn: 2.00000000000000*I \| 0x0.0p+0 0x1.0000000000000p+1` |
| 43 | `p101: 1.00994666402457 + 0.0204016568709368*I \| 0x1.028bdd54b0989p+0 0x1.4e42c042df6eap-6` | `p101: 1.00994666402458 + 0.0204016568709369*I \| 0x1.028bdd54b09a1p+0 0x1.4e42c042df708p-6` |
| 44 | `p2046: -0x0.0p+0 -0x1.0000000000000p+1023` | `p2046: 0x0.0p+0 -0x1.0000000000000p+1023` |
| 45 | `pm7: 0x1.5f13bdabc85ccp-6 0x1.8eaea80020a02p-5` | `pm7: 0x1.5f13bdabc85c7p-6 0x1.8eaea800209fep-5` |
| 47 | `z0inv: NaN + NaN*I \| nan nan` | `z0inv: +infinity + NaN*I \| inf nan` |
| 48 | `z0pow: NaN + NaN*I \| nan nan` | `z0pow: 0.000000000000000 \| 0x0.0p+0 0x0.0p+0` |
| 49 | `z0c: NaN + NaN*I \| nan nan` | `z0c: 0.000000000000000 \| 0x0.0p+0 0x0.0p+0` |
| 51 | `hugeexp: NaN + NaN*I \| nan nan` | `hugeexp: +infinity \| inf 0x0.0p+0` |
| 53 | `sqrt-0: -0.000000000000000 \| -0x0.0p+0 0x0.0p+0` | `sqrt-0: 0.000000000000000 \| 0x0.0p+0 0x0.0p+0` |
