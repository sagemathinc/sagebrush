# Third-party notices: @sagebrush/pandas

## pandas 3.1.0 (BSD 3-Clause)

Parts of this package are ported from pandas 3.1.0 (https://github.com/pandas-dev/pandas). Its license is shipped with the package as `py/pandas/_pd_license.py`, whose docstring is pandas' LICENSE verbatim. The ported parts are:

- **`py/pandas/_pd_repr.py`:** the text and HTML reprs, from:
  - `pandas/io/formats/format.py`: SeriesFormatter, DataFrameFormatter, format_array and its formatters, _make_fixed_width, the zero trimming, format_name;
  - `pandas/io/formats/string.py`: StringFormatter;
  - `pandas/io/formats/printing.py`: adjoin, pprint_thing, _pprint_seq, format_object_summary, _TextAdjustment;
  - `pandas/io/formats/html.py`: HTMLFormatter, NotebookFormatter;
  - `pandas/core/indexes/base.py` and `range.py`: Index's repr and formatting.
- **`py/pandas/_pd_options.py`:** the options machinery, from:
  - `pandas/_config/config.py`;
  - the validators of `pandas/core/config_init.py`.
- **`py/pandas/_pd_datetime.py`:** the steps of a string date's fraction (`cast_from_unit`, `pandas/_libs/tslibs/conversion.pyx`) and of the format guessed from the first string (`guess_datetime_format`, `pandas/_libs/tslibs/parsing.pyx`).
- **`py/pandas/_pd_groupby.py`:** the reductions, from `pandas/_libs/groupby.pyx`, and what `agg` does with a function's results and names, from `pandas/core/groupby/ops.py` (`extract_result`, `_cast_pointwise_result`) and `pandas/core/apply.py`.
- **`py/pandas/_pd_frame.py`:** `DataFrame.assign`, from `pandas/core/frame.py`.
- **`py/pandas/_pd_rank.py`:** ranking, from `pandas/_libs/algos.pyx` (rank_1d, rank_2d, rank_sorted_1d, Infinity, NegInfinity) and `pandas/_libs/groupby.pyx` (group_rank).
- **`py/pandas/_pd_combine.py`:** an object column's value counts, from `pandas/_libs/hashtable_func_helper.pxi.in` (value_count_object) and the khash table of `pandas/_libs/include/pandas/vendored/klib/khash.h` and `khash_python.h`.
- **`py/pandas/_pd_corr.py`:** `DataFrame.corr`, `DataFrame.cov`, `Series.corr` and `Series.cov`, from `pandas/core/frame.py`, `pandas/core/series.py` and `pandas/core/nanops.py`, with the steps of `nancorr` and `nancorr_spearman` (and `rank_1d`'s average ranks) of `pandas/_libs/algos.pyx`.

**Reimplemented, not ported:** `py/pandas/_pd_csv.py`'s tokenizer follows the states of `pandas/_libs/src/parser/tokenizer.c`, and its type inference follows the behaviour of `pandas/_libs/parsers.pyx` as measured on the oracle. Neither file's code is copied.
`py/pandas/_pd_corr.py`'s Kendall's tau-b gives the values of `pandas/_libs/algos.pyx`'s `nancorr_kendall` as measured on the oracle, from counts made its own way (sorting and a merge count).

**Names:** `py/pandas/_pd_names.py` lists pandas 3.1.0's public names, taken from `dir()` on the oracle, so that a name outside the subset raises NotImplementedError.

## NumPy 2.5.1 (BSD 3-Clause)

`py/pandas/_pd_rank.py`'s `object_argsort` is ported from NumPy's stable sort of objects, `numpy/_core/src/npysort/timsort_generic.cpp` (npy_atimsort and its helpers) with `OBJECT_compare` of `numpy/_core/src/multiarray/arraytypes.c.src`, so that objects rank in the order np.lexsort gives them. NumPy's license:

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

## klib khash.h 0.2.6 (MIT)

`py/pandas/_pd_combine.py`'s `_khash_buckets` ports the open-addressing hash table of klib's `khash.h` version 0.2.6 (https://github.com/attractivechaos/klib), as vendored in pandas 3.1.0 at `pandas/_libs/include/pandas/vendored/klib/khash.h` with pandas' `khash_python.h` (BSD 3-Clause, above). Its license (pandas' `LICENSES/KLIB_LICENSE`):

```
The MIT License

Copyright (c) 2008-     Attractive Chaos <attractor@live.co.uk>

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
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
