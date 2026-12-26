# Sources
- S. Boldo, G. Melquiond, "Emulation of FMA and correctly rounded sums: proved algorithms using rounding to odd", IEEE Transactions on Computers 57 (4), 2008. The authors' copy was opened
  (guillaume.melquiond.fr/doc/08-tc.pdf). Used: section III, theorem 3 (round to odd with at least two extra bits, then to nearest, equals one rounding). SPEC.md, section 7 repeats the argument for our case.
- pandas documentation (BSD-3), pages Series.interpolate and Series.ffill, read online as version 3.1.2; the black box is 3.1.0 (stored cases) and 3.1.2.
- zoo reference manual, pages na.approx and na.locf, read online as version 1.8-12; the black box is 1.9.1.
- MathWorks documentation, page fillmissing (R2026b), read through a summarising fetch tool: exact wording seen only in short quotes. MATLAB was not run.
- pandas documentation 3, "Examples" of Series.interpolate, Series.ffill and Series.bfill, read online on Dec 26, 2026: the numbers in `published` of tests/fixed.rs.
- MathWorks, page fillmissing, opened again on Dec 26, 2026: a gap of one missing value at an end has size 0, a longer one there a size 1 less than inside.
No text copied. Interpolation and quotient by one estimated digit are written from the definitions in SPEC.md; no paper on gap filling was needed or opened. No tables of constants.

No source of pandas, NumPy, SciPy, zoo or R was opened. zoo (GPL) and SciPy (BSD-3) were installed by R's installer and uv for black-box use only and are not in the pack.
The author is a language model whose training data may have contained these programs; so no rule rests on recollection: each comes from a page above or from a measurement below.

# Black boxes
pandas 3.1.0 and 3.1.2, NumPy 2.5.1, SciPy 1.18.1; R 4.3.3, zoo 1.9.1.
- Hand-made probes: every method with every limit, direction and area on one series; repeated, unsorted, infinite and missing index; infinite and huge values; dtypes; groupby with null keys, limit 0, -1, -2, -3; slinear and zero with a repeated index.
- Random cases: `tests/data/make_pandas.py`, `tests/data/make_zoo.R` (stored: pandas.txt, zoo.txt). Numbers quoted in SPEC.md, sections 4 and 7: `tests/data/differences.py`, also run with pandas 3.1.2.
- `tests/data/fixed.txt` asks no black box: `tests/data/make_fixed.py` computes it from SPEC.md, section 2, in exact fractions.
