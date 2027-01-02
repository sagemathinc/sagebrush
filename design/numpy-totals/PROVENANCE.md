# Integer totals and the sign of complex numbers in `src/runtime/numpy.ts`

Functions: `addIn`, `safeAdd`, `safeMul`, `ExactTotal`, `exactReduce`, `exactSop`, `csign`.

What each one gives was checked against the source of NumPy 2.5.1 (BSD 3-Clause), from `numpy-2.5.1.tar.gz` on PyPI, sha256
`a48a113e6afea91f5608793bafa7ef2ad481fefbda87ec5069f483de61cb9fa3`. No code was taken from it: NumPy's loops run in C's fixed-width types,
these in doubles, with BigInt where a double isn't exact. Places, in `numpy/_core/src` unless said otherwise:

| Here | NumPy | Result |
|---|---|---|
| `addIn`, integers of 32 bits or fewer | `umath/loops_autovec.dispatch.c.src` 59-75, `umath/fast_loop_macros.h` 268-306; the default dtype: `umath/ufunc_object.c` 2297-2336 | the same: sums modulo 2^w |
| `addIn`, bool | `umath/loops_logical.dispatch.cpp` 79-87, 165-200; `numpy/_core/code_generators/generate_umath.py` 355-359 | the same: a logical or |
| products of integer vectors and matrices | `multiarray/arraytypes.c.src` 3554, 3575-3600; `umath/matmul.c.src` 267-318, 325-360 | the same modulo 2^w |
| `safeAdd`, `safeMul`, `ExactTotal`, `exactReduce` | the add and multiply loops above, 64 bits | the same total modulo 2^64 |
| `exactSop` | `multiarray/einsum_sumprod.c.src` 33-71, 657-795, 801-1025 | the same total modulo 2^64 |
| `csign` | `umath/loops.c.src` 2351-2385; `npymath/npy_math_internal.h.src` 223-226 | the same cases |

Different on purpose:
- A 64-bit total that an array would have to store and a double can't hold is refused.
- The sign of a complex number with finite parts whose absolute value is too large for its dtype is its direction; NumPy gives `1j` or `-1j`
  (`design/python-deviations.md`).
