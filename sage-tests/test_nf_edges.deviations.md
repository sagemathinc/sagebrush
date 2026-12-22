# test_nf_edges: deviations from Sage

The rows in test_nf_edges.out are Sage's. These inputs are answered differently on purpose, and are not in that file.
With `x = polygen(QQ)`, `K.<a> = NumberField(x^2+5)`, `F` a residue field of `K`:

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `abs(a+1)` | `ValueError` | `sqrt(6)` | The two embeddings of an imaginary quadratic field are complex conjugate, so the absolute value at either is the positive square root of the norm, here N(a+1) = 6. No choice of embedding is needed. |
| `abs(NumberField(x^2+4,'f')(2))` | `ValueError` | `2` | As above, the norm is 4. |
| `abs(QuadraticField(-7).gen()/7 + 1)` | `2*sqrt(2/7)` | `2*sqrt(2)/sqrt(7)` | The same positive real number; Sagebrush's symbolic `sqrt` of a rational prints it this way (`sqrt(8/7)` too). |
| `F.reduction_map() == F.reduction_map()` | `False` | `True` | The same map: equal domain, codomain and values. |
| `abs(p+q)`, `p, q` from `NumberField([x^2-2, x^2-3])` | `0.317837245195778` | `0.317837245195782` | The value is sqrt(3) - sqrt(2) = 0.31783724519578224..., so Sage's last digits are rounding error. |
| `CyclotomicField(0)` | the universal cyclotomic field | `NotImplementedError` | That object is not implemented. Order 0 used to give a wrong field silently. |

## Comparing a Python int with an element of a field without a real embedding

With `L.<r> = NumberField(x^3-2)` (no embedding), Sage 10.10 gives `int(1) < r` True, but `1 < r` False (an Integer 1). A field without a real embedding has no ordering compatible with its arithmetic, so neither answer has a meaning. In Sage mode a Python int and an Integer are one type, so `int(1) < r` gives Sage's answer for `1 < r`: False. Both directions are pinned with Integers (`1 < r` False, `r > 1` True), as Sage gives them. This is documented only: changing `_scalar_cmp_left` (lib/sage_all.py) to tell the two apart is not possible while they are one type.

## Where these answers are pinned

test_nf_edges.out holds only Sage's output, so Sagebrush's own answers are doctests, which test/doctest.test.ts runs:

| Answer | Doctest |
|---|---|
| `abs(a+1)`, `abs(NumberField(x^2+4,'f')(2))`, `abs(p+q)` | the class docstring of `NumberFieldElement` in lib/_sage_nf.py, with an embedded quadratic field and cubic fields (embedded or not), where Sage gives the same answer |
| `F.reduction_map() == F.reduction_map()` | `residue_field` in lib/_sage_nf_ideal.py, with the maps of two different residue fields, which are unequal |
