# NumPy's functions of Sage's numbers: differences from Sage 10.9

- **`np.isreal` and `np.iscomplex`** answer by the number's value, the same alone, in a list and in an array of objects: `np.isreal(1.0)`, `np.isreal(2)` and `np.isreal(1/2)` are True (Sage: False for one alone). Of numbers that aren't integers, rationals or floating-point numbers, such as `pi`, `sqrt(2)`, `I` and `oo`, both are refused with a NotImplementedError.
- **`np.asarray_chkfinite`** raises its ValueError for each infinity or NaN among Sage's numbers, in the real and in the imaginary part: for `oo`, `[1.0, oo]`, `ComplexField(100)(1, oo)` and `[CC(1, oo), pi]` too, which Sage gives back as arrays of objects.

Pinned by `test/numpy-isreal-sage.test.ts`.
