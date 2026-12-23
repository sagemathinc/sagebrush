# @sagebrush/torch

A small subset of PyTorch 2.15.0 for teaching notebooks: CPU tensors held as numpy arrays, with PyTorch's dtypes
(float32 by default), its printing and, where they differ from numpy's, its errors. This first part covers creating
tensors (`torch.tensor`, `zeros`, `ones`, `full`, `eye`, the `_like` forms, `from_numpy`, `as_tensor`), their dtype,
shape and device, indexing, `item`, `tolist` and `numpy`, `nonzero` and `torch.where(condition)`, the print
options, element-wise arithmetic and comparisons with PyTorch's type promotion, the element-wise functions, `round`
(with `decimals`), and `arange` and `linspace`. Reductions, products and reshaping come in the next parts. Element-wise
transcendental functions are numpy's: they may differ from PyTorch's in the last bit of a float32, which the printed
four digits don't show.

Refused by name (NotImplementedError): autograd (`requires_grad=True`, `backward`), `torch.nn`, `torch.optim`,
`torch.utils` and the other training modules (as attributes and as imports), every device but the CPU, and PyTorch's
random functions and methods, whose streams can't be reproduced.

Indexing follows PyTorch, not numpy, where they differ: an integer index gives a view (a 0-d tensor writes through
to its source), a byte tensor is a mask, a negative step is refused, and an assignment of a number the dtype can't
hold raises PyTorch's overflow error. `numpy()` and `from_numpy` share the data but not the shape.
`torch.no_grad()` is accepted and does nothing; `torch.cuda.is_available()` is False.

A NumPy scalar used as a number counts by its kind, not its dtype, as in PyTorch: `torch.where(c, ints, np.float64(0.1))`
has the default float dtype. One difference: PyTorch keeps only the real part of an `np.complex64` there (with a
warning); here it is the whole complex number.

An in-place operation with an operand that overlaps the tensor's memory is refused, as in PyTorch, when neither has gaps.
With gaps PyTorch goes ahead and may read elements it has already changed; here the result is as if from a copy.

Every operation reads and writes the numpy array in a tensor's `_torch_a`, so that another backend could hold the
data instead; nothing else depends on numpy's layout.

## Tests

`tests/test_*.out` is each program's output under CPython with torch 2.15.0+cpu and numpy 2.5.1, except
`test_refuse.out`, which is Sagebrush's own (PyTorch has what it refuses). After changing a file under `py/`:

    python3 -I optional/torch/tests/gen-manifest.py optional/torch
    node scripts/optional-packages.mjs build --out DIR torch
    node scripts/optional-packages.mjs test --pkgset DIR/pkgset/<id>.json torch

## Notices

See `NOTICE.md`.
