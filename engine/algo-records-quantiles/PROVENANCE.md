# Sources

| Source | Used for |
|---|---|
| R. J. Hyndman, Y. Fan, Sample quantiles in statistical packages, The American Statistician 50 (1996) 361-365 (a scan of the paper, read in full) | equation (1), Definitions 1 to 9, Tables 1 to 3: `quantile.rs` |
| R. J. Hyndman, the paper's page with errata, robjhyndman.com/publications/quantiles/ (section "Errata", read 2026-12-25) | the corrected bound of property P2: SPEC.md section 1, `check/properties.py` |
| NIST/SEMATECH e-Handbook of Statistical Methods, section 7.2.6.2 Percentiles | the example of 12 wafers in `tests/fixed.rs` |
| M. Gimond, ES218 lecture notes (web), chapter 24, sections 24.1 and 24.2 | depths of median and hinges; the example of 11 numbers in `tests/fixed.rs` |
| H. Hofmann, H. Wickham, K. Kafadar, Letter-value plots: boxplots for large data (preprint, vita.had.co.nz) | the recursion d_i = (1 + floor(d_(i-1)))/2 for letter values: `five_number` |
| A. Akinshin, Weighted quantile estimators, arXiv:2304.07265v1, sections 2 and 6 | notation of partial sums of sorted weights. His weighted types use Kish's effective sample size and are not what this pack computes. The R code in his Appendix A was not read or used |
| M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, HAL hal-01351529v3, Algorithms 1 to 3 | Fast2Sum, 2Sum, Fast2Mult: `exact.rs` |
| R documentation pages `quantile`, `fivenum` (stats) and `cut` (base), text only | the meaning of `fuzz`; the comparisons in MERGE.md |
| MATLAB documentation pages `quantile`, `prctile` and `discretize`, text only (read 2026-12-26) | the comparisons in MERGE.md |
| Documentation (docstrings) of SciPy 1.18.1, NumPy 2.5.1, pandas, statsmodels 0.15.0, scikit-learn 1.9.1 | the comparisons in MERGE.md |
| Rust standard library, `f64::total_cmp` in `core/num/f64.rs`, as shown at doc.rust-lang.org/src/core/num/f64.rs.html (read 2026-12-26; that site's documentation was then for 1.101.0), MIT or Apache 2.0 | `key` in `select.rs` is **adapted from it**: the one expression that turns the bits of an `f64` into an integer of the same order. Ours adds 0.0 first, so that -0.0 and 0.0 are one key; `unkey` is its inverse. Licence text: `LICENSE-RUST.txt` |
| Rust standard library documentation, `slice::select_nth_unstable` | linear worst case of the final selection |

Tukey's book (Exploratory Data Analysis, 1977) and Hoare's Algorithm 65 are named in the queue entry; I did not have
either text. Hinges follow the two sources above. The selection in `select.rs` uses the well-known idea of
partitioning around a pivot and keeping the parts that hold wanted ranks; the pivot from a sample, the 40 rounds, the
2^20 limit and the pieces of 1024 are my own choices, justified only by the timings in RESULTS.md. That a median of
medians cuts off a fixed part is proved in SPEC.md section 1 by counting; no source was used for it.
The weighted definitions (a) and (b) are the formulas of the queue entry; (a) is the definition Q(p) = inf{x : F(x) >= p}
of Hyndman and Fan's introduction, applied to the weighted distribution function.

**Licences.** Apart from the one expression in `key` (table above, `LICENSE-RUST.txt`) no code was taken or adapted from any
program. No source file of NumPy,
SciPy, pandas, statsmodels or R was opened. One web search printed a one-paragraph description of the R package
`modi`; its source was not opened and nothing from it is used.

**Black boxes** (called from `check/`, results only): `numpy.quantile`, `numpy.digitize` 2.5.1, `pandas.cut`,
`pandas.qcut`, statsmodels 0.15.0 `DescrStatsW.quantile`. R was not run.

**Our own code** read: the functions of `~/sagebrush-src/lib` named in SPEC.md, to say what exists. Nothing copied.
