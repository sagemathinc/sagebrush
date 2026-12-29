# Sagebrush: licensing notice

Copyright (c) 2026 SageMath, Inc.

Sagebrush is licensed under either of

- the Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE)), or
- the MIT license ([LICENSE-MIT](LICENSE-MIT)),

at your option. Unless you explicitly state otherwise, any contribution
intentionally submitted for inclusion in Sagebrush, as defined in the
Apache-2.0 license, is dual licensed as above, without any additional terms
or conditions. This doesn't apply to `web/cloud/`: changes to it are accepted only from SageMath, Inc.

Most of Sagebrush is MIT OR Apache-2.0. `web/cloud/` is under the Microsoft Reference Source License (MS-RSL): see web/cloud/LICENSE.md.

Some parts are derived from other permissively licensed projects. Their
notices follow and must be kept with the parts named. Nothing in Sagebrush
is derived from GPL software, except code whose copyright holder gave
permission for it to be ported to Sagebrush and licensed under MIT OR
Apache-2.0 (PSAGE, below): PARI, Sage, Magma and FLINT are used only from
the outside, as oracles in tests and as benchmarks.

## Code derived from other projects

### CPython (PSF License Agreement)

Copyright (c) 2001 Python Software Foundation. See
[cdn/LICENSE-CPython.txt](cdn/LICENSE-CPython.txt).

- `lib/`: standard-library modules copied unchanged from CPython 3.14, each
  marked "Copied unchanged from CPython 3.14" in its first line.
- `engine/algo-linkage/src/cut.rs` (`up` and the loop of `cut_last_merges`) and `verify_cut` in
  `engine/algo-linkage-check`: the heap of CPython 3.14.10's `Lib/heapq.py`, rewritten in Rust (the PSF License's
  clause 3 on derivative works).
- `lib/pyexpat.py`: CPython 3.14's `pyexpat` module, a C module there (`Modules/pyexpat.c`): its interface, messages,
  error object and character data buffering, ported to Python over the parser described under libexpat below.
- `lib/_io_text.py`: CPython 3.14.10's `Lib/_pyio.py` `TextIOWrapper`, `BufferedReader`, `BufferedWriter` and
  `IncrementalNewlineDecoder`, with `Lib/codecs.py`'s incremental codec base classes, changed (the PSF License's
  clause 3 on derivative works): each change is marked "(Sagebrush)" (C's argument checks, messages and behaviour,
  no thread locks, and codecs over `bytes.decode`).
- `lib/_pyjs_open.py`: `BufferedWriter` and `BufferedRandom` are CPython 3.14.10's `Modules/_io/bufferedio.c`, ported
  to Python over a descriptor and changed (the PSF License's clause 3 on derivative works: no thread locks, and
  unwritten files are remembered and written before their file is opened again).
- `lib/_codecs_stream.py`: CPython 3.14.10's `Lib/codecs.py` `StreamReader`, `StreamWriter` and `StreamReaderWriter`,
  changed (the PSF License's clause 3 on derivative works): docstrings dropped, and each encoding's reader and writer
  made over `lib/_io_text.py`'s incremental codecs.
- `lib/_pydecimal.py`: CPython 3.14.10's `Lib/_pydecimal.py`, adapted for Sagebrush's single-threaded
  runtime and for compatibility with CPython's accelerated `decimal` module (PSF License clause 3).
- `lib/annotationlib.py`: CPython 3.14's `Lib/annotationlib.py` (`Format`, `ForwardRef`, the stringifier,
  `get_annotations`, `call_annotate_function` and their helpers), changed (the PSF License's clause 3 on derivative
  works): a stringifier's expression is its source text rather than an `ast` node, and the run with fake globals
  is the runtime's rather than a new function over the code object, each change marked.
- `lib/dataclasses.py`: CPython 3.14's `Lib/dataclasses.py`, changed (the PSF License's clause 3 on derivative
  works): with `slots=True`, a method's `__class__` cell comes from `sys._sagebrush_class_cell`, as Sagebrush's
  functions list no `co_freevars` or `__closure__`.
- `lib/typing.py`: CPython 3.14's `Lib/typing.py`, changed (the PSF License's clause 3 on derivative works): its six
  PEP 695 lines (type parameters and a `type` alias), which Sagebrush's compiler doesn't take yet, are written with
  ordinary `TypeVar`s and `TypeAliasType`, each marked.
- `lib/_typing.py`: CPython 3.14's `Objects/typevarobject.c` (TypeVar, ParamSpec, TypeVarTuple, TypeAliasType,
  Generic), written in Python; and `lib/annotationlib.py`'s `ForwardRef`, CPython 3.14's `Lib/annotationlib.py`
  class without what needs the `ast` module.
- `lib/tokenize.py`: CPython 3.14.10's `Lib/tokenize.py`, changed where marked (the PSF License's clause 3 on derivative
  works); and `src/tokenizer.ts`, its C module `_tokenize` (`Python/Python-tokenize.c`), ported.
- `lib/importlib/util.py`: `find_spec`, `resolve_name` and `ModuleSpec` as in CPython 3.14's `Lib/importlib/util.py` and
  `Lib/importlib/_bootstrap.py`, without loaders.
- `lib/contextlib.py`: CPython 3.14's `Lib/contextlib.py`, changed (the PSF License's clause 3
  on derivative works): `_collections_abc._check_methods` is copied into it, and
  `suppress()` handles exception groups only when the builtins have
  `BaseExceptionGroup`, which Sagebrush does not yet.
- `lib/_collections_abc.py`: CPython 3.14's `Lib/_collections_abc.py`,
  changed (the PSF License's clause 3 on derivative works): the types of an
  async generator and of a frame's locals, which Sagebrush does not have, are
  placeholder classes. `lib/collections/__init__.py` makes it
  `collections.abc`, as CPython's does, and its `Counter` (with the
  pure-Python `_count_elements`), `ChainMap`, `UserDict`, `UserList` and
  `UserString` are CPython 3.14's (`UserString.maketrans` a
  `staticmethod`).
- `lib/importlib/__init__.py`: CPython 3.14's `Lib/importlib/__init__.py`'s
  `import_module`, `invalidate_caches` and `reload`'s argument checks, with
  `_bootstrap._sanity_check` and `_bootstrap._resolve_name`, ported over
  Sagebrush's own import system; `lib/importlib/metadata/__init__.py`:
  CPython 3.14's `PackageNotFoundError`, `version()` and name normalization,
  over Sagebrush's package registry; `lib/importlib/util.py`: CPython 3.14's
  `resolve_name`; `lib/importlib/resources/__init__.py`: CPython 3.14's
  `files` and `as_file`, over a module's directory.
- `lib/ast.py`: CPython 3.14.10's `Lib/ast.py` (`literal_eval`, `dump`, `walk`, `NodeVisitor`, `NodeTransformer`,
  `unparse` and the location and docstring helpers; `parse` written over Sagebrush's parser), over node classes with
  the names, bases, `_fields`, `_attributes`, `__match_args__` and repr of CPython's `_ast` (`Python/Python-ast.c`);
  `lib/_ast_unparse.py`: CPython 3.14.10's `Lib/_ast_unparse.py`, with the node classes imported from `ast` and a
  character's escape taken from its repr.
- `lib/_queue.py`: CPython 3.14's `_queue` C module's `Empty` and `SimpleQueue`, with the logic of
  `Lib/queue.py`'s `_PySimpleQueue`; `lib/_bz2.py`: the names of CPython's `_bz2` C module.
- `lib/hashlib.py`'s `blake2b` and `blake2s`: the parameters, checks and messages of CPython 3.14's `_blake2` C
  module (`Modules/blake2module.c`); the algorithm is RFC 7693's. `lib/_blake2.py`: that module's names.
- `lib/_pytime.py`: CPython 3.14's `time` module, a C module there
  (`Modules/timemodule.c` and the struct sequence of `Objects/structseq.c`:
  `struct_time`, `gmtime`, `localtime`, `mktime`, `asctime`, `ctime`,
  `strftime`'s argument checks, `sleep`'s, and `init_timezone`), ported to
  Python over Sagebrush's clocks and the host's time zone (the builtin module
  `time` is made from it). Its `strftime`
  writes what glibc 2.39's does in the C locale, matched by comparison with
  CPython on glibc (no glibc code is used).
- `lib/_pydatetime.py`: CPython 3.14's `Lib/_pydatetime.py`, changed (the PSF
  License's clause 3 on derivative works): its messages, `IsoCalendarDate`'s
  repr and `datetime`'s repr are the C `_datetime` module's, each change marked
  "Sagebrush: as C _datetime". `lib/datetime.py` is CPython 3.14's, unchanged.
- `lib/_string.py`: CPython 3.14's `_string` module, a C module there
  (`Objects/stringlib/unicode_format.h`: `MarkupIterator_next`,
  `parse_field`, `field_name_split`, `FieldNameIterator_next`), ported to
  Python, for `lib/string/__init__.py` (CPython 3.14's, unchanged).
- `lib/_csv.py`: CPython 3.14's `_csv` module, a C module there
  (`Modules/_csv.c`: its dialect checks, reader state machine, writer and
  dialect registry), ported to Python, for `lib/csv.py` (CPython 3.14's,
  unchanged).
- `lib/random.py`: CPython 3.14.10's `Lib/random.py`, changed (the PSF License's clause 3 on derivative works): in a
  reactive notebook's cell its generators start from the cell's seed, `choices` loops over a `range` and truncates with
  `int`, and `os`, `itertools`, `bisect` and `_collections_abc` are imported at first use, each change marked, without
  its timing test, fork hook and command line; `lib/_random_more.py`: the code of its longer distributions, unchanged,
  loaded at their first use;
  `src/runtime/modules.ts`'s `_random`: the interface, checks and messages of CPython 3.14's `_random` C module
  (`Modules/_randommodule.c`).
- `lib/pprint.py`: CPython 3.14's `Lib/pprint.py`, changed: without a
  `dataclasses` module no object is a dataclass.
- `lib/pickle.py`: CPython 3.14's `Lib/pickle.py`, changed: protocol 4's
  `STACK_GLOBAL` memoizes the module name by module (and, in `builtins`, by
  function or type), as CPython's identity of those strings, which
  Sagebrush's strings do not have, makes it (`_save_module_name`); its
  exceptions are `lib/_pickle.py`'s, as CPython's are its accelerator's.
- `lib/textwrap.py`: CPython 3.14's `Lib/textwrap.py`, changed: `wrap()`
  (and so `fill()` and `shorten()`) refuses text with characters beyond
  U+FFFF, which Sagebrush's strings count as two.
- `pyparse/`: the Python 3.14 parser, generated from CPython's
  `Grammar/python.gram`, `Grammar/Tokens` and `Parser/Python.asdl`
  (vendored in `pyparse/vendor/cpython`), with TypeScript ports of parts of
  CPython's `Parser/` directory, and a Unicode character-name table generated
  from Python's `unicodedata`.
- `src/runtime/casefold-data.ts`: a table of Python 3.14's `str.casefold()`
  (the Unicode 16.0.0 full case folding of `CaseFolding.txt`), generated from
  CPython's own `str.casefold` by `scripts/gen-casefold.py`.
- `src/runtime/unicodedata-tables.ts`: Unicode 16.0.0 character properties
  (general category, East Asian width, combining class) and normalization
  mappings, recorded from CPython 3.14's public `unicodedata` API by
  `scripts/gen-unicodedata.py`.
- `src/runtime/ops.ts`, `intTrueDiv`: int / int follows the scheme of
  CPython's `long_true_divide` (`Objects/longobject.c`): the shift, the two
  extra bits and the sticky bit, a single round to even at the result's
  precision (subnormals included), then exact scaling.
- `src/runtime/re.ts`, `translate` and `fixFlags`: the parse errors of
  CPython 3.14's `Lib/re/_parser.py` (`_parse_flags`, group references,
  repeats, `fix_flags`, with their messages and positions) ported, and
  `PatternError` as `Lib/re/_constants.py`'s; `src/runtime/re-shape.ts`
  follows the repeat and look-around semantics of `Modules/_sre/sre_lib.h`
  (`MAX_UNTIL`, `MIN_UNTIL`, `ASSERT`, `SUCCESS`'s `must_advance`) and the
  widths of `_parser.py`'s `getwidth` (no code of them is used there).
- `lib/collections/__init__.py`, `deque`: its iterators, mutation count
  and searches follow CPython 3.14's `Modules/_collectionsmodule.c`
  (`dequeiter_next`, `dequereviter_next`, `deque->state`, `deque_count`,
  `deque_contains`, `deque_index`, `deque_remove`); `src/runtime/types.ts`,
  `map`'s and `zip`'s strict, and `src/runtime/builtins.ts`, `min` and
  `max`, follow `Python/bltinmodule.c` (`map_next`, `zip_next`, `min_max`)
  (no code of them is used).
- `src/runtime/index.ts`, `syntaxErrorLines`: a SyntaxError's location lines
  (the file and line, the stripped line, carets from `offset` to `end_offset`)
  are ported from CPython 3.14's `Lib/traceback.py`
  (`TracebackException._format_syntax_error`).
- `src/runtime/pygamma.ts`: `math.gamma` and `math.lgamma`, ported from
  CPython 3.14's `Modules/mathmodule.c` (`m_tgamma`, `m_lgamma`, `m_sinpi`,
  `lanczos_sum` and their Lanczos coefficients).
- `src/runtime/builtins.ts`, `sum`: the compensated float and complex paths
  of CPython's `builtin_sum_impl` (`Python/bltinmodule.c`; Neumaier's
  algorithm).
- `src/runtime/modules.ts`, `math.fsum`, `math.remainder`, `math.isclose`,
  `math.modf` and `math.fmod`: ported from CPython 3.14's
  `Modules/mathmodule.c` (`math_fsum_impl` with Shewchuk's partials and its
  half-even correction, `m_remainder`, `math_isclose_impl`,
  `math_modf_impl`, `math_fmod_impl`); `src/runtime/ops.ts`, `floatDivmod`:
  `_float_div_mod` (`Objects/floatobject.c`).
- `src/runtime/modules.ts`, `math.sumprod`: ported from CPython 3.14's
  `Modules/mathmodule.c` (`math_sumprod_impl`, with its triple-length
  arithmetic `dl_sum`, `dl_mul`, `tl_fma` and `tl_to_d`); `fma`'s exact
  product error is Dekker's split, with the factors scaled by powers of two.
- `src/runtime/modules.ts`, `math.factorial`, `math.comb`, `math.perm` and
  `math.prod`: ported from CPython 3.14's `Modules/mathmodule.c`
  (`math_factorial` with `factorial_odd_part`, `factorial_partial_product`
  and `count_set_bits`; the argument checks of `math_comb_impl` and
  `math_perm_impl` and `perm_comb`'s recursive split; `math_prod_impl`'s
  exact-int path, here a balanced product).
- `src/runtime/complex.ts`, the `cmath` module: ported from CPython 3.14's
  `Modules/cmathmodule.c` (each function's special-value table, its
  large-argument formulas and its errno: `cmath_sqrt_impl`, `c_log`,
  `cmath_exp_impl`, the trigonometric, hyperbolic and inverse functions,
  `cmath_rect_impl`, `cmath_polar_impl`), with `_Py_c_quot` and `_Py_c_abs`
  (`Objects/complexobject.c`). The `**` of complex numbers is ported from
  `complex_pow`, `c_powi`, `c_powu` and `_Py_c_pow` there, with
  `_Py_c_prod`'s Annex G recovery and `_Py_ADJUST_ERANGE2`'s errno rules
  (`Include/internal/pycore_pymath.h`).
- `src/unparse.ts`: an expression as text, ported from CPython 3.14's
  `Python/ast_unparse.c` (its precedence levels and the spelling of each
  node), for the annotations of `from __future__ import annotations`.

### libexpat (MIT)

Copyright (c) 1997-2000 Thai Open Source Software Center Ltd\
Copyright (c) 2000      Clark Cooper <coopercc@users.sourceforge.net>\
Copyright (c) 2001-2025 Expat maintainers

- `lib/pyexpat.py`: the XML parser under `xml.parsers.expat` and `xml.etree`. Its tokenizer (`xmltok_impl.c`), the
  prolog's role machine (`xmlrole.c`) and its processing (`xmlparse.c`: the prolog and content processors,
  attributes and namespaces, attribute and entity values, the amplification accounting and the buffer's reparse
  deferral) are ported to Python from libexpat 2.9.0, as CPython 3.14.10 bundles it (`Modules/expat`); its name
  character tables are derived from `nametab.h`. The file carries this notice.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### pillar (MIT)

Copyright (c) 2020 pillar authors

- `lib/_rill/tibble.py`: how Rill's R mode prints a tibble. The number layout (significant figures, decimal and
  scientific notation), the columns' widths and how they shrink to fit, and the table's header, body and footer are
  ported to Python from pillar 1.11.1 (`R/sigfig.R`, `R/scientific.R`, `R/shaft-.R`, `R/shaft-simple.R`,
  `R/ctl_colonnade.R`, `R/ctl_new_pillar_list.R`, `R/title.R`, `R/type.R`, `R/utils.R`). The file carries this
  notice.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### NumPy (BSD 3-Clause)

