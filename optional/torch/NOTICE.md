# Third-party notices: @sagebrush/torch

## PyTorch 2.15.0 (BSD-3-Clause)

Parts of this package are ported from PyTorch 2.15.0 (https://github.com/pytorch/pytorch, tag v2.15.0), Copyright (c) 2016- Facebook, Inc. (Adam Paszke) and the other copyright holders its licence lists. Its licence is shipped with the package as `py/torch/_torch_license.py`, whose docstring is PyTorch's LICENSE verbatim. The ported parts are:

- **`py/torch/_torch_str.py`:** a tensor's repr, from `torch/_tensor_str.py`: the print options and `set_printoptions`' profiles, `_Formatter` (the integer, fixed and scientific forms and their widths), `_scalar_str`, `_vector_str`, `_tensor_str_with_formatter`, `get_summarized_data`, `_add_suffixes` and the dense-tensor part of `_str_intern` (which dtypes print a `dtype=` suffix, and an empty tensor's `size=`).
- **`py/torch/__init__.py`:** the dtype names and aliases, `torch.Size`'s repr, and the wording of PyTorch's errors that it reproduces (a ragged sequence, a non-numeric element, an index out of range, a tensor of more than one element as a number or an index).

- **`py/torch/_torch_ops.py`:** the type promotion rules of `c10/core/ScalarType.h` (`promoteTypes`: an integer with a floating dtype gives that dtype, uint8 with int8 gives int16) and `aten/src/ATen/native/TypeProperties.cpp` (`result_type`'s three priority groups and `combine_categories`), the CPU kernels' formulas for `arange` (in double, then the dtype) and `linspace` (from both ends, in the dtype) in `aten/src/ATen/native/cpu/RangeFactoriesKernel.cpp`, and integral `pow`'s values for negative exponents.

**Not from PyTorch:** the tensors themselves, which are numpy arrays.
