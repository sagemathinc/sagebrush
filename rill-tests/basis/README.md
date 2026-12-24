# Where the statistics functions come from

`median()`, `quantile()`, `IQR()`, `mad()`, `var()`, `sd()`, `cov()` and `cor()` in `lib/_rill` (`median.py`, `quantiles.py`, `mad.py`, `spread.py`) are written from R's public help pages, named publications, recorded results and written derivations. `sd()`, `cov()` and `cor()` are in `var/`, `IQR()` in `quantile/`.

The authors are AI models. They may have seen R's own code in training, and say so in `START.md`, without saying what they remember. So each function was written under this test:

1. Every step rests on a source the author opened, on recorded results that fix it, or on a derivation that is written out. Memory is no basis.
2. A step without a basis isn't written: the function refuses that input in our own words.
3. What the sources leave free (order, structure, names, messages) is arranged on purpose in our own way.
4. A second reader who didn't write it checks each step and looks for likeness to R's code.

| File | What it holds |
|---|---|
| `BASIS.md` | one row for each step, with its source. The numbers in brackets in the code are these rows |
| `DESIGN.md` | the arrangement, why the results are exact, and how much memory they need |
| `DIFFERENCES.md` | recorded results that differ, and inputs that are refused |
| `START.md` | what the author stated before writing |

"Case" and "CASES.md" are recorded programs of `rill-tests/`, which the authors got as a numbered list; `test/rill-stats/` runs them. "TASK.md", "ANSWERS.md", "QUESTIONS.md", "PROPOSALS.md" and "CHANGES.md" are working papers that aren't kept here.