`engine/algo-diffevol/src/stats.rs` (`sum`, from the pairwise summation in
`numpy/_core/src/umath/loops_utils.h.src`), `lib/matplotlib/pyplot.py` (`_linspace_edges` and `_uniform_bin`, a histogram's equal bins, from
`linspace` in `numpy/_core/function_base.py` and `histogram` in `numpy/lib/_histograms_impl.py`; and
`_pairwise_sum`, a sum as NumPy's, from its pairwise summation in `numpy/_core/src/umath/loops_utils.h.src`),
`lib/numpy/__init__.py` (`poly1d.__str__`, `_raise_power` and the legacy
polynomial routines, `poly`, `roots`, `polyint`, `polyder`, `polyfit`,
`polyval`, `polyadd`, `polysub`, `polymul` and `polydiv`, from
`numpy/lib/_polynomial_impl.py`; `common_type` and `mintypecode`, from
`numpy/lib/_type_check_impl.py`; `mgrid` and `ogrid` from NumPy's `nd_grid`,
`r_` and `c_` from its `AxisConcatenator`, and `ix_`, `index_exp`, `s_`,
`ndindex`, `ndenumerate` and `fill_diagonal` in `numpy/lib/_index_tricks_impl.py`,
`indices` from `numpy/_core/numeric.py`,
`block` from `numpy/_core/shape_base.py`, the complex-step points of `r_` and `c_`
as `linspace` computes them
(`numpy/_core/function_base.py`)), `lib/numpy/polynomial/` (NumPy's
`numpy/polynomial` package, its docstrings removed), `src/runtime/numpy.ts` (array printing;
complex powers, `cmul`, `cdiv` and `cpow`, from `npy_cpow` in
`numpy/_core/src/npymath/npy_math_complex.c.src`; the complex64 scalar product in float, `cmul32`, as NumPy's `nc_prod`
(`numpy/_core/src/umath/scalarmath.c.src`), the quotient `cdiv32` from its `CFLOAT` divide loop
(Smith's division), the reciprocal `crecip` and the complex64 multiply and square loops from
`numpy/_core/src/umath/loops.c.src` and `numpy/_core/src/umath/loops_arithm_fp.dispatch.c.src`,
their dispatch and scalar cache from `numpy/_core/src/umath/ufunc_object.c`,
`numpy/_core/src/multiarray/nditer_constr.c` and `numpy/_core/src/multiarray/nditer_api.c`,
and the `**` operator's
routes, `fastScalarPower`, from `fast_scalar_power` in
`numpy/_core/src/multiarray/number.c`; `arange`'s length and values, from
`_calc_length` and `PyArray_ArangeObj` in `numpy/_core/src/multiarray/ctors.c`
and the `@NAME@_fill` loops of `numpy/_core/src/multiarray/arraytypes.c.src`;
`linspace`'s arithmetic, from `numpy/_core/function_base.py`; the default
sort and argsort of object arrays, `objQuick` and `objHeap`, from `npy_quicksort`,
`npy_aquicksort`, `npy_heapsort` and `npy_aheapsort` in
`numpy/_core/src/npysort/quicksort_generic.cpp` and `heapsort.cpp`, with the
comparison of `OBJECT_compare` in `numpy/_core/src/multiarray/arraytypes.c.src`;
the shape that an inhomogeneous array's error names, `raggedAgain`, from `update_shape` and
`PyArray_DiscoverDTypeAndShape_Recursive` in `numpy/_core/src/multiarray/array_coercion.c`;
`searchsorted`'s search, `searchF64` there and `_search_numeric` in `lib/numpy/__init__.py`, from
`numpy/_core/src/npysort/binsearch.cpp`;
`gradient`, `cov` and `corrcoef` in `lib/numpy/__init__.py`, from `numpy/lib/_function_base_impl.py`, and `ediff1d`,
from `numpy/lib/_arraysetops_impl.py`;
and the
size in an array's MemoryError, from `_ArrayMemoryError._size_to_string` in
`numpy/_core/_exceptions.py`), `src/runtime/numpy_fft.ts` (whether `out=` shares the input's memory,
`mayShareMemory` and `mayHaveInternalOverlap`, from `solve_may_share_memory`, `solve_may_have_internal_overlap` and
their bounded Diophantine solver in `numpy/_core/src/common/mem_overlap.c`, by Pauli Virtanen),
`lib/numpy/_vectorize.py` (`np.vectorize`'s loop, from `vectorize` in `numpy/lib/_function_base_impl.py`; its
order of the elements, `_axes`, from `npyiter_find_best_axis_ordering` in `numpy/_core/src/multiarray/nditer_constr.c`),
`lib/numpy/_creation.py` (`linspace` of objects, from `numpy/_core/function_base.py`; `eye`, from
`numpy/lib/_twodim_base_impl.py`; `arange` of NumPy scalars and objects, from `_calc_length` and `PyArray_ArangeObj` in
`numpy/_core/src/multiarray/ctors.c`),
`lib/numpy/_nanfunctions.py` (the functions that skip NaNs, from `numpy/lib/_nanfunctions_impl.py`, and `nan_to_num`, from
`numpy/lib/_type_check_impl.py`), `lib/numpy/_manip.py` (the splits and `put_along_axis`, from
`numpy/lib/_shape_base_impl.py`), `lib/numpy/_npyio.py` (`savetxt`, `loadtxt`'s arguments, `NpzFile` and
the .npy files, from `numpy/lib/_npyio_impl.py` and `numpy/lib/_format_impl.py`), `lib/numpy/_on_demand.py` (`histogram`'s named rules, from
`numpy/lib/_histograms_impl.py`),
`lib/numpy/_parts.py` (`unwrap`, `trim_zeros`, `rollaxis`, `iscomplex`, `isreal`, `extract`, `compress` and `matrix_transpose`,
from `numpy/lib/_function_base_impl.py`, `numpy/lib/_type_check_impl.py`, `numpy/_core/numeric.py`,
`numpy/_core/fromnumeric.py`), `lib/numpy/_pad.py` (`pad`'s modes, from `numpy/lib/_arraypad_impl.py`),
`lib/numpy/lib/stride_tricks.py` (from `numpy/lib/_stride_tricks_impl.py`), `lib/numpy/_core/numeric.py`
(`_frombuffer`, from `numpy/_core/numeric.py`), and `isclose`, `clip`'s arguments, `real` and `imag` in
`lib/numpy/__init__.py` (from `numpy/_core/numeric.py`, `numpy/_core/_methods.py` and `numpy/lib/_type_check_impl.py`),
`lib/numpy/_einsum.py` (`einsum`'s and `einsum_path`'s parsers, the search for a path and the contraction of two operands by
matrix products, from `numpy/_core/einsumfunc.py`; that contraction came to NumPy from jcmgray/einsum_bmm, as its comment says,
and is taken here from NumPy's file only, not from that project; the words of the errors from `numpy/_core/src/multiarray/einsum.cpp`),
`lib/numpy/random.py` and `lib/numpy/_random_more.py` (the conversions, checks and their order, `choice` and the seeding), `src/runtime/numpy_random.ts`,
`src/runtime/ziggurat_data.ts` and `kernels/src/random.rs` (MT19937 with
NumPy's seeding, PCG64 with SeedSequence, and the distributions) follow
NumPy's code so that their output and random streams match NumPy's
exactly. NumPy's random module is dual licensed by its authors under the
University of Illinois/NCSA Open Source License and the BSD 3-Clause
license. The MT19937 and PCG64 generators are by Makoto Matsumoto and
Takuji Nishimura (BSD) and Melissa O'Neill (MIT OR Apache-2.0). The Philox generator is Copyright 2010-2012,
D. E. Shaw Research, all rights reserved, under the three conditions and the disclaimer below, with D. E. Shaw
Research in place of the NumPy Developers.

`src/runtime/libm.ts`'s `numpyLogf` (the float32 log) ports `simd_log_FLOAT`, NumPy's AVX2/FMA3
float32 log loop, from `numpy/_core/src/umath/loops_exponent_log.dispatch.c.src`, with its rational
coefficients from `numpy/_core/src/umath/npy_simd_data.h`, step for step, so that float32 logs round
as NumPy's.

`lib/_scipy_stats_py.py`'s `_partition` and `_introselect` (the trimmed
mean of `levene` and `fligner`) port `np.partition`'s selection with several
kth, `introselect_` with its median-of-3 and median-of-medians pivots, from
`numpy/_core/src/npysort/selection.cpp`, step for step, so that the
elements are left in NumPy's order.

```
Copyright (c) 2005-2025, NumPy Developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    * Redistributions of source code must retain the above copyright
       notice, this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above
       copyright notice, this list of conditions and the following
       disclaimer in the documentation and/or other materials provided
       with the distribution.

    * Neither the name of the NumPy Developers nor the names of any
       contributors may be used to endorse or promote products derived
       from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### pocketfft (BSD 3-Clause)

`src/runtime/pocketfft.ts` is a port of pocketfft's C++ header (`numpy/fft/pocketfft/pocketfft_hdronly.h`,
by Martin Reinecke, as vendored in NumPy 2.5.1): its plans, FFTPACK passes, Bluestein transform and twiddle
computation, operation by operation, with the unpacking of NumPy's loops (`numpy/fft/_pocketfft_umath.cpp`)
in `src/runtime/numpy_fft.ts`, so that `numpy.fft`'s results match NumPy's bit for bit. The WebAssembly
kernels' `kernels/pocketfft` ports its passes and Bluestein transform the same way, in Rust.

```
Copyright (C) 2010-2018 Max-Planck-Society
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice, this
  list of conditions and the following disclaimer in the documentation and/or
  other materials provided with the distribution.
* Neither the name of the copyright holder nor the names of its contributors may
  be used to endorse or promote products derived from this software without
  specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

**duccfft (BSD 3-Clause)**

`lib/scipy/fft.py` adapts the type I–III cosine and sine transforms and
root calculation from SciPy 1.18.1's duccfft (`fft.h` and `unity_roots.h`).
The BSD 3-Clause terms and disclaimer printed for pocketfft above also
apply to these portions, with the following copyright notices.

    Copyright (C) 2010-2026 Max-Planck-Society
    Copyright (C) 2019 Peter Bell
    Copyright (C) 2019-2021 Max-Planck-Society
    All rights reserved.

### ARPACK and arnaud (BSD 3-Clause)

The sparse eigenvalue and truncated SVD routines in `lib/scipy/sparse/linalg`
adapt the Lanczos and Arnoldi drivers of arnaud, SciPy 1.18.1's translation
of ARPACK, and SciPy's Python wrappers. The real Hessenberg QR iteration
follows LAPACK's DLAHQR (see the LAPACK notice below).

```
Author: Ilhan Polat
Copyright (C) 2025 SciPy developers

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 a. Redistributions of source code must retain the above copyright notice,
    this list of conditions and the following disclaimer.
 b. Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.
 c. Names of the SciPy Developers may not be used to endorse or promote
    products derived from this software without specific prior written
    permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY,
OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.

BSD Software License

Pertains to ARPACK and P_ARPACK

Copyright (c) 1996-2008 Rice University.
Developed by D.C. Sorensen, R.B. Lehoucq, C. Yang, and K. Maschhoff.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

- Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer listed
  in this license in the documentation and/or other materials
  provided with the distribution.

- Neither the name of the copyright holders nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### SciPy (BSD 3-Clause)

The linear algebra tutorial and docstring examples in
`test/scipy_linalg_cases.py` are adapted from SciPy 1.18.1 and the NumPy
2.5.1 `matrix_rank`, `kron` and `LinAlgError` examples (see the NumPy notice above).

The checks, messages and eigenvalue predicates of `qz` and `ordqz` in `lib/scipy/linalg.py` follow SciPy 1.18.1's
`scipy/linalg/_decomp_qz.py`, and the "docs" pencils in `test/scipy_qz_cases.py` are its docstring examples.

The sparse direct solver wrappers in `lib/scipy/sparse/linalg/_direct.py`
and list-of-lists operations in `lib/scipy/sparse/_arrays.py` adapt SciPy
1.18.1's `sparse/linalg/_dsolve/linsolve.py` and `sparse/_lil.py`. The
ordering and numerical factorization routines are independent implementations.

The operators of `lib/scipy/sparse/_arrays.py` (operand checks, broadcasting,
result classes and messages), its reductions, diagonal updates and resizing
adapt SciPy 1.18.1's `sparse/_base.py`, `_data.py`, `_compressed.py`,
`_coo.py`, `_dia.py`, `_dok.py`, `_bsr.py`, `_index.py` and `_sputils.py`, and
`lib/scipy/sparse/linalg/_operator.py` adapts `sparse/linalg/_interface.py`.

The filters, filter design, windows, splines, linear systems, waveforms
and spectral analysis in `lib/scipy/signal` adapt SciPy 1.18.1's
`scipy/signal` Python modules, identified at the top of each file.
The array operations use NumPy, including its FFTs. The compiled signal
kernels are replaced by Python and NumPy implementations and by the
typed-array loops in `src/runtime/signal.ts`. `upfirdn` in
`_filter.py` follows `scipy/signal/_upfirdn.py` and `_upfirdn_apply.pyx`,
which SciPy adapted from the "upfirdn" library, Copyright (c) 2009,
Motorola, Inc, under the same BSD 3-Clause terms.

`lib/scipy/fft.py` follows SciPy 1.18.1's `scipy/fft/_duccfft` wrappers
for argument handling, normalization and errors. `test/scipy_fft_examples.py`
adapts the FFT tutorial, its example plots and scipy.fft docstring examples.

`lib/scipy/cluster/hierarchy.py` adapts SciPy 1.18.1's `scipy/cluster/hierarchy`
(argument checks, messages, `ClusterNode` and the MATLAB conversions), and the kernel
`engine/algo-linkage` its `_hierarchy.pyx`, `_structures.pxi` and
`_hierarchy_distance_update.pxi`. `lib/_packs/diffevol.py` and the kernel
`engine/algo-diffevol` adapt `scipy/optimize/_differentialevolution.py`: the rules, the order
of the random draws and of the floating-point operations. Each kernel's PROVENANCE.md names
the functions; the licenses are in its folder.

`lib/scipy/ndimage.py` follows SciPy 1.18.1 (`scipy/ndimage`), including its
filter accumulation order, distance transforms and spline recursions. The
image tests include examples from its tutorial and docstrings.

Copyright (C) 2003-2005 Peter J. Verveer

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above
   copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided
   with the distribution.

3. The name of the author may not be used to endorse or promote
   products derived from this software without specific prior
   written permission.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR ``AS IS'' AND ANY EXPRESS
OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE
GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The NaN path for running ranks follows SciPy 1.18.1's
`scipy/ndimage/src/_rank_filter_1d.cpp` (MIT).

```
Copyright (c) 2011 ashelly.myopenid.com
Modified in 2024 by Gideon Genadi Kogan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

The callback order in `labeled_comprehension` follows NumPy 2.5.1's
indirect quicksort (`numpy/_core/src/npysort/quicksort.hpp`, under the
NumPy license above) and x86-simd-sort's AVX2 partition and sorting
network (under the following license).

```
BSD 3-Clause License

Copyright (c) 2022, Intel. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

`lib/scipy/constants` uses SciPy 1.18.1's `scipy/constants/_codata.py` and
`_constants.py` for its generated tables, lookups and conversions, and
its public namespaces and examples follow SciPy's `scipy.constants`.

`expm` in `lib/scipy/linalg.py` chooses its degree and scaling as SciPy 1.18.1's
`scipy/linalg/src/_matfuncs_expm.c` does (Al-Mohy and Higham's algorithm of
2009), and takes a triangular matrix's first two diagonals from the
exponentials themselves, as it does.

`lib/scipy/spatial/` adapts SciPy 1.18.1's spatial distance functions,
validation, pairwise kernels, k-d tree construction and queries, Procrustes
analysis and spherical interpolation (scipy/spatial/distance.py, src/,
_kdtree.py, _ckdtree.pyx, ckdtree/src/, _procrustes.py and _geometric_slerp.py).
The spatial tests include examples from that release's docstrings and
spatial tutorial. The directed Hausdorff algorithm follows _hausdorff.pyx,
Copyright (C) Tyler Reddy, Richard Gowers, and Max Linke, 2016.

`lib/_matlab_rk.py` (MATLAB mode's ode45 and ode23) takes both
Runge-Kutta pairs' coefficients, ode45's interpolant and the step size
control from SciPy's `scipy/integrate/_ivp/rk.py` and `common.py` (1.18,
BSD-3-Clause): the starting step (`select_initial_step`) and the step size
factors (0.9, at least 0.2, at most 10, no growth after a rejected step).

`lib/scipy/integrate.py` follows SciPy's `scipy/integrate`: `solve_ivp` and
its explicit Runge-Kutta solvers (`_ivp/ivp.py`, `rk.py`, `common.py`,
`base.py`: the step-size control, initial step, error norms, dense output
and event handling), DOP853's coefficients (`_ivp/dop853_coefficients.py`,
Hairer's), and the argument handling of `quad`, `nquad`, `odeint`,
`trapezoid`, `cumulative_trapezoid` and `simpson`. `src/runtime/rkode.ts`
is that Runge-Kutta solver's restart and steps for `ode.integrate`, in
TypeScript, statement by statement, which `ode` runs by default.

The dense Radau and BDF solvers in `lib/scipy/integrate.py` and
`lib/scipy/_ivp.py` port SciPy 1.18.1's `scipy/integrate/_ivp/radau.py`,
`bdf.py`, `common.py` and `base.py`, including the Newton iterations,
step and order control, dense output and numerical Jacobian.

`lib/scipy/_lsoda.py` is a Python port of SciPy 1.18.1's LSODA
(`scipy/integrate/src/lsoda.c`, its C rewrite of ODEPACK's DLSODA, with
`cfode`, `stoda`, `prja`, `solsy`, `intdy`, `ewset`, `vmnorm` and `fnorm`).
Its `odeint` driver, infodict, messages and public wrapper follow SciPy's
`scipy/integrate/_odepackmodule.c` and `_odepack_py.py`, preserving step
sequences, evaluation counts and results. The pinned source commit is
`e4e854eaa8f18d807cd3496028e257e36caa93cc`. The LU follows the documented
partial-pivoting algorithm in an experimentally pinned arithmetic order;
no OpenBLAS implementation was ported.
Sagebrush retains critical-time bounds in both directions and allocates
dense workspace only upon a switch to BDF; those established behaviors
take precedence where SciPy's wrapper differs.
`src/runtime/odeint.ts` is the same port in TypeScript, statement by
statement (the driver's loop, `lsoda`, `stoda` and their helpers), which
`odeint` runs by default.

`lib/scipy/special.py` follows SciPy 1.18's `scipy/special`: the argument
handling of `comb`, `perm` and `factorial` and the formula of `polygamma`
(`_basic.py`), `logsumexp`, `softmax` and `log_softmax` (`_logsumexp.py`),
and the formulas of `log_ndtr` (`_faddeeva.cxx`); its ufuncs' type
resolution, poles and domains follow SciPy's behaviour. Its integer-degree
polynomial evaluators, Gauss quadrature conventions and spherical Bessel
reflection follow SciPy 1.18.1's orthogonal_eval, _orthogonal and
_spherical_bessel modules. Additional scalar kernels are ported from
xsf, SciPy's special-function library (below).

The `gaussian_kde` class in `lib/scipy/stats.py` adapts SciPy 1.18.1's
`scipy/stats/_kde.py` (Copyright 2004-2005 by Enthought, Inc.) and
`_stats.pyx`. The integration routines in `lib/scipy/_kde_box.py` adapt
`scipy/stats/_qmvnt.py`, `_qmvnt_cy.pyx` and the bivariate normal integral
from `xsf/stats.h` (xsf license below). The multivariate normal integration
code carries the following notice.

```
Copyright (C) 2013, Alan Genz,  All rights reserved.
Python implementation is copyright (C) 2022, Robert Kern,  All rights
reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided the following conditions are met:
  1. Redistributions of source code must retain the above copyright
     notice, this list of conditions and the following disclaimer.
  2. Redistributions in binary form must reproduce the above copyright
     notice, this list of conditions and the following disclaimer in
     the documentation and/or other materials provided with the
     distribution.
  3. The contributor name(s) may not be used to endorse or promote
     products derived from this software without specific prior
     written permission.
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS
FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS
OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR
TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

`lib/_scipy_stats_py.py` follows SciPy 1.18's `scipy/stats`: the formulas
and argument handling of its statistics functions (`_stats_py.py` and
`_morestats.py`). `levene`, `bartlett` and `fligner` are ported step for
step from `_morestats.py`, with `trim_mean` from `_stats_py.py`, under a
port of the `_axis_nan_policy` decorator (`_axis_nan_policy.py`: sample
promotion, `axis` as an int, a tuple or None, `nan_policy`, empty samples
and `keepdims`). `fisher_exact` for 2x2 tables is ported from `_stats_py.py`,
with its binary search from `_binomtest.py`. The hypergeometric distribution
it uses is ported from Boost (below). `skew`, `kurtosis`, `sem`, `iqr`,
`zscore` (with `_xp_mean`, `_xp_var`, `_demean` and `_moment`), `rankdata`,
`pearsonr` (with its Fisher confidence interval), `spearmanr`, `kendalltau`
(with `_kendall_dis` from `_stats.pyx`) and `linregress` are ported step for
step from SciPy 1.18.1's `_stats_py.py`, under the same decorator (now with
paired samples, `too_small` and its NaN-propagation override); `iqr`'s
quantiles from `_quantile.py`; `spearmanr`'s `nan_policy='omit'` path and
`kendalltau`'s exact p-value from `_mstats_basic.py`; the result objects from
`scipy/_lib/_bunch.py`'s `_make_tuple_bunch`. The normality and Kolmogorov-Smirnov
tests follow SciPy 1.18.1's `_stats_py.py`, `_morestats.py`, `_stats_pythran.py`
and `_ksstats.py`, with the one-sided tail following XSF's
`include/xsf/cephes/kolmogorov.h`. Multiscale graph correlation follows
`_mgc.py` and the local correlations in `_stats.pyx`.
The warning defaults follow
`_warnings_errors.py` and the discrete quantile search in `lib/scipy/stats.py`
adapts `_drv2_ppfsingle` from `_distn_infrastructure.py`.

`lib/scipy/_lsq.py` follows SciPy 1.18.1's dense least-squares driver,
losses and trust-region reflective algorithm (`scipy/optimize/_lsq`).
`lib/scipy/_minpack.py` follows its `_root.py` and `_minpack_py.py`
and implements MINPACK's Powell hybrid and Levenberg-Marquardt routines
(hybrd, hybrj, lmdif and lmder, by Jorge J. Moré, Burton S. Garbow and
Kenneth E. Hillstrom).

This product includes software developed by the University of Chicago,
as Operator of Argonne National Laboratory.

```
Minpack Copyright Notice (1999) University of Chicago. All rights reserved

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer in the documentation
and/or other materials provided with the distribution.

3. The end-user documentation included with the redistribution, if any,
must include the following acknowledgment:

   "This product includes software developed by the University of Chicago,
   as Operator of Argonne National Laboratory.

Alternately, this acknowledgment may appear in the software itself, if and
wherever such third-party acknowledgments normally appear.

4. WARRANTY DISCLAIMER. THE SOFTWARE IS SUPPLIED "AS IS" WITHOUT WARRANTY
OF ANY KIND. THE COPYRIGHT HOLDER, THE UNITED STATES, THE UNITED STATES
DEPARTMENT OF ENERGY, AND THEIR EMPLOYEES: (1) DISCLAIM ANY WARRANTIES,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY IMPLIED WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE OR NON-INFRINGEMENT,
(2) DO NOT ASSUME ANY LEGAL LIABILITY OR RESPONSIBILITY FOR THE ACCURACY,
COMPLETENESS, OR USEFULNESS OF THE SOFTWARE, (3) DO NOT REPRESENT THAT USE
OF THE SOFTWARE WOULD NOT INFRINGE PRIVATELY OWNED RIGHTS, (4) DO NOT WARRANT
THAT THE SOFTWARE WILL FUNCTION UNINTERRUPTED, THAT IT IS ERROR-FREE OR THAT
ANY ERRORS WILL BE CORRECTED.

5. LIMITATION OF LIABILITY. IN NO EVENT WILL THE COPYRIGHT HOLDER, THE
UNITED STATES, THE UNITED STATES DEPARTMENT OF ENERGY, OR THEIR EMPLOYEES:
BE LIABLE FOR ANY INDIRECT, INCIDENTAL, CONSEQUENTIAL, SPECIAL OR PUNITIVE
DAMAGES OF ANY KIND OR NATURE, INCLUDING BUT NOT LIMITED TO LOSS OF PROFITS
OR LOSS OF DATA, FOR ANY REASON WHATSOEVER, WHETHER SUCH LIABILITY IS
ASSERTED ON THE BASIS OF CONTRACT, TORT (INCLUDING NEGLIGENCE OR STRICT
LIABILITY), OR OTHERWISE, EVEN IF ANY OF SAID PARTIES HAS BEEN WARNED OF THE
POSSIBILITY OF SUCH LOSS OR DAMAGES.
```

`brentq`, `brenth` and `ridder` in `lib/scipy/optimize.py` take the steps of
SciPy 1.18.1's `scipy/optimize/Zeros/brentq.c`, `brenth.c` and `ridder.c` (in
Python, with the absolute value `ridder.c` leaves out of its tolerance).

`lib/scipy/optimize.py` is SciPy 1.18's `scipy/optimize` code, docstrings
removed and adapted to Sagebrush's NumPy (no array-API layer, dense finite
differences only): `minimize`'s BFGS, CG and Nelder-Mead and
`minimize_scalar`'s Brent, bounded and golden methods (`_optimize.py`), the
Wolfe line searches (`_linesearch.py` and `_dcsrch.py`, itself a Python
translation of MINPACK-2's dcsrch and dcstep), `ScalarFunction`
(`_differentiable_functions.py`), the dense differences of `_numdiff.py`,
`OptimizeResult`'s printing (`scipy/_lib/_util.py`), `minimize` and
`minimize_scalar` (`_minimize.py`) and `Bounds` (`_constraints.py`), so that
iterates and counts are SciPy's. Its L-BFGS-B is a Python port of SciPy
1.18.1's `scipy/optimize/src/lbfgsb.c`, SciPy's C translation of L-BFGS-B
3.0 by Ciyou Zhu, Richard Byrd, Peihuang Lu, Jorge Nocedal and Jose Luis
Morales (BSD 3-Clause), with its BLAS and LAPACK calls as plain loops; its
driver, `fmin_l_bfgs_b` and `LbfgsInvHessProduct` follow SciPy's
`_lbfgsb_py.py`, whose wrapper is under this notice:

```
Copyright (c) 2004 David M. Cooke <cookedm@physics.mcmaster.ca>

Permission is hereby granted, free of charge, to any person obtaining a
copy of this software and associated documentation files (the "Software"),
to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

`lib/scipy/interpolate.py` is SciPy 1.18's `scipy/interpolate` code,
docstrings removed and adapted to Sagebrush's NumPy: `interp1d` and `PPoly`
(`_interpolate.py`), `_Interpolator1D` (`_polyint.py`) and
`CubicHermiteSpline`, `PchipInterpolator`, `pchip_interpolate` and
`CubicSpline` (`_cubic.py`), with `PPoly`'s evaluation, `fix_continuity`
and `integrate` (`_ppoly.pyx`) as numpy loops, so that results are SciPy's.
The Bernstein polynomials, real roots and Akima interpolators also follow
SciPy 1.18.1's `_interpolate.py`, `_ppoly.pyx` and `_cubic.py`.
`lib/scipy/_bsplines.py` and `lib/scipy/_fitpack.py` port the B-spline
algorithms and procedural interface from `_bsplines.py`, `_fitpack_py.py`,
`_fitpack_impl.py` and `src/__fitpack.cc`, including Paul Dierckx's FITPACK
(Netlib) as translated to C in SciPy 1.18.1's `src/dfitpack.c`.
The tridiagonal solve, band elimination and QR rotations follow LAPACK's
dgtsv, gbsv and dlartg, under LAPACK's
license:

```
Copyright (c) 1992-2023 The University of Tennessee and The University
                        of Tennessee Research Foundation.  All rights
                        reserved.
Copyright (c) 2000-2023 The University of California Berkeley. All
                        rights reserved.
Copyright (c) 2006-2023 The University of Colorado Denver.  All rights
                        reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

- Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer listed
  in this license in the documentation and/or other materials
  provided with the distribution.

- Neither the name of the copyright holders nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

The copyright holders provide no reassurances that the source code
provided does not infringe any patent, copyright, or any other
intellectual property rights of third parties.  The copyright holders
disclaim any liability to any recipient for claims brought against
recipient by any third party for infringement of that parties
intellectual property rights.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

`quad` in `lib/scipy/integrate.py` is a code translation, not only an
implementation of the published algorithm: `_qags`, `_qk21`, `_qk15i`,
`_qpsrt` and `_qelg` translate QUADPACK's Fortran routines dqagse/dqagie,
dqk21, dqk15i, dqpsrt and dqelg (R. Piessens, E. de Doncker-Kapenga,
C. Ueberhuber and D. Kahaner, 1983), keeping their routine structure,
1-based work arrays, control flow, constants and error counters, so that
values, error estimates and evaluation counts are SciPy's. QUADPACK is in
the public domain. The breakpoint and oscillatory extensions of `_qags`
and the weighted routines in `lib/scipy/_quadpack.py` port dqagpe,
dqawoe, dqawfe, dqawse, dqawce and their auxiliary rules from SciPy
1.18.1's C translation, `scipy/integrate/__quadpack.c`. The argument
handling and messages follow SciPy's `_quadpack_py.py`.

The following license covers the C translation and the AMOS routines
used for half-integer `jv` in `lib/scipy/special.py` (besj, seri, mlri
and gamln from SciPy 1.18.1's `xsf/amos/amos.h`).

```
Copyright (C) 2024 SciPy developers

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

a. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
b. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
c. Names of the SciPy Developers may not be used to endorse or promote
   products derived from this software without specific prior written
   permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY,
OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.
```

The SciPy wrapper license follows.

```
Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above
   copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided
   with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### ODEPACK (public domain)

The LSODA solver that `lib/scipy/_lsoda.py` and `src/runtime/odeint.ts`
port through SciPy is
A. C. Hindmarsh's and L. R. Petzold's DLSODA from ODEPACK (Lawrence
Livermore National Laboratory; the 12 November 2003 version at
https://netlib.org/odepack/). Work performed under the auspices of the
U.S. Department of Energy by the Lawrence Livermore National Laboratory
under contract No. W-7405-Eng-48. LLNL states that ODEPACK's solvers
"are in the public domain and are freely available"
(https://computing.llnl.gov/projects/odepack).

### scikit-learn (BSD 3-Clause)

`engine/algo-kmeans` follows the steps of scikit-learn 1.9.1's `sklearn/cluster/_kmeans.py`
and `_k_means_common.pyx` (the stop rules, the relocation of empty clusters, greedy
k-means++), and one function of `engine/algo-linkage` its `sklearn/cluster/_agglomerative.py`
(the numbering of flat clusters); their PROVENANCE.md files name the functions.

`engine/skltree` (`src/rng.rs`, `src/sort.rs`, `src/partition.rs`, and the
tree code that builds on them) ports scikit-learn 1.9.1's C-level tree code
line by line, to preserve scikit-learn's random draws, sorting order and
dense-partitioning behavior for the decision-tree kernel: the XorShift `our_rand_r`
and `rand_int` (`sklearn/utils/_random.pxd`, `sklearn/tree/_utils.pyx`),
`simultaneous_sort` (`sklearn/utils/_sorting.pyx`) and the dense partitioner
(`sklearn/tree/_partitioner.pyx`).  Each ported file names the files and
functions it follows.

```
BSD 3-Clause License

Copyright (c) 2007-2026 The scikit-learn developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### Pillow (MIT-CMU licence, HPND)

The optional package `optional/pil` (Sagebrush's `PIL`) ports parts of
Pillow 12.3.0 (github.com/python-pillow/Pillow, tag 12.3.0): its resampling,
reducing and mode conversions (`src/libImaging/Resample.c`, `Reduce.c`,
`Geometry.c`, `Convert.c`), the pixel rules of `src/_imaging.c`, and parts of
`src/PIL/Image.py`, `PngImagePlugin.py` and `ImageColor.py`, and the file
format tests (`_accept`) of its image plugins.
`optional/pil/NOTICE.md` lists each file and function; the package ships the
licence as `PIL/_pil_license.py`.

```
The Python Imaging Library (PIL) is

    Copyright © 1997-2011 by Secret Labs AB
    Copyright © 1995-2011 by Fredrik Lundh and contributors

Pillow is the friendly PIL fork. It is

    Copyright © 2010 by Jeffrey 'Alex' Clark and contributors

Like PIL, Pillow is licensed under the open source MIT-CMU License:

By obtaining, using, and/or copying this software and/or its associated
documentation, you agree that you have read, understood, and will comply
with the following terms and conditions:

Permission to use, copy, modify and distribute this software and its
documentation for any purpose and without fee is hereby granted,
provided that the above copyright notice appears in all copies, and that
both that copyright notice and this permission notice appear in supporting
documentation, and that the name of Secret Labs AB or the author not be
used in advertising or publicity pertaining to distribution of the software
without specific, written prior permission.

SECRET LABS AB AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
SOFTWARE, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS.
IN NO EVENT SHALL SECRET LABS AB OR THE AUTHOR BE LIABLE FOR ANY SPECIAL,
INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE
OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

### ipywidgets (BSD 3-Clause)

`lib/ipywidgets`' selection widgets (Dropdown, RadioButtons, ToggleButtons,
Select, SelectionSlider, SelectMultiple, SelectionRangeSlider) port ipywidgets
8.1.8's `_Selection`, `_MultipleSelection` and `_MultipleSelectionNonempty`
(`ipywidgets/widgets/widget_selection.py`): `_exhaust_iterable`,
`_make_options`, and its rules for options, value, index and label.
`test/fixtures/ipywidgets-selection-oracle.json` holds ipywidgets 8.1.8's own
traces of generated programs, made by `test/ipywidgets_selection_oracle.py`.

```
Copyright (c) 2015 Project Jupyter Contributors
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### seaborn (BSD 3-Clause)

The CPython fallback distributes the unmodified seaborn 0.13.2 wheel (BSD 3-Clause).

`lib/seaborn` follows seaborn 0.13.2's statistics and defaults for the subset it
has: its histogram bins (`seaborn/_stats/counting.py`), its KDE settings
(`seaborn/_statistics.py`), its categorical plots' widths, jitter and
violin scaling and its swarm placement (`seaborn/categorical.py`), its
plotting contexts' sizes (`seaborn/rcmod.py`), and the colors of its six named
palettes (deep, muted, pastel, bright, dark and colorblind, as
`seaborn/palettes.py` lists them). `lib/seaborn/_cm.py` is data from seaborn
0.13.2: the 256 RGB colors of each of its colormaps rocket and icefire (the
defaults of `heatmap`), as seaborn's `seaborn/cm.py` lists them, written by
`scripts/seaborn_cm_gen.py`.

```
Copyright (c) 2012-2023, Michael L. Waskom
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the project nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

The husl, light: and dark: palettes of `lib/seaborn` follow seaborn's HUSL
color conversions (`seaborn/external/husl.py`, from husl-python 2.1.0,
github.com/husl-colors/husl-python, now hsluv-python), ported under the MIT
License:

```
Copyright (c) 2015 Alexei Boronine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### SymPy (BSD 3-Clause)

`lib/sympy`'s `symbols` splits its names as SymPy 1.14.0's `symbols` does, ported from `sympy/core/symbol.py`:
commas, spaces, the escapes for literal characters, the ranges, and when a tuple is returned.

`lib/sympy`'s `round` of an exact number follows SymPy 1.14.0's `Expr.round` (`sympy/core/expr.py`): the
significant digits of its result and when it is a whole number's Float, as SymPy computes them.

`lib/sympy`'s `//`, `%` and `divmod` of a Float below the normal range are ported from SymPy 1.14.0's `Float.__mod__`
and `Number.__divmod__` (`sympy/core/numbers.py`) and mpmath's `mpf_mod` (mpmath 1.3.0, BSD 3-Clause, the
remainder of the exact values rounded to 53 bits).

`lib/sympy`'s sums, products and powers with `oo` and `-oo` follow SymPy 1.14.0's `Infinity` (`sympy/core/numbers.py`),
`Add.flatten` (`sympy/core/add.py`), `Mul.flatten` (`sympy/core/mul.py`) and `Pow` (`sympy/core/power.py`).

```
Copyright (c) 2006-2023 SymPy Development Team

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

  a. Redistributions of source code must retain the above copyright notice,
     this list of conditions and the following disclaimer.
  b. Redistributions in binary form must reproduce the above copyright
     notice, this list of conditions and the following disclaimer in the
     documentation and/or other materials provided with the distribution.
  c. Neither the name of SymPy nor the names of its contributors
     may be used to endorse or promote products derived from this software
     without specific prior written permission.


THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.
```

### libmpdec 2.5.1 (BSD 2-Clause), in lib/_pydecimal.py

`lib/_pydecimal.py`'s `Decimal._power_int_libmpdec` ports libmpdec's integer power (`_mpd_qpow_int`, `_mpd_qpow_uint`,
`_mpd_qpow_mpd`) and its overflow and underflow test (`_qcheck_pow_bounds`, `_lower_bound_zeta`), from
`Modules/_decimal/libmpdec/mpdecimal.c` as CPython 3.14 bundles it (libmpdec 2.5.1), so that integer powers come out as
the C `decimal` module's (pinned against CPython 3.14.10 with libmpdec 4.0.0).

```
Copyright (c) 2008-2020 Stefan Krah. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED.  IN NO EVENT SHALL THE AUTHOR OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS
OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF
SUCH DAMAGE.
```

### mpmath's mpf_mod and from_man_exp (BSD 3-Clause), in lib/sympy and src/runtime/mpcore.ts

`lib/sympy`'s `%` of a Float below the normal range follows mpmath 1.3.0's `mpf_mod` (`mpmath/libmp/libmpf.py`), as
SymPy uses it: the floor remainder of the exact values, rounded to 53 bits, and a positive dividend below 1/2 modulo an
integer 0 left as it is.
`src/runtime/mpcore.ts`'s `mpzOf` reads `from_man_exp`'s mantissa as mpmath 1.3.0's `MPZ(man)` does
(`mpmath/libmp/libmpf.py`), and the overlay of `packages/pypi-mpmath` keeps mpmath's own cutoffs and
conversions (see mpmath 1.3.0 below).

```
Copyright (c) 2005-2021 Fredrik Johansson and mpmath contributors

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

  a. Redistributions of source code must retain the above copyright notice,
     this list of conditions and the following disclaimer.
  b. Redistributions in binary form must reproduce the above copyright
     notice, this list of conditions and the following disclaimer in the
     documentation and/or other materials provided with the distribution.
  c. Neither the name of the copyright holder nor the names of its
     contributors may be used to endorse or promote products derived
     from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.
```

### xsf (BSD 3-Clause, SciPy's special-function library)

`lib/scipy/special.py` ports functions of xsf
(github.com/scipy/xsf, commit b6cb4259): `binom`'s algorithm
(`include/xsf/binom.h`), the integer-degree Legendre polynomial,
`eval_legendre_l` (`include/xsf/orthogonal_eval.h`), Cephes's `ndtr` approximation
(`include/xsf/cephes/ndtr.h`), and `ndtri` with its coefficients (`include/xsf/cephes/ndtri.h`, as SciPy 1.18.1 carries it).

The additional routines in `lib/scipy/special.py` and
`lib/scipy/_special_kernels.py` follow SciPy 1.18.1's xsf headers
`legendre.h`, `sph_bessel.h` and the Cephes headers `airy.h`,
`expn.h`, `fresnl.h`, `ellpj.h`, `ellik.h`, `ellie.h`,
`scipy_iv.h` and `struve.h`, including the polynomial coefficients.
Cephes copyright 1984, 1985, 1987, 1989, 1993, 2000 Stephen L. Moshier.
Incomplete elliptic integrals copyright 2014 Eric W. Moore.
Modified Bessel functions copyright 2009 Pauli Virtanen (SciPy license)
and copyright 2006 Xiaogang Zhang (Boost Software License 1.0 below).

`src/runtime/hyp2f1.ts` takes the order of its tests at special points, and the
values there, from the Cephes header `hyp2f1.h` (`special` and `first`); the
numerical method is Sagebrush's own.

For the Struve function:

```
Copyright (C) 2013  Pauli Virtanen

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

a. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
b. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
c. Neither the name of Enthought nor the names of the SciPy Developers
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY,
OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.
```

`lib/_special_ibeta.py` (the incomplete beta function, its inverse and the
incomplete gamma function's inverse): its power series and its two continued
fractions (`_betainc_series`, `_betainc_frac`) follow Cephes's `incbet`
(`include/xsf/cephes/incbet.h`: pseries, incbcf, incbd and the choice among
them) closely. Its methods for large parameters are DiDonato and Morris's,
from their paper ("Significant digit computation of the incomplete beta
function ratios", ACM TOMS 18, 1992): the cancellation-free prefactor, the
expansion for large a and the continued fraction in lambda, derived from the
mathematics and written in Sagebrush's own form, not translated from the
paper's Fortran (Algorithm 708). The inverses are Sagebrush's. Their starting
values are from A&S 26.2.12, 26.2.23, 26.2.29 and 26.4.17, DLMF 5.5.2, 5.7.3,
5.11, 8.7.1, 8.9.2, 8.11.2 and 8.17.7, and from derivations given beside them.

`lib/_special.py`'s `_erf_c` near the imaginary axis uses the Taylor
polynomials of `taylor_erfi` in xsf's `include/xsf/faddeeva.h`, Steven G.
Johnson's Faddeeva package:

```
Copyright (c) 2012 Massachusetts Institute of Technology

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

The next licence is xsf's own.

```
BSD 3-Clause License

Copyright (c) 2024, SciPy

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### Boost.Math (Boost Software License 1.0, as SciPy carries it)

The binomial tails and quantile in `lib/scipy/stats.py` and float32 Student
and F tails in `lib/_scipy_stats_py.py` adapt Boost.Math's `binomial.hpp`,
`inv_discrete_quantile.hpp`, `students_t.hpp`, `fisher_f.hpp`, `beta.hpp`,
`gamma.hpp`, `lanczos.hpp` and `fraction.hpp`. Copyright John Maddock
2005–2007, 2013–2020, Paul A. Bristow 2006–2007, 2012–2014, 2017,
Thomas Mang 2012, Nikhar Agrawal 2013–2014 and Christopher Kormanyos
2013–2014, 2020.

`lib/_scipy_stats_py.py`'s hypergeometric pmf, cdf and sf (`_hg_pdf` and
`_hg_cdf`, for `fisher_exact`) port Boost.Math's
`boost/math/distributions/detail/hypergeometric_pdf.hpp` (the factorial
and prime-power evaluations) and `hypergeometric_cdf.hpp`, as SciPy 1.18.1
carries them in `subprojects/boost_math`. Copyright 2008 Gautam Sewani and
John Maddock.

```
Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

### matplotlib (matplotlib License, PSF-based)

`lib/_graphics.py` follows matplotlib's code (3.11) so that the axes'
ticks and limits match matplotlib's: `mpl_ticks` is `MaxNLocator`'s tick
placement as `AutoLocator` uses it (`scale_range`, `_Edge_integer`, the
staircase of steps 1, 2, 2.5, 5, 10), `_mpl_nonsingular` is
`matplotlib.transforms.nonsingular`, and `lib/matplotlib/pyplot.py`'s
`_tick_bins` is `Axis.get_tick_space`. The changes made to matplotlib's code
(clause 3 below): it is rewritten in plain Python without NumPy, for one
axis at a time, without the locator's other options (`integer`,
`symmetric`, `prune`, other steps) and without its classic or
round-numbers modes. The named colors of `lib/matplotlib/colors.py`
(`CSS4_COLORS`) are the CSS Color Module's, as matplotlib lists them.
`lib/mpl_toolkits/mplot3d/` follows matplotlib's `mpl_toolkits.mplot3d` (3.11.1) so that a 3-D Axes is drawn
as matplotlib draws it: `_proj.py` is its projection (`proj3d.world_transformation`, `_view_axes`,
`_view_transformation_uvw`, `_persp_transformation`, `_ortho_transformation`, `Axes3D.get_proj` and
`set_box_aspect`), the box's panes, axis lines, ticks and labels (`axis3d.Axis._get_coord_info`,
`_get_axis_line_edge_points`, `_draw_ticks`, `_draw_labels`, `draw_grid`, `active_pane`), and a surface's patches
and shading (`cbook._array_perimeter`, `art3d._generate_normals`, `_shade_colors`); `axes3d.py` and `art3d.py` its
`plot_surface`, `plot_wireframe`, autoscaling (`auto_scale_xyz`, `autoscale_view`) and depth order; and
`lib/_graphics.py`'s `mpl_ticks(three_d=True)` the 3-D step of `MaxNLocator._raw_ticks`. The changes
made: rewritten in plain Python without NumPy, for a vertical z axis and linear scales only.
`lib/matplotlib/pyplot.py`'s `_hist_many` follows matplotlib 3.11.1's `Axes.hist` for several datasets: one
set of bins from all of them, the counts stacked as running sums, and the bars side by side in 0.8 of a bin or
stacked; rewritten in plain Python.
`lib/matplotlib/_bars.py`'s `bar_draw` (with `_bar_container`, `_bar_sizes` and `_hist_boxes`) and
`lib/matplotlib/container.py`'s `Container` and `BarContainer` follow matplotlib 3.11.1's `Axes.bar`, `Axes.barh`, the
bars of `Axes.hist` and `container.py` (ported): the order and names of the checks, each bar's numbers, colors and
label, and the container's members. The changes made: rewritten for Python lists, the bars drawn together, everything
refused before anything is drawn, no callbacks, and dates refused (no unit conversion).
`lib/matplotlib/pyplot.py`'s limits (`Axes._request`, `_unstale`, `autoscale_view`, `_autoscale_axis`, `_set_lim`,
`margins` and what they use) follow matplotlib 3.11.1's `_AxesBase` (`_request_autoscale_view`, `_unstale_viewLim`,
`autoscale_view`, `margins`, `set_xmargin`, `cla`) and `Axis._set_lim`, and `lib/_graphics.py`'s
`_mpl_log_autoscale_fixed` its log locator's `nonsingular` for an axis with fixed ticks: which axes are stale, what
autoscales them, sticky edges and the Axes sharing them. The changes made: rewritten in plain Python for Sagebrush's
primitives, without units.
`lib/matplotlib/_fill_between.py`'s `_fill_between_rings` is ported from matplotlib 3.11.1's `fill_between`
(`FillBetweenPolyCollection._make_verts`, `_get_data_mask`, `_validate_shapes`, `_make_verts_for_region`,
`_get_interpolating_points` and `cbook`'s `contiguous_regions` and `pts_to_prestep`, `pts_to_poststep` and
`pts_to_midstep`), so that its polygons are matplotlib's. The changes made: rewritten for Python lists, a point's
values not finite left out where matplotlib masks them, and strings and dates refused (no unit conversion).
`lib/matplotlib/pyplot.py`'s `errorbar` (with `_errorevery_mask`, and `_errorbar_bars` and `_eb_errors` in
`lib/matplotlib/_errorbar.py`) follows
matplotlib 3.11.1's `Axes.errorbar` and `Axes._errorevery_to_mask` (ported): the errors broadcast to (2, N),
their checks, each bar's ends as the data plus or minus its errors with a limit's side at the data, the caps
and carets, and the order of the container's members. The changes made: rewritten for Python lists (NumPy's
object-array arithmetic done item by item), and strings and dates refused (no unit conversion).
`lib/matplotlib/gridspec.py` follows matplotlib 3.11.1's `gridspec.py` (`GridSpecBase.get_grid_positions`,
`SubplotSpec`, `GridSpecFromSubplotSpec`), rewritten in plain Python for Sagebrush's own Axes.
`lib/matplotlib/_names.py` lists the public names of matplotlib 3.11's
`Axes`, `Figure` and `pyplot` (written by `test/mpl_names_gen.py`), so that
an AttributeError can say which of them Sagebrush does not have yet.
`lib/matplotlib/_rckeys.py` is data from matplotlib 3.11.1: the name and
default value of each of its 339 rc parameters, as
`matplotlib.rcParamsDefault` gives them (from matplotlib's
`lib/matplotlib/mpl-data/matplotlibrc` and `lib/matplotlib/rcsetup.py`),
written by `test/mpl_rckeys_gen.py`; no code is copied.
`lib/matplotlib/style/_library.py` is data from matplotlib 3.11.1: the rc
settings of its style files, as `matplotlib.style.library` reads them,
written by `test/mpl_styles_gen.py`; no code is copied. Each is
`lib/matplotlib/mpl-data/stylelib/<name>.mplstyle` at matplotlib's tag
v3.11.1, distributed under the matplotlib License below (matplotlib's
`LICENSE/` directory has no other licence for these files; its
`LICENSE_SOLARIZED` covers `Solarize_Light2`, which Sagebrush does not
ship). Their own attributions, kept in `_library.py` (`HEADERS`):
`bmh.mplstyle` ("Author: Cameron Davidson-Pilon, original styles from
Bayesian Methods for Hackers"), `fivethirtyeight.mplstyle` ("Author:
Cameron Davidson-Pilon, replicated styles from FiveThirtyEight.com"),
`ggplot.mplstyle` ("from https://everyhue.me/posts/sane-color-scheme-for-matplotlib/"),
`classic.mplstyle` ("Classic matplotlib plotting style as of v1.5"), and
the sixteen `seaborn-v0_8*.mplstyle` files ("Seaborn common parameters",
"Seaborn deep palette", "Seaborn notebook context" and the like: the
seaborn styles matplotlib ships, which it renamed `seaborn-v0_8-*` in 3.6).
`lib/matplotlib/table.py` ports from matplotlib 3.11.1's
`lib/matplotlib/table.py` (original code copyright 2004 John Gill and John
Hunter; subsequent changes the Matplotlib development team): the automatic
font size (`Cell.auto_set_font_size`, `Table._auto_set_font_size`), the
automatic column width, the cell text position (`Cell._set_text_position`)
and `table()`'s DataFrame handling and `fontsize=`. Changes: text widths are
Sagebrush's estimate, not FreeType's; the font-size loop jumps to near where
matplotlib's steps of 1 stop; text past 2**15 pixels is refused.
`lib/matplotlib/text.py`'s `_font_size` ports `FontProperties.set_size` and
`font_scalings` from matplotlib 3.11.1's `lib/matplotlib/font_manager.py`.
`lib/matplotlib/__init__.py`'s `_v_fontsize` is `validate_fontsize` from matplotlib 3.11.1's
`lib/matplotlib/rcsetup.py`.

`lib/matplotlib/pyplot.py`'s `Axes.axis` is ported from matplotlib 3.11.1's `_AxesBase.axis`: its forms (a list of
four, `xmin=`...`ymax=`, a bool, `'on'`/`'off'` and the string options), their order of autoscaling and aspect, and its
error messages. The changes (clause 3 below): rewritten over Sagebrush's limits and autoscaling, `emit=` read from the
keywords, no 3-D `zmin`/`zmax`. `lib/matplotlib/__init__.py`'s `_v_titleloc` follows matplotlib 3.11.1's
`rcsetup.ValidateInStrings` for `axes.titlelocation` (the value kept as the location it equals).
`lib/matplotlib/pyplot.py`'s scatter collection getters (`_scatter_getters`, `_scatter_rows`, `_unfilled`) are
ported from matplotlib 3.11.1's `Axes.scatter`, `MarkerStyle.is_filled` and `PathCollection`'s color handling
(`to_rgba_array`, the colormap call with alpha): the filled markers, the rule that a line-only marker takes the face
color as its edge with matplotlib's warning, alpha replacing each color's own, and the colormap's bad color for a
point left out. The changes (clause 3 below): rewritten over Sagebrush's colors and norms, without masked arrays
(a left-out point's value is NaN for matplotlib's Colormap call) and without matplotlib's draw-time color cache.
`lib/matplotlib/_axes_props.py` (an Axes' properties, given to its `set` or where it is made), `_steps.py`
(`drawstyle=`) and `_live.py`'s `contour_grid` (`origin=` and `extent=`) are ported from matplotlib 3.11.1's
`_AxesBase.__init__`, `Artist._update_props`, `Line2D.set_drawstyle` and `QuadContourSet._contour_args`: their orders,
rules and error messages. The changes (clause 3 below): rewritten over Sagebrush's axes options, and values Sagebrush
can't draw refused.
`lib/matplotlib/_boxstyles.py` (the outlines of a text's `bbox=`: circle, ellipse, larrow, rarrow, darrow, round4,
sawtooth and roundtooth) is ported from matplotlib 3.11.1's `patches.BoxStyle`: their parameters, defaults and error
messages. The changes (clause 3 below): rewritten to give an SVG path instead of a `Path`.

Copyright (c) 2012- Matplotlib Development Team; All Rights Reserved

```
License agreement for matplotlib versions 1.3.0 and later
=========================================================

1. This LICENSE AGREEMENT is between the Matplotlib Development Team
("MDT"), and the Individual or Organization ("Licensee") accessing and
otherwise using matplotlib software in source or binary form and its
associated documentation.

2. Subject to the terms and conditions of this License Agreement, MDT
hereby grants Licensee a nonexclusive, royalty-free, world-wide license
to reproduce, analyze, test, perform and/or display publicly, prepare
derivative works, distribute, and otherwise use matplotlib
alone or in any derivative version, provided, however, that MDT's
License Agreement and MDT's notice of copyright, i.e., "Copyright (c)
2012- Matplotlib Development Team; All Rights Reserved" are retained in
matplotlib  alone or in any derivative version prepared by
Licensee.

3. In the event Licensee prepares a derivative work that is based on or
incorporates matplotlib or any part thereof, and wants to
make the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to matplotlib .

4. MDT is making matplotlib available to Licensee on an "AS
IS" basis.  MDT MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, MDT MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF MATPLOTLIB
WILL NOT INFRINGE ANY THIRD PARTY RIGHTS.

5. MDT SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF MATPLOTLIB
 FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR
LOSS AS A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING
MATPLOTLIB , OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF
THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. Nothing in this License Agreement shall be deemed to create any
relationship of agency, partnership, or joint venture between MDT and
Licensee.  This License Agreement does not grant permission to use MDT
trademarks or trade name in a trademark sense to endorse or promote
products or services of Licensee, or any third party.

8. By copying, installing or otherwise using matplotlib ,
Licensee agrees to be bound by the terms and conditions of this License
Agreement.
```

### plotly.py 7.1.0 (MIT)

The CPython fallback distributes the unmodified plotly 7.2.0 wheel (MIT).

`lib/plotly/express/__init__.py`'s `Figure.update_traces` is ported from plotly.py 7.1.0's
`BaseFigure.update_traces`, `select_traces`, `_selector_matches` and `_perform_update` and
`BasePlotlyType.update` and `_vals_equal` (`plotly/basedatatypes.py`): the selector forms, patch then keywords, every key
checked before any is set, the merge into a line or marker, `overwrite`. `lib/plotly/_validators.py`
is ported from its `_plotly_utils/basevalidators.py` (the number, boolean, string, enumeration, flaglist,
color, data array and compound validators, their messages and the named colors) and
`_plotly_utils/utils.py` (`levenshtein`, `find_closest_string`). The changes made: only the properties
of a scatter3d trace that Sagebrush's plotly draws have validators, and per-point arrays are refused.
The property names listed are plotly 7.1.0's. `lib/plotly/_template_plotly.py` is plotly.py 7.1.0's default template
(`plotly/package_data/templates/plotly.json`) as a Python literal, and `lib/plotly/io/__init__.py`'s `to_json` and
`write_json` are ported from its `plotly/io/_json.py` (`to_json`, `to_json_plotly`, `write_json`, `_safe`): the json
engine's output, compact or indented by 2, with `<`, `>` and `/` escaped.

```
MIT License

Copyright (c) 2016-2026 Plotly Technologies Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### Dragon4 (MIT, Ryan Juckett's, as NumPy has it)

`src/runtime/numpy.ts` (`dragon4Positional`, `dragon4Scientific` and their
digit rules, and `shortestF32`, a float32's shortest digits by Dragon4's
unique mode) follows NumPy's `numpy/_core/src/multiarray/dragon4.c`: the
formatting of `FormatPositional` and `FormatScientific` (NumPy's rewrite,
BSD 3-Clause as above) and the digits `Dragon4` produces (cutoffs,
`min_digits`, rounding half to even, carries), which is Ryan Juckett's
Dragon4 as modified in NumPy, used under the MIT license with his
permission:

```
Copyright (c) 2014 Ryan Juckett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to
deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
IN THE SOFTWARE.
```

### Arm Optimized Routines (MIT, as glibc's exp, log, pow and powf)

`src/runtime/libm.ts`, `src/runtime/exp_data.ts`, `src/runtime/log_data.ts`,
`src/runtime/pow_data.ts` and `kernels/src/libm.rs` port the exp, log and pow
of Arm's Optimized Routines (as used by glibc), with their tables, and
`src/runtime/libm.ts` its powf (`math/powf.c`, with the tables of
`math/powf_log2_data.c` and `math/exp2f_data.c`). Optimized Routines is licensed
"MIT OR Apache-2.0 WITH LLVM-exception"; Sagebrush uses it under MIT.

```
Copyright (c) 2017-2026 Arm Limited.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### fdlibm (log1p, and the elementary functions of fdlibm.ts)

`src/runtime/libm.ts` and `kernels/src/libm.rs` port fdlibm's log1p (as in
glibc's `sysdeps/ieee754/dbl-64/s_log1p.c`). `glibcLog1pf` is its float version, `s_log1pf.c` as
NetBSD's, OpenBSD's and newlib's libm have it under the same notice (conversion to float by
Ian Lance Taylor, Cygnus Support, ian@cygnus.com). `src/runtime/fdlibm.ts` ports
fdlibm's sin, cos, tan, asin, acos, atan, atan2, exp, expm1, log, log2, log10,
log1p, sinh, cosh, tanh, asinh, acosh, atanh and hypot (most through the Rust
libm crate and musl, below).

```
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

### The Rust libm crate, musl and CORE-MATH (MIT)

`src/runtime/fdlibm.ts` is ported line by line from the Rust libm crate 0.2.16
("available for use under the MIT license"), whose functions come from musl
libc and FreeBSD's msun (fdlibm, above) and, for cbrt, from the CORE-MATH
project (MIT). `bench/libm-oracle` compiles the crate to check the port.

```
Copyright (c) 2018 Jorge Aparicio
Copyright © 2005-2020 Rich Felker, et al. (musl libc)
Copyright (c) 2021-2022 Alexei Sibidanov (CORE-MATH's cbrt)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

musl's notice for its math library: "Much of the math library code
(src/math/* and src/complex/*) is Copyright © 1993,2004 Sun Microsystems or
Copyright © 2003-2011 David Schultz or Copyright © 2003-2009 Steven G. Kargl or
Copyright © 2003-2009 Bruce D. Evans or Copyright © 2008 Stephen L. Moshier or
Copyright © 2017-2018 Arm Limited and labelled as such in comments in the
individual source files. All have been licensed under extremely permissive
terms."

### marimo (Apache-2.0)

`src/dataflow.ts`, which finds the names a notebook cell defines and
references, is a port of marimo's `ScopedVisitor` (`marimo/_ast/visitor.py`,
github.com/marimo-team/marimo) to TypeScript, so that the reactive notebook
has marimo's semantics. `test/marimo_oracle.py` runs marimo itself to check
the port. `src/notebook-graph.ts` and `src/notebook-reactive.ts` follow
marimo's dependency graph and runtime (`marimo/_runtime/dataflow`,
`runtime.py`), `test/marimo_graph_oracle.py` checking the graph; and
`web/notebook/marimo.js` reads and writes marimo's notebook format, checked
by `test/marimo_format_oracle.py`. marimo is under the Apache License, Version 2.0
([LICENSE-APACHE](LICENSE-APACHE)).

```
Copyright 2026 Marimo. All rights reserved.
```

### DejaVu Sans (Bitstream Vera and Arev font licenses)

The PNG module (engine/raster, wasm/sagebrush-raster.wasm) draws text with
glyph outlines, advances and kerning taken from DejaVu Sans and DejaVu Sans
Bold 2.35 (as matplotlib ships them), for Latin-1, Greek and some common
symbols: engine/raster/glyphs-dejavu-sans.bin and
glyphs-dejavu-sans-bold.bin, written by engine/raster/gen_glyphs.py.  They
are a subset in a format of Sagebrush's own, not a font, and are not named
Bitstream, Vera or Arev.  The fonts' copyright and license (their name
table's license text, unchanged):

```
Fonts are (c) Bitstream (see below). DejaVu changes are in public domain. Glyphs imported from Arev fonts are (c) Tavmjung Bah (see below)

Bitstream Vera Fonts Copyright
------------------------------

Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. Bitstream Vera is
a trademark of Bitstream, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated
documentation files (the "Font Software"), to reproduce and distribute the
Font Software, including without limitation the rights to use, copy, merge,
publish, distribute, and/or sell copies of the Font Software, and to permit
persons to whom the Font Software is furnished to do so, subject to the
following conditions:

The above copyright and trademark notices and this permission notice shall
be included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular
the designs of glyphs or characters in the Fonts may be modified and
additional glyphs or characters may be added to the Fonts, only if the fonts
are renamed to names not containing either the words "Bitstream" or the word
"Vera".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Bitstream
Vera" names.

The Font Software may be sold as part of a larger software package but no
copy of one or more of the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME
FOUNDATION BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING
ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE
FONT SOFTWARE.

Except as contained in this notice, the names of Gnome, the Gnome
Foundation, and Bitstream Inc., shall not be used in advertising or
otherwise to promote the sale, use or other dealings in this Font Software
without prior written authorization from the Gnome Foundation or Bitstream
Inc., respectively. For further information, contact: fonts at gnome dot
org.

Arev Fonts Copyright
------------------------------

Copyright (c) 2006 by Tavmjong Bah. All Rights Reserved.

Permission is hereby granted, free of charge, to any person obtaining
a copy of the fonts accompanying this license ("Fonts") and
associated documentation files (the "Font Software"), to reproduce
and distribute the modifications to the Bitstream Vera Font Software,
including without limitation the rights to use, copy, merge, publish,
distribute, and/or sell copies of the Font Software, and to permit
persons to whom the Font Software is furnished to do so, subject to
the following conditions:

The above copyright and trademark notices and this permission notice
shall be included in all copies of one or more of the Font Software
typefaces.

The Font Software may be modified, altered, or added to, and in
particular the designs of glyphs or characters in the Fonts may be
modified and additional glyphs or characters may be added to the
Fonts, only if the fonts are renamed to names not containing either
the words "Tavmjong Bah" or the word "Arev".

This License becomes null and void to the extent applicable to Fonts
or Font Software that has been modified and is distributed under the
"Tavmjong Bah Arev" names.

The Font Software may be sold as part of a larger software package but
no copy of one or more of the Font Software typefaces may be sold by
itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL
TAVMJONG BAH BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

Except as contained in this notice, the name of Tavmjong Bah shall not
be used in advertising or otherwise to promote the sale, use or other
dealings in this Font Software without prior written authorization
from Tavmjong Bah. For further information, contact: tavmjong @ free
. fr.
```

### rust-gsieve (MIT OR Apache-2.0)

Copyright (c) 2026 Christopher Swenson

- `engine/classgroup/src/nf/gsieve/`: index calculus for discrete logarithms modulo a prime (the Gaussian integer
  method), ported from rust-gsieve with the engine's Stop checks and memory ledger added. rust-gsieve was written
  clean-room for Sagebrush by its author, from D. Coppersmith, A. M. Odlyzko and R. Schroeppel, "Discrete logarithms
  in GF(p)" (1986); B. A. LaMacchia and A. M. Odlyzko, "Computation of discrete logarithms in prime fields" (1991);
  and R. Crandall and C. Pomerance, "Prime Numbers: A Computational Perspective", section 6.4. No code from PARI,
  Sage, CADO-NFS or another implementation was read or copied.

### smalljac (used with the author's permission)

The a_p engine (`engine/ap`) is an independent Rust implementation of
standard methods (baby-step giant-step and related techniques), following
the genus-1 strategy of Andrew V. Sutherland's smalljac (with Kiran
Kedlaya). On 2026-10-02 Andrew Sutherland gave permission to read
smalljac's source and port it under any license Sagebrush chooses. No
smalljac code is copied or shared, and smalljac 4.1.3 was run as an oracle;
see [engine/ap/PROVENANCE.md](engine/ap/PROVENANCE.md).

### PSAGE (used with the author's permission)

Parts of PSAGE (https://github.com/williamstein/psage, distributed under the
GNU GPL, version 3 or later) may be ported to Sagebrush with the copyright
holder's permission. William Stein is the sole author and copyright holder
of the files below; on 2026-10-14 he gave permission for them to be ported to
Sagebrush and licensed under MIT OR Apache-2.0:

- every file in `psage/modform/hilbert/sqrt5` (Hilbert modular forms over
  $\mathbb{Q}(\sqrt{5})$; see [engine/hmf/PROVENANCE.md](engine/hmf/PROVENANCE.md));
- in `psage/modform/rational` ($p$-adic $L$-series of elliptic curves and
  modular symbols): `modular_symbol_map.pyx`/`.pxd`, `newforms.py`,
  `padic_elliptic_lseries_fast.pyx`, `special.py`, `special_fast.pyx`,
  `unfiled.py`.

`psage/modform/rational/padic_lseries.py` credits Jennifer Balakrishnan with
its first version, so it is not covered: it is not ported unless she also
gives permission. Nothing else in PSAGE is covered.

### LAPACK 3.12 (modified BSD)

`src/runtime/scipy_qr.ts` implements single and double precision real and
complex GEQRF, GEQP3 (LAQPS and LAQP2), GERQF, ORGQR/UNGQR and ORGRQ/UNGRQ,
including LARFG, LARF, LARFT and LARFB, following LAPACK 3.12.0.

`src/runtime/scipy_qz.ts` adapts DGGES and ZGGES (without their sorting), GGBAL's and GGBAK's permutations, GGHRD,
DHGEQZ, ZHGEQZ, DLAG2, DLAGV2, ZLARTG, and TGSEN (IJOB = 0), TGEXC, TGEX2, GETC2 and GESC2, with the matrix that
DTGSY2 builds, from the reference LAPACK 3.12.0 Fortran sources to TypeScript.

`lib/_rill/mat.py` ports LAPACK's DGECON, DLACN2, DLATRS and DRSCL (the 1-norm condition estimate that
R's `solve()` reports) and DGETRF2 (the recursive LU that `det()` and the estimate use) from the reference
LAPACK 3.12.0 Fortran sources (github.com/Reference-LAPACK/lapack, tag v3.12.0) to Python.

`_negligible` in `lib/_matlab_matfun.py` follows the deflation test of LAPACK's ZLAHQR (M. Ahues and F. Tisseur, "A new
deflation criterion for the QR algorithm", LAPACK Working Note 122).

`kernels/geev`, `src/runtime/geev.ts` and the balancing and normalization in
`src/runtime/numpy_linalg.ts` port LAPACK's DGEEV and what it calls (DGEBAL, DGEBAK, DGEHD2, DORG2R, DLARF1F,
DLARFG, DHSEQR, DLAHQR, DLAQR0 to DLAQR5, DLANV2, DTREXC, DLAEXC, DLASY2, DLARFX, DTREVC3, DLALN2, DLADIV,
DLAPY2, DLARTG, IPARMQ) from the reference LAPACK 3.12.1 Fortran sources (tag v3.12.1) to Rust and TypeScript, for
the eigenvalues of a general real matrix in the order NumPy gives them; and, for a symmetric matrix of up to 25
rows, DSYEVD's path there (DSYTD2, DSTEQR, DLAEV2 and DORMTR). Its license:

    Copyright (c) 1992-2023 The University of Tennessee and The University
                            of Tennessee Research Foundation.  All rights
                            reserved.
    Copyright (c) 2000-2023 The University of California Berkeley. All
                            rights reserved.
    Copyright (c) 2006-2023 The University of Colorado Denver.  All rights
                            reserved.

    $COPYRIGHT$

    Additional copyrights may follow

    $HEADER$

    Redistribution and use in source and binary forms, with or without
    modification, are permitted provided that the following conditions are
    met:

    - Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

    - Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer listed
      in this license in the documentation and/or other materials
      provided with the distribution.

    - Neither the name of the copyright holders nor the names of its
      contributors may be used to endorse or promote products derived from
      this software without specific prior written permission.

    The copyright holders provide no reassurances that the source code
    provided does not infringe any patent, copyright, or any other
    intellectual property rights of third parties.  The copyright holders
    disclaim any liability to any recipient for claims brought against
    recipient by any third party for infringement of that parties
    intellectual property rights.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
    "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
    LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
    A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
    OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
    SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
    LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
    DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
    THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
    (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
    OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### OpenBLAS: dnrm2 (BSD, The University of Texas at Austin)

`dnrm2_x87` in `kernels/geev` and `nrm2x87` in `src/runtime/geev.ts` give the bits of OpenBLAS 0.3.33's
x86-64 `dnrm2` (`kernel/x86_64/nrm2.S`, github.com/OpenMathLib/OpenBLAS): its order of summation, in software
80-bit arithmetic. Its license:

    Copyright 2009, 2010 The University of Texas at Austin.
    All rights reserved.

    Redistribution and use in source and binary forms, with or
    without modification, are permitted provided that the following
    conditions are met:

      1. Redistributions of source code must retain the above
         copyright notice, this list of conditions and the following
         disclaimer.

      2. Redistributions in binary form must reproduce the above
         copyright notice, this list of conditions and the following
         disclaimer in the documentation and/or other materials
         provided with the distribution.

       THIS SOFTWARE IS PROVIDED BY THE UNIVERSITY OF TEXAS AT
       AUSTIN ``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES,
       INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
       MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
       DISCLAIMED. IN NO EVENT SHALL THE UNIVERSITY OF TEXAS AT
       AUSTIN OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
       INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
       (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE
       GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR
       BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
       LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
       (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT
       OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
       POSSIBILITY OF SUCH DAMAGE.

    The views and conclusions contained in the software and
    documentation are those of the authors and should not be
    interpreted as representing official policies, either expressed
    or implied, of The University of Texas at Austin.

### OpenBLAS: dsymv, dot, axpy and gemv (BSD, The OpenBLAS Project)

`symv` in `src/runtime/numpy_linalg.ts` does the operations of OpenBLAS's x86-64 `dsymv`
(`kernel/x86_64/dsymv_L.c` and `dsymv_U.c`, github.com/OpenMathLib/OpenBLAS) in its order, four columns at a time
from the lower triangle. `dotReal`, `dotComplex`, `gemvTC`, `gemvNC` and `vectorProducts` in `src/runtime/numpy.ts` do
those of OpenBLAS 0.3.33's x86-64 dot products (`kernel/x86_64/sdot.c`, `ddot.c`, `cdot.c`, `zdot.c`), scaling
(`caxpy.c`, `zaxpy.c`) and complex matrix times vector (`cgemv_n_4.c`, `cgemv_t_4.c`, `zgemv_n_4.c`, `zgemv_t_4.c`), with
their Haswell kernels, in their order. The license:

    Copyright (c) 2013, 2014, The OpenBLAS Project
    All rights reserved.
    Redistribution and use in source and binary forms, with or without
    modification, are permitted provided that the following conditions are
    met:
    1. Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
    2. Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in
    the documentation and/or other materials provided with the
    distribution.
    3. Neither the name of the OpenBLAS project nor the names of
    its contributors may be used to endorse or promote products
    derived from this software without specific prior written permission.
    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
    AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
    IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
    ARE DISCLAIMED. IN NO EVENT SHALL THE OPENBLAS PROJECT OR CONTRIBUTORS BE
    LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
    DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
    SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
    CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
    OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE
    USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### The packs' kernels

What each kernel in `engine/algo-*` adapts, by area. Its PROVENANCE.md names the functions; the licenses are in its folder
and, for the projects named, in their sections here. (Written by `scripts/packs.mjs sync` from the packs' NOTICE.txt.)

approx:
- `engine/algo-approx-taylor-diff`: SciPy 1.18.1's `scipy.differentiate` (`scipy/differentiate/_differentiate.py` and
  `scipy/_lib/_elementwise_iterative_method.py`; BSD 3-Clause): `src/scipy.rs` follows `derivative`, and
  `lib/_packs/approx_taylor_diff.py` its `derivative`, `jacobian` and `hessian` with their arguments and messages.

arima: nothing.

audio: nothing.

bayes: nothing.

bessel: nothing.

biology: nothing.

boundary: nothing.

causal: nothing.

charts: nothing.

chebyshev:
- `engine/algo-chebyshev-barycentric`: SciPy's `BarycentricInterpolator` and `KroghInterpolator` (`scipy/interpolate/_polyint.py`): arguments, checks,
  shapes, the formula for given weights and Newton's form for high derivatives, in `lib/_packs/chebyshev_barycentric.py`: see
  the section SciPy. The crate itself adapts no code.

chemistry: nothing.

choice: nothing.

classify: nothing.

cluster:
- `engine/algo-kmeans`: scikit-learn's k-means: see the section scikit-learn.
- `engine/algo-linkage`: SciPy's `scipy.cluster.hierarchy`, a function of scikit-learn and CPython's `heapq`: see the sections SciPy, scikit-learn and CPython.

cones: nothing.

contour: nothing.

control: nothing.

convex: nothing.

counts: nothing.

cubature:
- `engine/algo-cubature-cubature`: The nodes and weights of `GenzMalikCubature`, and the map of a half-infinite side of `_InfiniteLimitsTransform`, of SciPy 1.18.1's
  `scipy/integrate/_rules/_genz_malik.py` and `scipy/integrate/_cubature.py` (BSD 3-Clause), rewritten in Rust; the arguments, their
  checks and messages and the result of `cubature` in the latter (lib/_packs/cubature_cubature.py).

curves: nothing.

cylinder: nothing.

dates: nothing.

density:
- `engine/algo-density-dbscan`: The argument checks and messages of scikit-learn's `dbscan`, in `lib/_packs/density_dbscan.py`: see the section scikit-learn.
- `engine/algo-density-hdbscan`: the single linkage tree, the condensed tree, the selection of clusters and the labels of scikit-learn 1.9.1's
  `sklearn/cluster/_hdbscan/_linkage.pyx` and `_tree.pyx`, rewritten in Rust; `lib/_packs/density_hdbscan.py` follows
  `HDBSCAN` of its `hdbscan.py` (BSD 3-Clause, `LICENSE-SCIKIT-LEARN.txt`): see the section scikit-learn.

descent:
- `engine/algo-descent-curve-fit`: statsmodels 0.15.0's `statsmodels/robust/robust_linear_model.py` (BSD 3-Clause, `LICENSE-STATSMODELS.txt`): the covariance `H1`
  and the scale about zero of its `RLM`, as `m_estimator` and `mad` in `src/fit.rs`.
  `lib/_packs/descent_curve_fit.py` adapts `curve_fit` of SciPy 1.18.1's `scipy/optimize/_minpack_py.py` (its arguments, checks
  and messages): see the section SciPy.
- `engine/algo-descent-large-unconstrained`: The arguments, messages and return codes in `lib/_packs/descent_large_unconstrained.py` follow SciPy 1.18.1's
  `scipy/optimize/_trustregion_dogleg.py`, `_trustregion_krylov.py` and `_tnc.py` (BSD 3-Clause, see the section SciPy); the
  kernel adapts no code.

design: nothing.

distributions: nothing.

dynamics: nothing.

eigen: nothing.

eigs: nothing.

ensemble: nothing.

errors: nothing.

factors: nothing.

finance: nothing.

forecast: nothing.

frames: nothing.

glm: nothing.

hazards: nothing.

hulls: nothing.

hypergeo: nothing.

hypothesis: nothing.

image: nothing.

interpolate:
- `engine/algo-interpolate-bspline`: `_deBoor_D` and `norm_eq_lsq` of SciPy 1.18.0's `scipy/interpolate/src/__fitpack.cc` (BSD 3-Clause; `LICENSE-SCIPY.txt`), and
  `dgbtf2.f`, `dgbtrs.f`, `dpbtf2.f`, `dpbtrs.f` and `dtbsv.f` of LAPACK 3.12.0 (modified BSD; `LICENSE-LAPACK.txt`), rewritten in Rust.
- `engine/algo-interpolate-gridded-nd`: the knots of the quintic spline are those of `_not_a_knot` in SciPy 1.18.1's `scipy/interpolate/_bsplines.py`
  (BSD 3-Clause); `lib/_packs/interpolate_gridded_nd.py` follows its `scipy/interpolate/_rgi.py` and
  `_interpnd.pyx` (arguments, checks and messages); the examples in `tests/edge.rs` are those of its docstrings.
- `engine/algo-interpolate-piecewise-cubic`: `DPCHIM` and `DPCHST` of the SLATEC Common Mathematical Library 4.1 (F. N. Fritsch, Lawrence Livermore National
  Laboratory; public domain, LICENSE-SLATEC.txt), rewritten in Rust: the slopes of the shape-preserving cubic.
- `engine/algo-interpolate-scipy-splines`: The fits, the calculus of splines and `splder`/`splantider` follow SciPy 1.18.1's `scipy/interpolate` (BSD 3-Clause):
  `src/dfitpack.c` (a C translation of P. Dierckx's FITPACK), `_fitpack_impl.py`, `_fitpack2.py`, `_bsplines.py`,
  `_interpolate.py`; the bounded search is `_minimize_scalar_bounded` of its `scipy/optimize/_optimize.py`.

kernels: nothing.

krylov: nothing.

latent: nothing.

layout: nothing.

leastsq: nothing.

linear: nothing.

linmod: nothing.

linprog: nothing.

logits: nothing.

loops: nothing.

manifold: nothing.

mateq: nothing.

matfun: nothing.

mesh: nothing.

metrics:
- `engine/algo-metrics-rank-metrics`: The test `published` in `tests/values.rs` takes its inputs and printed digits from the examples in the documentation
  of scikit-learn 1.9.1's `sklearn/metrics/_ranking.py` and `_classification.py` (BSD-3-Clause; the licence is in
  `LICENSE-SCIKIT-LEARN.txt`). The code follows the conventions of `roc_curve`, `det_curve` and `roc_auc_score` there;
  no function is taken from them.

mip: nothing.

mixed: nothing.

mixtures:
- `engine/algo-mixtures-gmm-em`: The precision's Cholesky factor by reversed rows and columns (`from_precisions`) is adapted from
  `_compute_precision_cholesky_from_precisions` of scikit-learn 1.9.1's `sklearn/mixture/_gaussian_mixture.py`, and
  `lib/_packs/mixtures_gmm_em.py` (the starts, the checks of given parameters and their messages, the choice among several
  starts) from that file and `sklearn/mixture/_base.py` (BSD-3-Clause).

modes:
- `engine/algo-modes-kde-meanshift`: `mean_shift`, `estimate_bandwidth`, `get_bin_seeds` and `MeanShift.fit` of scikit-learn 1.9.1's `sklearn/cluster/_mean_shift.py`,
  the bandwidth rules and `sample` of its `sklearn/neighbors/_kde.py` (BSD-3-Clause), adapted in Rust; the trees, the sums
  and the bounds are our own.

multiple: nothing.

multivariate: nothing.

neural: nothing.

nonlinear: nothing.

normals: nothing.

ode: nothing.

optimize:
- `engine/algo-diffevol`: SciPy's `differential_evolution` and NumPy's pairwise sum: see the sections SciPy and NumPy.
- `engine/algo-optimize-dual-annealing`: `dual_annealing` (`_dual_annealing.py`) and `basinhopping` (`_basinhopping.py`) of SciPy 1.18.1's `scipy/optimize`
  (BSD-3-Clause; the first also Copyright (c) 2018 Sylvain Gubian, Yang Xiang), rewritten in Rust and Python: see the
  section SciPy.
- `engine/algo-optimize-qap`: `quadratic_assignment` and its private helpers of SciPy 1.18.1's `scipy/optimize/_qap.py`, and the assignment of its
  `scipy/optimize/rectangular_lsap/rectangular_lsap.cpp` (PM Larsen), rewritten in Rust; the argument checks and messages of the
  same `_qap.py` in `lib/_packs/optimize_qap.py` (BSD 3-Clause): see the section SciPy.

orthogonal: nothing.

panel: nothing.

partition:
- `engine/algo-partition-birch`: `_CFNode.insert_cf_subcluster`, `_split_node`, `_CFSubcluster` and `Birch._fit` of scikit-learn 1.9.1's
  `sklearn/cluster/_birch.py` (BSD-3-Clause), rewritten in Rust with an explicit path, and with BETULA's features by default;
  `lib/_packs/partition_birch.py` has `_hc_cut` of its `sklearn/cluster/_agglomerative.py`.
- `engine/algo-partition-kmeans-variants`: `MiniBatchKMeans` and `BisectingKMeans` of scikit-learn 1.9.1's `sklearn/cluster/_kmeans.py`,
  `sklearn/cluster/_k_means_minibatch.pyx` and `sklearn/cluster/_bisect_k_means.py` (BSD-3-Clause), their steps rewritten in
  Rust; the tests' random numbers follow S. Vigna's splitmix64.c (public domain).

pde: nothing.

penalised: nothing.

physics: nothing.

plant: nothing.

polyfit:
- `engine/algo-polyfit-lsq-polyfit`: `map_params` (src/numpy.rs) is adapted from `mapparms` in NumPy 2.5.1's numpy/polynomial/polyutils.py, and the default
  domain and window in `numpy_series_fit` from `getdomain` in the same file and `ABCPolyBase.fit` in
  numpy/polynomial/_polybase.py (BSD 3-Clause, LICENSE-NUMPY.txt). Everything else was written for this crate.

polygons: nothing.

power: nothing.

quadprog: nothing.

quadrature:
- `engine/algo-quadrature-adaptive-gk`: `dqk21`, `dqk15i`, `dqelg`, `dqpsrt`, `dqagse`, `dqagie` and `dqagpe` of SciPy 1.18.1's `scipy/integrate/__quadpack.c`
  and the choice among them in `scipy/integrate/_quadpack_py.py` (BSD-3-Clause), rewritten in Rust; the routines are
  QUADPACK's, by R. Piessens, E. de Doncker-Kapenga, C. W. Ueberhuber and D. K. Kahaner (public domain).
- `engine/algo-quadrature-fixed-rules`: The weights of Simpson's rule for unequal steps and the cumulative rule of `scipy/integrate/_quadrature.py` of SciPy 1.18.1
  (BSD-3-Clause), rewritten in Rust; `lib/_packs/quadrature_fixed_rules.py` follows the same file's checks, shapes and messages
  (`cumulative_simpson`, `romb`, `newton_cotes`, `fixed_quad`).

quality: nothing.

rational:
- `engine/algo-rational-aaa`: LAPACK 3.2's `zgghrd` and `zhgeqz` (`src/qz.rs`) and LAPACK 3.12.1's `dgesvj` (`src/smallest.rs`), rewritten in Rust
  (modified BSD; `engine/algo-rational-aaa/LICENSE-LAPACK.txt` has the text of both versions).
- `engine/algo-rational-pade-fh`: `pade` and the options `FhOptions::scipy` after SciPy 1.18.1's `scipy/interpolate/_pade.py` and `_bary_rational.py`
  (BSD 3-Clause): see the section SciPy; `_bary_rational.py` has the Chebfun notice (BSD 3-Clause), which is in the crate's LICENSE-CHEBFUN.txt. `algorithm2` in `src/pade.rs` after the listing of
  Chebfun's `padeapprox` printed in Gonnet, Guettel and Trefethen, SIAM Review 55 (2013): the same licence.

records:
- `engine/algo-records-quantiles`: the expression in `key` of `src/select.rs` that turns the bits of a double into an integer of the same order, adapted from
  `f64::total_cmp` in the Rust standard library's `core/num/f64.rs` (MIT or Apache-2.0; MIT text in `LICENSE-RUST.txt`).

register: nothing.

regress: nothing.

repeated: nothing.

resample: nothing.

resistant: nothing.

risks: nothing.

roots:
- `engine/algo-roots-poly-roots`: `hqr_real`, `hqr_complex`, `balance`, `eig2`, `larfg` and `zlarfg` adapt LAPACK 3.12.1's `dlahqr`, `zlahqr`, `dgebal`, `zgebal`, `dlanv2`,
  `dlarfg` and `zlarfg`, and `companion_eigenvalues` the scaling of its `dgeev` (modified BSD, `LICENSE-LAPACK.txt`); the companion
  matrix and the place of the roots at 0 are those of `roots` in NumPy 2.5.1's `numpy/lib/_polynomial_impl.py` (BSD 3-Clause,
  `LICENSE-NUMPY.txt`).

sampler: nothing.

scattered:
- `engine/algo-scattered-rbf`: `LocalRbf::run` and `shift_scale` follow SciPy 1.18.1's `scipy/interpolate/_rbfinterp.py` (BSD 3-Clause: see the section SciPy),
  written anew in Rust; so are the arguments, checks and messages of `RBFInterpolator` in `lib/_packs/scattered_rbf.py`.
- `engine/algo-scattered-scattered`: the Clough-Tocher element and the iteration for its gradients (`src/cubic.rs`), and the scaling of the points (`rescale`), follow
  SciPy 1.18.1's `scipy/interpolate/_interpnd.pyx` (BSD 3-Clause), with other arithmetic; the triangulation, the nearest point and the
  natural neighbours are its own.
- `engine/algo-scattered-sphere-lebedev`: SciPy 1.18.1's `scipy/integrate/_lebedev.py` (BSD-3-Clause; by Robert Parrish, 2010, BSD-2-Clause, after C. van Wuellen and
  D. Laikov): the kinds and the order of the orbits, the order of the points in an orbit, and the 16-digit nodes and weights as
  the starting values from which all digits of the table were computed anew.

season: nothing.

segment: nothing.

sequence: nothing.

shapes: nothing.

signal: nothing.

smooth: nothing.

solvers: nothing.

sparse: nothing.

spatial: nothing.

special: nothing.

spectra: nothing.

spectrum: nothing.

statespace: nothing.

survey: nothing.

survival: nothing.

tables: nothing.

text:
- `engine/algo-text-difflib`: `SequenceMatcher` and `get_close_matches` of CPython 3.14.10's `Lib/difflib.py`, rewritten in Rust
  (the PSF License's clause 3 on derivative works); `engine/algo-text-difflib-check` has the extension rules of
  `find_longest_match`.

transforms:
- `engine/algo-transforms-hankel-abel`: `_bs_three_point` of PyAbel 0.9.1's `abel/dasch.py` (MIT): the closed forms of its cell integrals, in `src/abel.rs`.
- `engine/algo-transforms-oscillatory-weighted`: The weighted integration rules and their adaptive loops (`dqawoe`, `dqawce`, `dqawse`, `dqc25f`, `dqc25c`,
  `dqc25s`, `dqmomo`, `dqk15w`, `dqcheb`, `dqpsrt`) of QUADPACK (public domain), rewritten in Rust after SciPy 1.18.1's
  `scipy/integrate/__quadpack.c` (BSD-3-Clause, `LICENSE-SCIPY.txt` beside the source); tests with the integrands of
  SLATEC's quick checks (public domain).

triangles: nothing.

vision: nothing.

volatility: nothing.

wavelets: nothing.

waves: nothing.

windows: nothing.

zeta: nothing.

## Python packages from PyPI (unchanged, pinned)

<!-- pypi-packages: generated by scripts/pypi-import.mjs; do not edit -->

### flexcache 0.3 (BSD-3-Clause), from PyPI

`packages/pypi-flexcache/py/` is the Python source of flexcache 0.3's wheel, unchanged:
https://files.pythonhosted.org/packages/27/cd/c883e1a7c447479d6e13985565080e3fea88ab5a107c21684c813dba1875/flexcache-0.3-py3-none-any.whl
(SHA-256 d43c9fea82336af6e0115e308d9d33a185390b8346a017564611f1466dcd2e32). Its license:

    flexcache is written and maintained by Hernan E. Grecco <hernan.grecco@gmail.com>.

    Copyright (c) 2022 by Hernan E. Grecco and contributors.  See AUTHORS
    for more details.

    Some rights reserved.

    Redistribution and use in source and binary forms of the software as well
    as documentation, with or without modification, are permitted provided
    that the following conditions are met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.

    * The names of the contributors may not be used to endorse or
      promote products derived from this software without specific
      prior written permission.

    THIS SOFTWARE AND DOCUMENTATION IS PROVIDED BY THE COPYRIGHT HOLDERS AND
    CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT
    NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
    A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER
    OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
    EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
    PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
    PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
    LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
    NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
    SOFTWARE AND DOCUMENTATION, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
    DAMAGE.

### flexparser 0.4 (BSD-3-Clause), from PyPI

`packages/pypi-flexparser/py/` is the Python source of flexparser 0.4's wheel, unchanged:
https://files.pythonhosted.org/packages/fe/5e/3be305568fe5f34448807976dc82fc151d76c3e0e03958f34770286278c1/flexparser-0.4-py3-none-any.whl
(SHA-256 3738b456192dcb3e15620f324c447721023c0293f6af9955b481e91d00179846). Its license:

    flexparser is written and maintained by Hernan E. Grecco <hernan.grecco@gmail.com>.

    Copyright (c) 2022 by Hernan E. Grecco and contributors.  See AUTHORS
    for more details.

    Some rights reserved.

    Redistribution and use in source and binary forms of the software as well
    as documentation, with or without modification, are permitted provided
    that the following conditions are met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.

    * The names of the contributors may not be used to endorse or
      promote products derived from this software without specific
      prior written permission.

    THIS SOFTWARE AND DOCUMENTATION IS PROVIDED BY THE COPYRIGHT HOLDERS AND
    CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT
    NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
    A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER
    OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
    EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
    PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
    PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
    LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
    NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
    SOFTWARE AND DOCUMENTATION, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
    DAMAGE.

### mpmath 1.3.0 (BSD-3-Clause), from PyPI

`packages/pypi-mpmath/py/` is the Python source of mpmath 1.3.0's wheel, unchanged but for
Sagebrush's overlay (packages/pypi-mpmath/overlay.patch, 7 files):
https://files.pythonhosted.org/packages/43/e3/7d92a15f894aa0c9c4b49b8ee9ac9850d6e63b03c9c32c0367a13ae62209/mpmath-1.3.0-py3-none-any.whl
(SHA-256 a0b2b9fe80bbcd81a6647ff13108738cfb482d481d826cc0e02f5b35e5c88d2c). Its license:

    Copyright (c) 2005-2021 Fredrik Johansson and mpmath contributors

    All rights reserved.

    Redistribution and use in source and binary forms, with or without
    modification, are permitted provided that the following conditions are met:

      a. Redistributions of source code must retain the above copyright notice,
         this list of conditions and the following disclaimer.
      b. Redistributions in binary form must reproduce the above copyright
         notice, this list of conditions and the following disclaimer in the
         documentation and/or other materials provided with the distribution.
      c. Neither the name of the copyright holder nor the names of its
         contributors may be used to endorse or promote products derived
         from this software without specific prior written permission.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
    AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
    IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
    ARE DISCLAIMED. IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR
    ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
    DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
    SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
    CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
    LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
    OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
    DAMAGE.

### networkx 3.6.1 (BSD-3-Clause), from PyPI

`packages/pypi-networkx/py/` is the Python source of networkx 3.6.1's wheel, unchanged but for
Sagebrush's overlay (packages/pypi-networkx/overlay.patch, 2 files):
https://files.pythonhosted.org/packages/9e/c9/b2622292ea83fbb4ec318f5b9ab867d0a28ab43c5717bb85b0a5f6b3b0a4/networkx-3.6.1-py3-none-any.whl
(SHA-256 d47fbf302e7d9cbbb9e2555a0d267983d2aa476bac30e90dfbe5669bd57f3762). Its license:

    NetworkX is distributed with the 3-clause BSD license.

    ::

       Copyright (c) 2004-2025, NetworkX Developers
       Aric Hagberg <hagberg@lanl.gov>
       Dan Schult <dschult@colgate.edu>
       Pieter Swart <swart@lanl.gov>
       All rights reserved.

       Redistribution and use in source and binary forms, with or without
       modification, are permitted provided that the following conditions are
       met:

         * Redistributions of source code must retain the above copyright
           notice, this list of conditions and the following disclaimer.

         * Redistributions in binary form must reproduce the above
           copyright notice, this list of conditions and the following
           disclaimer in the documentation and/or other materials provided
           with the distribution.

         * Neither the name of the NetworkX Developers nor the names of its
           contributors may be used to endorse or promote products derived
           from this software without specific prior written permission.

       THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
       "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
       LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
       A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
       OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
       SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
       LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
       DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
       THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
       (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
       OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### Pint 0.26.2 (BSD-3-Clause), from PyPI

`packages/pypi-pint/py/` is the Python source of Pint 0.26.2's wheel, unchanged:
https://files.pythonhosted.org/packages/b7/d5/01ea71591a29e88926582e3ca7ed32f8b933e9ebc99187a7ab100587242d/pint-0.26.2-py3-none-any.whl
(SHA-256 c94124cdb19baa1a84bb65c8bb9a620a9636b9b9cd80f32f30ad7ff795ea2eb8). Its license:

    Pint was originally written by Hernan E. Grecco <hernan.grecco@gmail.com>.

    and is currently maintained, listed alphabetically, by:

    * Jules Chéron <me@julescheron.com>
    * Hernan E. Grecco <hernan.grecco@gmail.com>
    * Andrew Savage <andrewgsavage@gmail.com>.

    Other contributors, listed alphabetically, are:

    * Aaron Coleman
    * Alexander Böhn <fish2000@gmail.com>
    * Ana Krivokapic <akrivokapic1@gmail.com>
    * Andrea Zonca <code@andreazonca.com>
    * Brend Wanders <b.wanders@utwente.nl>
    * choloepus
    * coutinho <coutinho@esrf.fr>
    * Clément Pit-Claudel <clement.pitclaudel@live.com>
    * Daniel Sokolowski <daniel.sokolowski@danols.com>
    * Dave Brooks <dave@bcs.co.nz>
    * David Linke
    * Ed Schofield <ed@pythoncharmers.com>
    * Eduard Bopp <eduard.bopp@aepsil0n.de>
    * Eli <elifab@gmail.com>
    * Felix Hummel <felix@felixhummel.de>
    * Francisco Couzo <franciscouzo@gmail.com>
    * Giel van Schijndel <me@mortis.eu>
    * Guido Imperiale <crusaderky@gmail.com>
    * Ignacio Fdez. Galván <jellby@yahoo.com>
    * James Rowe <jnrowe@gmail.com>
    * Jim Turner <jturner314@gmail.com>
    * Joel B. Mohler <joel@kiwistrawberry.us>
    * John David Reaver <jdreaver@adlerhorst.com>
    * Jonas Olson <jolson@kth.se>
    * Jules Chéron <me@julescheron.com>
    * Kaido Kert <kaidokert@gmail.com>
    * Kenneth D. Mankoff <mankoff@gmail.com>
    * Kevin Davies <kdavies4@gmail.com>
    * Luke Campbell <luke.s.campbell@gmail.com>
    * Lorenz Sieben <sieben@gea.mpg.de>
    * Matthieu Dartiailh <marul@laposte.net>
    * Nate Bogdanowicz <natezb@gmail.com>
    * Peter Grayson <jpgrayson@gmail.com>
    * Richard Barnes <rbarnes@umn.edu>
    * Robert Booth <rob@ishigoya.com>
    * Ryan Dwyer <ryanpdwyer@gmail.com>
    * Ryan Kingsbury <RyanSKingsbury@alumni.unc.edu>
    * Ryan May
    * Sebastian Kosmeier
    * Sigvald Marholm <sigvald@marebakken.com>
    * Sundar Raman <cybertoast@gmail.com>
    * Tiago Coutinho <coutinho@esrf.fr>
    * Thomas Kluyver <takowl@gmail.com>
    * Tom Nicholas <tomnicholas1@gmail.com>
    * Tom Ritchford <tom@swirly.com>
    * Virgil Dupras <virgil.dupras@savoirfairelinux.com>
    * Zebedee Nicholls <zebedee.nicholls@climate-energy-college.org>

    (If you think that your name belongs here, please let the maintainer know)

    Copyright (c) 2012 by Hernan E. Grecco and contributors.  See AUTHORS
    for more details.

    Some rights reserved.

    Redistribution and use in source and binary forms of the software as well
    as documentation, with or without modification, are permitted provided
    that the following conditions are met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.

    * The names of the contributors may not be used to endorse or
      promote products derived from this software without specific
      prior written permission.

    THIS SOFTWARE AND DOCUMENTATION IS PROVIDED BY THE COPYRIGHT HOLDERS AND
    CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT
    NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
    A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER
    OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
    EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
    PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
    PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
    LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
    NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
    SOFTWARE AND DOCUMENTATION, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
    DAMAGE.

### platformdirs 4.5.1 (MIT), from PyPI

`packages/pypi-platformdirs/py/` is the Python source of platformdirs 4.5.1's wheel, unchanged:
https://files.pythonhosted.org/packages/cb/28/3bfe2fa5a7b9c46fe7e13c97bda14c895fb10fa2ebf1d0abb90e0cea7ee1/platformdirs-4.5.1-py3-none-any.whl
(SHA-256 d03afa3963c806a9bed9d5125c8f4cb2fdaf74a55ab60e5d59b3fde758104d31). Its license:

    MIT License

    Copyright (c) 2010-202x The platformdirs developers

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

### sortedcontainers 2.4.0 (Apache-2.0), from PyPI

`packages/pypi-sortedcontainers/py/` is the Python source of sortedcontainers 2.4.0's wheel, unchanged:
https://files.pythonhosted.org/packages/32/46/9cb0e58b2deb7f82b84065f37f3bffeb12413f947f9388e4cac22c4621ce/sortedcontainers-2.4.0-py2.py3-none-any.whl
(SHA-256 a163dcaede0f1c021485e957a39245190e74249897e2ae4b2aa38595db237ee0). Its license:

    Copyright 2014-2019 Grant Jenks

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.

The Apache License 2.0's full text is LICENSE-APACHE, in the repository and in each package
that carries this code.

### tabulate 0.8.9 (MIT), from PyPI

`packages/pypi-tabulate/py/` is the Python source of tabulate 0.8.9's wheel, unchanged:
https://files.pythonhosted.org/packages/ca/80/7c0cad11bd99985cfe7c09427ee0b4f9bd6b048bd13d4ffb32c6db237dfb/tabulate-0.8.9-py3-none-any.whl
(SHA-256 d7c013fe7abbc5e491394e10fa845f8f32fe54f8dc60c6622c6cf482d25d47e4). Its license:

    Copyright (c) 2011-2020 Sergey Astanin and contributors

    Permission is hereby granted, free of charge, to any person obtaining
    a copy of this software and associated documentation files (the
    "Software"), to deal in the Software without restriction, including
    without limitation the rights to use, copy, modify, merge, publish,
    distribute, sublicense, and/or sell copies of the Software, and to
    permit persons to whom the Software is furnished to do so, subject to
    the following conditions:

    The above copyright notice and this permission notice shall be
    included in all copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
    EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
    NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
    LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
    OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
    WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### typing-extensions 4.16.0 (PSF-2.0), from PyPI

`packages/pypi-typing-extensions/py/` is the Python source of typing-extensions 4.16.0's wheel, unchanged:
https://files.pythonhosted.org/packages/49/d3/b8441a820a491ddfc024b0b0cf0393375b75ea13866d9c66727e54c2fc80/typing_extensions-4.16.0-py3-none-any.whl
(SHA-256 481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8). Its license:

    A. HISTORY OF THE SOFTWARE
    ==========================

    Python was created in the early 1990s by Guido van Rossum at Stichting
    Mathematisch Centrum (CWI, see https://www.cwi.nl) in the Netherlands
    as a successor of a language called ABC.  Guido remains Python's
    principal author, although it includes many contributions from others.

    In 1995, Guido continued his work on Python at the Corporation for
    National Research Initiatives (CNRI, see https://www.cnri.reston.va.us)
    in Reston, Virginia where he released several versions of the
    software.

    In May 2000, Guido and the Python core development team moved to
    BeOpen.com to form the BeOpen PythonLabs team.  In October of the same
    year, the PythonLabs team moved to Digital Creations, which became
    Zope Corporation.  In 2001, the Python Software Foundation (PSF, see
    https://www.python.org/psf/) was formed, a non-profit organization
    created specifically to own Python-related Intellectual Property.
    Zope Corporation was a sponsoring member of the PSF.

    All Python releases are Open Source (see https://opensource.org for
    the Open Source Definition).  Historically, most, but not all, Python
    releases have also been GPL-compatible; the table below summarizes
    the various releases.

        Release         Derived     Year        Owner       GPL-
                        from                                compatible? (1)

        0.9.0 thru 1.2              1991-1995   CWI         yes
        1.3 thru 1.5.2  1.2         1995-1999   CNRI        yes
        1.6             1.5.2       2000        CNRI        no
        2.0             1.6         2000        BeOpen.com  no
        1.6.1           1.6         2001        CNRI        yes (2)
        2.1             2.0+1.6.1   2001        PSF         no
        2.0.1           2.0+1.6.1   2001        PSF         yes
        2.1.1           2.1+2.0.1   2001        PSF         yes
        2.1.2           2.1.1       2002        PSF         yes
        2.1.3           2.1.2       2002        PSF         yes
        2.2 and above   2.1.1       2001-now    PSF         yes

    Footnotes:

    (1) GPL-compatible doesn't mean that we're distributing Python under
        the GPL.  All Python licenses, unlike the GPL, let you distribute
        a modified version without making your changes open source.  The
        GPL-compatible licenses make it possible to combine Python with
        other software that is released under the GPL; the others don't.

    (2) According to Richard Stallman, 1.6.1 is not GPL-compatible,
        because its license has a choice of law clause.  According to
        CNRI, however, Stallman's lawyer has told CNRI's lawyer that 1.6.1
        is "not incompatible" with the GPL.

    Thanks to the many outside volunteers who have worked under Guido's
    direction to make these releases possible.


    B. TERMS AND CONDITIONS FOR ACCESSING OR OTHERWISE USING PYTHON
    ===============================================================

    Python software and documentation are licensed under the
    Python Software Foundation License Version 2.

    Starting with Python 3.8.6, examples, recipes, and other code in
    the documentation are dual licensed under the PSF License Version 2
    and the Zero-Clause BSD license.

    Some software incorporated into Python is under different licenses.
    The licenses are listed with code falling under that license.


    PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2
    --------------------------------------------

    1. This LICENSE AGREEMENT is between the Python Software Foundation
    ("PSF"), and the Individual or Organization ("Licensee") accessing and
    otherwise using this software ("Python") in source or binary form and
    its associated documentation.

    2. Subject to the terms and conditions of this License Agreement, PSF hereby
    grants Licensee a nonexclusive, royalty-free, world-wide license to reproduce,
    analyze, test, perform and/or display publicly, prepare derivative works,
    distribute, and otherwise use Python alone or in any derivative version,
    provided, however, that PSF's License Agreement and PSF's notice of copyright,
    i.e., "Copyright (c) 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010,
    2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023 Python Software Foundation;
    All Rights Reserved" are retained in Python alone or in any derivative version
    prepared by Licensee.

    3. In the event Licensee prepares a derivative work that is based on
    or incorporates Python or any part thereof, and wants to make
    the derivative work available to others as provided herein, then
    Licensee hereby agrees to include in any such work a brief summary of
    the changes made to Python.

    4. PSF is making Python available to Licensee on an "AS IS"
    basis.  PSF MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
    IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PSF MAKES NO AND
    DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
    FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON WILL NOT
    INFRINGE ANY THIRD PARTY RIGHTS.

    5. PSF SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
    FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
    A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON,
    OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

    6. This License Agreement will automatically terminate upon a material
    breach of its terms and conditions.

    7. Nothing in this License Agreement shall be deemed to create any
    relationship of agency, partnership, or joint venture between PSF and
    Licensee.  This License Agreement does not grant permission to use PSF
    trademarks or trade name in a trademark sense to endorse or promote
    products or services of Licensee, or any third party.

    8. By copying, installing or otherwise using Python, Licensee
    agrees to be bound by the terms and conditions of this License
    Agreement.


    BEOPEN.COM LICENSE AGREEMENT FOR PYTHON 2.0
    -------------------------------------------

    BEOPEN PYTHON OPEN SOURCE LICENSE AGREEMENT VERSION 1

    1. This LICENSE AGREEMENT is between BeOpen.com ("BeOpen"), having an
    office at 160 Saratoga Avenue, Santa Clara, CA 95051, and the
    Individual or Organization ("Licensee") accessing and otherwise using
    this software in source or binary form and its associated
    documentation ("the Software").

    2. Subject to the terms and conditions of this BeOpen Python License
    Agreement, BeOpen hereby grants Licensee a non-exclusive,
    royalty-free, world-wide license to reproduce, analyze, test, perform
    and/or display publicly, prepare derivative works, distribute, and
    otherwise use the Software alone or in any derivative version,
    provided, however, that the BeOpen Python License is retained in the
    Software, alone or in any derivative version prepared by Licensee.

    3. BeOpen is making the Software available to Licensee on an "AS IS"
    basis.  BEOPEN MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
    IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, BEOPEN MAKES NO AND
    DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
    FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF THE SOFTWARE WILL NOT
    INFRINGE ANY THIRD PARTY RIGHTS.

    4. BEOPEN SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF THE
    SOFTWARE FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS
    AS A RESULT OF USING, MODIFYING OR DISTRIBUTING THE SOFTWARE, OR ANY
    DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

    5. This License Agreement will automatically terminate upon a material
    breach of its terms and conditions.

    6. This License Agreement shall be governed by and interpreted in all
    respects by the law of the State of California, excluding conflict of
    law provisions.  Nothing in this License Agreement shall be deemed to
    create any relationship of agency, partnership, or joint venture
    between BeOpen and Licensee.  This License Agreement does not grant
    permission to use BeOpen trademarks or trade names in a trademark
    sense to endorse or promote products or services of Licensee, or any
    third party.  As an exception, the "BeOpen Python" logos available at
    http://www.pythonlabs.com/logos.html may be used according to the
    permissions granted on that web page.

    7. By copying, installing or otherwise using the software, Licensee
    agrees to be bound by the terms and conditions of this License
    Agreement.


    CNRI LICENSE AGREEMENT FOR PYTHON 1.6.1
    ---------------------------------------

    1. This LICENSE AGREEMENT is between the Corporation for National
    Research Initiatives, having an office at 1895 Preston White Drive,
    Reston, VA 20191 ("CNRI"), and the Individual or Organization
    ("Licensee") accessing and otherwise using Python 1.6.1 software in
    source or binary form and its associated documentation.

    2. Subject to the terms and conditions of this License Agreement, CNRI
    hereby grants Licensee a nonexclusive, royalty-free, world-wide
    license to reproduce, analyze, test, perform and/or display publicly,
    prepare derivative works, distribute, and otherwise use Python 1.6.1
    alone or in any derivative version, provided, however, that CNRI's
    License Agreement and CNRI's notice of copyright, i.e., "Copyright (c)
    1995-2001 Corporation for National Research Initiatives; All Rights
    Reserved" are retained in Python 1.6.1 alone or in any derivative
    version prepared by Licensee.  Alternately, in lieu of CNRI's License
    Agreement, Licensee may substitute the following text (omitting the
    quotes): "Python 1.6.1 is made available subject to the terms and
    conditions in CNRI's License Agreement.  This Agreement together with
    Python 1.6.1 may be located on the internet using the following
    unique, persistent identifier (known as a handle): 1895.22/1013.  This
    Agreement may also be obtained from a proxy server on the internet
    using the following URL: http://hdl.handle.net/1895.22/1013".

    3. In the event Licensee prepares a derivative work that is based on
    or incorporates Python 1.6.1 or any part thereof, and wants to make
    the derivative work available to others as provided herein, then
    Licensee hereby agrees to include in any such work a brief summary of
    the changes made to Python 1.6.1.

    4. CNRI is making Python 1.6.1 available to Licensee on an "AS IS"
    basis.  CNRI MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
    IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, CNRI MAKES NO AND
    DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
    FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON 1.6.1 WILL NOT
    INFRINGE ANY THIRD PARTY RIGHTS.

    5. CNRI SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
    1.6.1 FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
    A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON 1.6.1,
    OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

    6. This License Agreement will automatically terminate upon a material
    breach of its terms and conditions.

    7. This License Agreement shall be governed by the federal
    intellectual property law of the United States, including without
    limitation the federal copyright law, and, to the extent such
    U.S. federal law does not apply, by the law of the Commonwealth of
    Virginia, excluding Virginia's conflict of law provisions.
    Notwithstanding the foregoing, with regard to derivative works based
    on Python 1.6.1 that incorporate non-separable material that was
    previously distributed under the GNU General Public License (GPL), the
    law of the Commonwealth of Virginia shall govern this License
    Agreement only as to issues arising under or with respect to
    Paragraphs 4, 5, and 7 of this License Agreement.  Nothing in this
    License Agreement shall be deemed to create any relationship of
    agency, partnership, or joint venture between CNRI and Licensee.  This
    License Agreement does not grant permission to use CNRI trademarks or
    trade name in a trademark sense to endorse or promote products or
    services of Licensee, or any third party.

    8. By clicking on the "ACCEPT" button where indicated, or by copying,
    installing or otherwise using Python 1.6.1, Licensee agrees to be
    bound by the terms and conditions of this License Agreement.

            ACCEPT


    CWI LICENSE AGREEMENT FOR PYTHON 0.9.0 THROUGH 1.2
    --------------------------------------------------

    Copyright (c) 1991 - 1995, Stichting Mathematisch Centrum Amsterdam,
    The Netherlands.  All rights reserved.

    Permission to use, copy, modify, and distribute this software and its
    documentation for any purpose and without fee is hereby granted,
    provided that the above copyright notice appear in all copies and that
    both that copyright notice and this permission notice appear in
    supporting documentation, and that the name of Stichting Mathematisch
    Centrum or CWI not be used in advertising or publicity pertaining to
    distribution of the software without specific, written prior
    permission.

    STICHTING MATHEMATISCH CENTRUM DISCLAIMS ALL WARRANTIES WITH REGARD TO
    THIS SOFTWARE, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
    FITNESS, IN NO EVENT SHALL STICHTING MATHEMATISCH CENTRUM BE LIABLE
    FOR ANY SPECIAL, INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
    WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
    ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT
    OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

    ZERO-CLAUSE BSD LICENSE FOR CODE IN THE PYTHON DOCUMENTATION
    ----------------------------------------------------------------------

    Permission to use, copy, modify, and/or distribute this software for any
    purpose with or without fee is hereby granted.

    THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
    REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
    AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
    INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
    LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
    OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
    PERFORMANCE OF THIS SOFTWARE.

<!-- /pypi-packages -->

## Time zone data

<!-- tzdata: generated by scripts/tzdata-import.mjs; do not edit -->

### tzdata 2026.5 (Apache-2.0), from PyPI

`tzdata/zoneinfo/` holds the zone files of tzdata 2026.5's wheel, unchanged (the IANA time
zone database, compiled; the data itself is in the public domain), which a browser reads for
its local time:
https://files.pythonhosted.org/packages/94/21/1e5995a1c920cce14e4bffae20c665ec10e7ed03ab25e006cd741092b718/tzdata-2026.5-py2.py3-none-any.whl
(SHA-256 b683bd1b6659ddcd810ff02ad09ba821d4bf1065072805063eb35c49617905ac). Its packaging's license is the Apache License 2.0
(tzdata/LICENSE, and LICENSE-APACHE in the repository and in each package that carries the files).

<!-- /tzdata -->

## Data

- `packages/cremona-small/py/_cremona_small.py`: elliptic curves of conductor below 1000 and (in `lib/_sage_ec_qq.py`) twist tie choices through conductor 9999 from John
  Cremona's ecdata (github.com/JohnCremona/ecdata), Artistic License 2.0
  ([LICENSE-Artistic-2.0.txt](LICENSE-Artistic-2.0.txt), ecdata's own
  LICENSE file). It is in the Python package and the `sagebrush` npm
  package, whose license metadata say so.

- `lib/_matlab_turbo.py` and the `turbo` table of `lib/_cmap_data.py`:
  Google's Turbo colormap table (Anton Mikhailov, Google LLC, 2019), Apache
  License 2.0 ([LICENSE-APACHE](LICENSE-APACHE)), the table as published
  and as matplotlib ships it.

### ColorBrewer (Apache-2.0)

`lib/_cmap_data.py` holds, with matplotlib's other colormaps, the ColorBrewer
color schemes in the form matplotlib gives them: Blues, BrBG, BuGn, BuPu,
GnBu, Greens, Greys, OrRd, Oranges, PRGn, PiYG, PuBu, PuBuGn, PuOr, PuRd,
Purples, RdBu, RdGy, RdPu, RdYlBu, RdYlGn, Reds, Spectral, YlGn, YlGnBu,
YlOrBr, YlOrRd, Accent, Dark2, Paired, Pastel1, Pastel2, Set1, Set2 and Set3.
This product includes color specifications and designs developed by Cynthia
Brewer (https://colorbrewer.org/). The license, as matplotlib ships it:

    Apache-Style Software License for ColorBrewer software and ColorBrewer Color Schemes

    Copyright (c) 2002 Cynthia Brewer, Mark Harrower, and The Pennsylvania State University.

    Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software distributed
    under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
    CONDITIONS OF ANY KIND, either express or implied. See the License for the
    specific language governing permissions and limitations under the License.

The Apache License's text is in [LICENSE-APACHE](LICENSE-APACHE).

### Yorick and Gist colormaps (BSD-style)

The colormaps gist_earth, gist_gray, gist_heat, gist_ncar, gist_rainbow,
gist_stern and gist_yarg of `lib/_cmap_data.py` (and their other spellings,
gist_grey and gist_yerg) are Gist's, in the form matplotlib gives them. The
license, as matplotlib ships it:

    BSD-style license for gist/yorick colormaps.

    Copyright:

      Copyright (c) 1996.  The Regents of the University of California.
                             All rights reserved.

    Permission to use, copy, modify, and distribute this software for any
    purpose without fee is hereby granted, provided that this entire
    notice is included in all copies of any software which is or includes
    a copy or modification of this software and in all copies of the
    supporting documentation for such software.

    This work was produced at the University of California, Lawrence
    Livermore National Laboratory under contract no. W-7405-ENG-48 between
    the U.S. Department of Energy and The Regents of the University of
    California for the operation of UC LLNL.


                                  DISCLAIMER

    This software was prepared as an account of work sponsored by an
    agency of the United States Government.  Neither the United States
    Government nor the University of California nor any of their
    employees, makes any warranty, express or implied, or assumes any
    liability or responsibility for the accuracy, completeness, or
    usefulness of any information, apparatus, product, or process
    disclosed, or represents that its use would not infringe
    privately-owned rights.  Reference herein to any specific commercial
    products, process, or service by trade name, trademark, manufacturer,
    or otherwise, does not necessarily constitute or imply its
    endorsement, recommendation, or favoring by the United States
    Government or the University of California.  The views and opinions of
    authors expressed herein do not necessarily state or reflect those of
    the United States Government or the University of California, and
    shall not be used for advertising or product endorsement purposes.


                                    AUTHOR

    David H. Munro wrote Yorick and Gist.  Berkeley Yacc (byacc) generated
    the Yorick parser.  The routines in Math are from LAPACK and FFTPACK;
    MathC contains C translations by David H. Munro.  The algorithms for
    Yorick's random number generator and several special functions in
    Yorick/include were taken from Numerical Recipes by Press, et. al.,
    although the Yorick implementations are unrelated to those in
    Numerical Recipes.  A small amount of code in Gist was adapted from
    the X11R4 release, copyright M.I.T. -- the complete copyright notice
    may be found in the (unused) file Gist/host.c.

### Names of TeX packages and LaTeX commands (facts, names only)

`web/latex/tex-names.ts` (made by `scripts/latex-tex-names.mjs`, Dec 7 2026) is two lists of names, nothing else:
the `.sty` file names in TeX Live's package database (`tlpkg/texlive.tlpdb`, from CTAN's tlnet), and the `\command`
names in the index entries of the LaTeX2e unofficial reference manual (`latex2e.texi`, CTAN
`info/latex2e-help-texinfo`). Only names are included in the generated lists: no description, file content or macro
body from either source. The
LaTeX preview checks a document's `\usepackage` and its commands against them, to say what LaTeX would say.

## Used only by tests and benchmarks (not distributed in any package)

- `upstream/micropython/`: MicroPython's test suite (MIT; its `LICENSE`).
- `upstream/numbl/`: the MATLAB test scripts of numbl (Flatiron Institute),
  `numbl_test_scripts/` at commit e2396e2f, unchanged, minus the scripts listed
  in its `README.md` (Apache-2.0; its `LICENSE`; numbl has no NOTICE file).
  Run only by `scripts/numbl-ratchet.py`, on CI's full tier.
- `conformance/upstream/`: the test suites of CPython, PyPy, GraalPy,
  IronPython and RustPython, each under its own license (the `LICENSE` file
  in its directory).
- `bench/pyperformance/`: from pyperformance (MIT;
  `LICENSE.pyperformance`).
- `scripts/vendor/acorn-8.19.0/`: acorn 8.19.0's `dist/acorn.js`, unchanged
  (MIT; its `LICENSE`). Publisher tooling only: `scripts/js-module-check.mjs`
  parses js packages with it before they are published.
- `test/vendor/just-bash-3.6.0/`: just-bash 3.6.0's CommonJS bundle,
  unchanged (Copyright 2025 Vercel Inc., Apache-2.0; its `LICENSE`), with the
  notices of the npm packages it inlines, all MIT, ISC or BSD-3-Clause
  (`THIRD-PARTY-NOTICES.txt` there). For `test/bash-oracle.test.ts` only.
- `engine/hmf/tests/fixtures/lmfdb-*.txt`: numbers (dimensions of spaces and
  of Galois orbits of Hilbert modular newforms over $\mathbb{Q}(\sqrt 5)$,
  Hecke eigenvalues of the rational ones, the exact Hecke eigenvalues (in
  their coefficient fields) of every newform orbit of level norm at most
  500, rational or not, characteristic polynomials of Hecke operators
  computed from the eigenvalues, and the class groups, narrow class groups,
  regulators and fundamental units of the real quadratic fields of
  discriminant at most 5000) from The LMFDB
  Collaboration, *The L-functions and modular forms database*,
  https://www.lmfdb.org, licensed under the Creative Commons
  Attribution-ShareAlike 4.0 International License
  (https://creativecommons.org/licenses/by-sa/4.0/; lmfdb.org/license).
  Generated by `engine/hmf/tests/fixtures/lmfdb.py`, which records the
  queries and the date in each file. Test fixtures only.
- `bench/bigint/`: a benchmark that links GMP (through `rug`) and malachite,
  both LGPL, as yardsticks for the permissive big-integer libraries. It is
  not part of any package.
- `engine/flint/`: Sagebrush's own bindings to FLINT, which is LGPL-3.0 or
  later, and `engine/oracle/`, the tests and benchmarks that use them (those
  behind `bench/linalg/` among them). No library or package links FLINT;
  `scripts/third-party-notices.mjs` fails if one would.

## In each package

Each distributed package carries its own notices: the Python package
(`engine/py`), `sagebrush` (`packages/sagebrush`) and `sagebrush-web` (`cdn`)
each have a `THIRD-PARTY-NOTICES.txt`, generated by
`scripts/third-party-notices.mjs` (checked in CI), with the derived code and
data they bundle and every Rust crate compiled into their engines, with its
license text.  The notebook page's (`sagebrush`'s file, which the web site,
the desktop app and `sagebrush notebook` serve at `/THIRD-PARTY-NOTICES.txt`)
also lists the npm packages in its bundles (`web/js-dependencies.json`,
from the bundler) with their license files, and KaTeX's fonts, which are
under the SIL Open Font License 1.1 ([LICENSES/OFL-1.1.txt](LICENSES/OFL-1.1.txt)),
not KaTeX's MIT license.  The standalone executables print all of it with
`sagebrush --licenses`, and the release archives hold the same files.

The desktop app's native code (`app/src-tauri`: Tauri, Wry, Tao, their
plugins and platform bindings, 400-odd crates) has its own,
`app/THIRD-PARTY-NOTICES-native.txt`, shipped beside the page's in the app.
Five of those crates (cssparser, cssparser-macros, dtoa-short, option-ext and
selectors, through Tauri) are under the Mozilla Public License 2.0, a file-level
copyleft: they are used unmodified, and their source is on crates.io. The
generator accepts MPL-2.0 for the app only (decided: fine for the app, as are
the AppImage's LGPL system libraries; README.md's table says which
distribution contains what). The app uses the platform's web
view; the Linux AppImage also bundles the build system's shared libraries
(GTK, WebKitGTK, ..., LGPL), which that file does not list. The AppImage
begins with the AppImage runtime, type2-runtime 20251108 (MIT, Copyright (c)
2004-23 probonopd), used unmodified: a static program that contains musl,
squashfuse, zstd, zlib and mimalloc, and libfuse 3.15.0, which is LGPL-2.1.
Its source and build scripts are
https://github.com/AppImage/type2-runtime/tree/20251108. The tools that only
build the AppImage (linuxdeploy, its AppImage plugin and appimagetool, all MIT)
are not in it.

### werift 0.29.4 (MIT), in the agent host

The `sagebrush-host` executables contain werift, a WebRTC library in TypeScript, for the direct connections with a
browser (`host/src/link/direct-run.ts`), unmodified, and what it uses: multicast-dns 7.2.5, dns-packet 5.6.1,
thunky 1.1.0 and @leichtgewicht/ip-codec 2.0.5, all MIT.

Source: https://github.com/shinyoshiaki/werift-webrtc

Copyright (c) shinyoshiaki (its package names the author, and no other holder)
Copyright (c) 2015, 2016, 2018 Mathias Buus (multicast-dns, dns-packet, thunky)
Copyright (c) 2021 Martin Heidegger (ip-codec)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

Portions of werift are ported from libwebrtc (BSD 3-Clause):

Copyright (c) 2011, The WebRTC project authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

  * Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.

  * Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in
    the documentation and/or other materials provided with the
    distribution.

  * Neither the name of Google nor the names of its contributors may
    be used to endorse or promote products derived from this software
    without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### Plotly.js 3.1.0 (MIT)

`web/vendor/plotly/plotly-sagebrush.min.js` is a strict custom partial bundle of
Plotly.js 3.1.0, generated by its upstream custom-bundle tool. The selected
traces are scatter, scattergl, bar, histogram, heatmap, contour, surface,
scatter3d and mesh3d; Plotly's subplot machinery remains included.
`web/vendor/plotly/provenance.json` records the source archive, lockfile,
input and output hashes. `scripts/vendor-plotly.mjs` reproduces the bundle.
Transitive bundled dependencies and their complete license texts are listed
in `web/vendor/plotly/THIRD-PARTY-NOTICES.txt`.
`lib/plotly/express/__init__.py`'s SVG fallback ports Plotly.js 3.1.0's axis autotype, `cleanNumber`,
fast-isnumeric, `dateTime2ms` and category map to Python, so it places points as Plotly.js does.

Source: https://github.com/plotly/plotly.js/tree/v3.1.0

MIT License

Copyright (c) 2016-2024 Plotly Technologies Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

### PDF.js 6.5.438 (Apache-2.0)

`web/vendor/pdfjs/pdf.min.mjs` and `web/vendor/pdfjs/pdf.worker.min.mjs` are
the files `build/pdf.min.mjs` and `build/pdf.worker.min.mjs` of the npm
package `pdfjs-dist` 6.5.438, unmodified: the Files panel's PDF preview
(`sagebrush-pdf.js`, built from `web/pdf/view.ts`, and its worker,
`sagebrush-pdf-worker.js`), loaded when a PDF is first previewed.
`web/vendor/pdfjs/provenance.json` records the registry tarball's integrity
and each file's SHA-256.

The package's data files the preview uses are vendored too, unmodified:
`cmaps/` (Adobe's predefined CMaps, packed into `sagebrush-pdf-cmaps.bin`,
fetched for a CJK font's text), and from `wasm/`, `openjpeg.wasm` and
`jbig2.wasm` (the JPEG 2000 and JBIG2 image decoders, shipped as
`sagebrush-pdf-openjpeg.wasm` and `sagebrush-pdf-jbig2.wasm`), with their
licenses: the CMaps' BSD-3-Clause license (`cmaps/LICENSE`, copyright Adobe
Systems Incorporated); OpenJPEG's BSD-2-Clause license
(`wasm/LICENSE_OPENJPEG`) and PDF.js's for its build (`wasm/LICENSE_PDFJS_OPENJPEG`,
BSD-2-Clause, Mozilla Foundation); PDFium's JBIG2 decoder, BSD-3-Clause
(`wasm/LICENSE_JBIG2`), and PDF.js's for its build (`wasm/LICENSE_PDFJS_JBIG2`,
Apache-2.0, Mozilla Foundation). Their texts follow the Apache License below.
The package's standard fonts, ICC profiles, color-management and scripting
wasm and its non-wasm fallbacks aren't vendored.

Source: https://github.com/mozilla/pdf.js

Copyright 2024 Mozilla Foundation, under the Apache License 2.0
(`web/vendor/pdfjs/LICENSE`, the package's own copy, below).
