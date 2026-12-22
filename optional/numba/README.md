# @sagebrush/numba

Sagebrush's numba 0.x: numba as it runs with its JIT disabled (`NUMBA_DISABLE_JIT=1`) and one thread, so that a program written for numba runs unchanged as plain Python over Sagebrush's numpy. Sagebrush has no JIT compiler, so nothing is compiled and nothing runs in parallel; the results are the ones the Python code gives. The API followed is numba 0.68.1's (numba.readthedocs.io). `numba.__version__` and `importlib.metadata.version("numba")` give the package's own version, 0.1.0.

## The subset

- **`jit` and `njit`:** bare (`@njit`), with options (`@njit(parallel=True, cache=True, fastmath=True)`), with a signature (`@njit("f8(f8)")`, `@jit(float64(float64, int64))`, a list of them, or a tuple of argument types) and called directly (`njit(f)`). Each returns the function itself, as numba does with its JIT disabled, so it has no `.py_func` there either. The options are checked as numba 0.68.1 checks them then: `argtypes`/`restype` are its `DeprecationError`, a `nopython` that isn't a bool its `AssertionError`, `nopython=True` with `forceobj` its `ValueError`, a non-function its `TypeError`; `njit(nopython=...)` and `njit(forceobj=...)` give its `RuntimeWarning`, `jit(nopython=False)` its `NumbaDeprecationWarning`. Other options (a misspelled one, `error_model="typo"`) and the signatures aren't looked at, as there. `jit_module(**options)` checks its options as jit does and leaves the module's functions as they are.
- **Loops:** `prange(*args)` is `range(*args)` (`prange` is a class, as numba's, so `isinstance(range(3), prange)` is False); `pndindex(*shape)` is numpy's `ndindex`, the index tuples in C order one at a time, with its `ValueError` for a negative size and `TypeError` for one that isn't an integer.
- **Types:** the names of `numba.types.__all__` (`float64`, `int64`, `f8`, `i8`, `boolean`, `bool`, `intp`, `void`, ...) at the top level too, and `numba.types.unicode_type` (not at the top level, as in numba); `float64[:]`, `float64[:, ::1]` are array types (`numba.types.Array`), `float64(float64, int64)` a signature and `float64(3)` a conversion (`np.float64(3.0)`), printed as numba prints them.
- **`config`** (`DISABLE_JIT` is 1, one thread), `get_num_threads()` (1; numba reads its thread count once, so setting `config.NUMBA_NUM_THREADS` changes nothing), `set_num_threads(n)` (only 1, with numba's errors), `get_thread_id()` (0), `objmode(...)` (a block that does nothing more), `literal_unroll` (its argument).
- **`numba.typed`:** with numba's JIT disabled `List(...)` is `list(...)`, `Dict()` an empty dict, `List.empty_list(item_type)` and `Dict.empty(key_type, value_type)` an empty list and dict; the item types aren't checked.
- **`numba.experimental.jitclass`:** `@jitclass`, `@jitclass(spec)`, `@jitclass(spec=spec)`, `jitclass(cls, spec)`: the class itself; the spec is not checked.
- **`numba.core.errors`** (also `numba.errors` and the top level): every class of numba's `__all__` there, with numba's bases and constructors, so that `warnings.simplefilter("ignore", NumbaDeprecationWarning)` works.
- **`from numba import *`** binds the names of numba's `__all__`.
- **`numba.cuda`** (after `from numba import cuda`): `is_available()` is False.

## Differences and refusals

- What can't run as numba runs it raises `NotImplementedError` naming it: `vectorize`, in every form (bare or with signatures, any target, as a decorator or called): numba compiles a ufunc even with its JIT disabled, and Sagebrush, which runs numba code without compiling it, can't reproduce its loop selection, typing and casting (write the loop over the elements in an `@njit` function, or a NumPy expression); `cfunc`, `guvectorize`, `stencil`, `jit(_target=...)` for anything but the CPU, and every `numba.cuda` name but `is_available`. Calling numba's other top-level names (`typeof`, `from_dtype`, `gdb`, the parallel chunk size functions) and using `numba.types.optional`, `deferred_type`, `ffi` or `ffi_forced_object` raises it too, as does `numba.np`, `numba.misc`, `numba.extending`, `numba.carray`, `numba.farray`, `numba.literally`, `numba.threading_layer`, `numba.version_info` and `numba.test`; a name numba doesn't have raises `AttributeError`, as there.
- A loop that relied on numba's speed runs at Python's speed: the work is the program's, unchanged.

## Tests

`tests/test_*.py` run under the built CLI with the package set (`node scripts/optional-packages.mjs test --pkgset ...`), each compared with its `.out`:

- `test_simulation.py`, a simulation program written for numba (an `@njit(parallel=True)` statistic with a branch on a boolean, a `prange` loop over `np.random.randint`-indexed samples, `np.median` and `np.mean`), seeded: its `.out` is CPython + NumPy's output for the same program with the decorators removed and `prange` as `range` (`cd tests && python3 -I oracle.py test_simulation.py | diff - test_simulation.out`).
- `test_api.py`, the API above: its `.out` is numba 0.68.1's (with NumPy 2.5.1 on CPython 3.14), recorded with `cd tests && NUMBA_DISABLE_JIT=1 NUMBA_NUM_THREADS=1 python -I test_api.py > test_api.out` where numba is installed.
- `test_refusals.py`, the refusals above: Sagebrush's own output.

After changing a file under `py/`, run `python3 -I optional/numba/tests/gen-manifest.py optional/numba` to update `sagebrush.json`.
