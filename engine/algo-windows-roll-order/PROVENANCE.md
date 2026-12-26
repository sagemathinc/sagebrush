# Papers
Opened, and the part named was read:
- D. Lemire, "Streaming Maximum-Minimum Filter Using No More than Three Comparisons per Element", arXiv cs/0610046 (2006,
  revised 2007). The monotonic wedge (section 4). Used for min and max, with one wedge instead of his pair.
- J. Suomela, "Median Filtering is Equivalent to Sorting", arXiv 1406.1717 (2014). Abstract and introduction: sort blocks of
  window size, then a cheap pass. The idea of sorting pieces is his; variable windows, the bitmap and the cost proof are ours.
- J. R. Shewchuk, "Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates", Discrete Comput.
  Geom. 18 (1997) 305-363. Found there: Theorem 7 (Knuth's TwoSum), Theorems 17-18 (Dekker's split and product).
Only the bibliographic data confirmed (Crossref); the methods are stated and proved in SPEC.md or are standard definitions:
- P. M. Fenwick, "A new data structure for cumulative frequency tables", Software: Practice and Experience 24 (1994) 327-336.
- W. Pugh, "Skip lists: a probabilistic alternative to balanced trees", Comm. ACM 33 (1990) 668-676. Only in examples/compare.
- T. J. Dekker, "A floating-point technique for extending the available precision", Numer. Math. 18 (1971) 224-242.
- A. Ziv, "Fast evaluation of elementary mathematical functions with correctly rounded last bit", ACM TOMS 17 (1991) 410-423.
- R. J. Hyndman, Y. Fan, "Sample Quantiles in Statistical Packages", Amer. Statist. 50 (1996) 361-365.

# Documentation
pandas `DataFrame.rolling` (window, min_periods, center, closed, step); MathWorks `movmedian` (even k, [kb kf], nanflag, Endpoints);
R's help page of `runmed`. No text copied.

# Black boxes (no source opened)
- pandas 3.1.0 with numpy 2.5.1: tools/make_pandas_cases.py (1067 cases), tools/pandas_errors.py, tools/time_pandas.py, and by hand:
  window bounds for each closed/center, w = 0, ties and odd widths in time windows, the even rule of "nearest", signed zeros,
  infinities, ranks of centred, listed and empty windows.
- pandas 3.1.2 with numpy 2.5.1 (Dec 26): tools/pandas_errors.py again, the midpoint of two large numbers, default min_periods with an
  indexer, ranks of windows without rows. The tests' cases are those of 3.1.0.
- SciPy 1.18.1: `ndimage.minimum_filter1d`, `median_filter`, `percentile_filter` and `signal.medfilt` on ten numbers, for the
  conventions named in MERGE.md.
- R 4.3.3: `runmed(endrule = "keep")` on 20 series (tools/make_r_cases.R).

There are no tables of constants. tests/fixed_cases.txt is made by tools/make_fixed_cases.py (definitions of SPEC.md, rational
arithmetic, standard library of Python only). tests/interp_cases.txt is made by tools/make_interp_cases.py with Python's rational numbers.
The engine's `sagebrush-bigint` is used by check/ only.

On Dec 23 a probe of pandas 3.1.0 with crossed window bounds (end < start) was run without catching the exception, and its traceback showed a few source lines
of pandas/core/window/rolling.py (calls that pass the arguments on, no algorithm). Nothing was taken from them; the probe was rewritten to print only type and message.
