# @sagebrush/scipy-io

The registered `scipy.io` submodule of Sagebrush's Python library. Filenames
use the same filesystem as NumPy. Binary streams work in memory too.

* `loadmat`, `savemat` and `whosmat` handle Level 4 and 5 files. Level 5
  adds zlib compression, object arrays as cells, and dictionaries as
  structs. Default loading preserves dictionary field access for scalar
  structs. Arrays of records, including empty arrays with fields, require
  structured dtypes and raise `NotImplementedError`. Use
  `struct_as_record=False` for attribute access
  or `simplify_cells=True` for dictionaries. With `mat_dtype=True` or
  `matlab_compatible=True` complex arrays stay complex, where SciPy 1.18.1
  drops the imaginary parts of a Level 5 array (scipy#17641). Record dtypes, sparse data and
  HDF5 files are unavailable.
* `wavfile.read` and `wavfile.write` handle PCM and IEEE floating point.
  As in SciPy, 24-bit PCM reads as left-justified int32. Writing int32
  produces 32-bit PCM. Memory mapping and RF64 are unavailable.
* `mminfo` accepts Matrix Market array and coordinate headers.
  `mmread` and `mmwrite` handle dense arrays. Coordinate values require
  scipy.sparse.

To reproduce the pins, use CPython 3.14.10 with NumPy 2.5.1 and SciPy
1.18.1. Run `test/fixtures/scipy-io/generate.py`, copy its data files into
a temporary directory, then run `test/scipy_io_cases.py` there and compare
stdout with `test/scipy_io_cases.expected`.
