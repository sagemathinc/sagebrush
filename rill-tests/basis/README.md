# Where the statistics functions, the operators and dates come from

`median()`, `quantile()`, `IQR()`, `mad()`, `var()`, `sd()`, `cov()` and `cor()` in `lib/_rill` (`median.py`, `quantiles.py`, `mad.py`, `spread.py`) are written from R's public help pages, named publications, recorded results, what R 4.5.3 answered as a black box, and written derivations. `sd()`, `cov()` and `cor()` are in `var/`, `IQR()` in `quantile/`.

The operators, `&&`, `||`, `xor()`, `any()`, `all()`, `isTRUE()`, `isFALSE()`, `abs()` and `sign()` (`arithmetic/`), and `round()`, `signif()`, `%%`, `%/%` and the division and powers of complex numbers, data frames, time differences and series (`rounding/`) are written in the same way. Their code is in `lib/_rill/parts/`, their tests in `test/rill-parts/`.

Dates and time differences (`dates/`: `as.Date()`, `format()`, `difftime()`, `seq()`, `cut()`, their operators and summaries) are written in the same way. Their code is in `lib/_rill/parts/dates/`, their tests in `test/rill-parts/dates/`.

The other folders here are each named like the folder of `lib/_rill/parts/` they describe: `linear/` is about `lib/_rill/parts/linear/`. They were written under the same test, and their tests are in `test/rill-parts/`.

The authors are AI models. They may have seen R's own code in training, and say so in `START.md`, without saying what they remember. So each function was written under this test:

1. Every step rests on a source the author opened, on recorded results that fix it, on what R was observed to answer, or on a derivation that is written out. Memory is no basis.
2. A step without a basis isn't written: the function refuses that input in our own words.
3. What the sources leave free (order, structure, names, messages) is arranged on purpose in our own way.
4. A second reader who didn't write it checks each step and looks for likeness to R's code.

| File | What it holds |
|---|---|
| `BASIS.md` | one row for each step, with its source. The numbers in brackets in the code are these rows |
| `DESIGN.md` | the arrangement, why the results are exact, and how much memory they need |
| `DIFFERENCES.md` | recorded results that differ, and inputs that are refused |
| `START.md` | what the author stated before writing |

## Words in these files

- **Case**, **CASES.md**: recorded programs of `rill-tests/`, which the authors got as a numbered list. `test/rill-stats/` runs them.
- **Observed**, **asked**, **rcheck**, and labels such as A19, b17 or a36.1: the author wrote a small program and R 4.5.3 answered it. `rcheck` is the guarded command the programs went through. It gives back only what a program prints and refuses programs that would show R's own code. "Withheld" means that it gave no answer. The programs and answers (ASKED.md and the folder `asked/`) aren't kept here. `test/rill-stats/` holds many of them as tests.
- **Point 1**, **ANSWERS.md**, **SETTLE-ANSWERS.md**: decisions of the coordinator, also an AI model, on questions of the authors and second readers.
- **OUT**, **replaced**: a step that is no longer in the code. The row stays, so that the numbers keep their meaning.
- **TASK.md**, **QUESTIONS.md**, **PROPOSALS.md**, **CHANGES.md**, the second readers' reports (`check/`, `report.md`), earlier versions (`previous/`) and the scripts named beside them are working papers that aren't kept here.

`common/DIFFERENCES.md` belongs to no function: it names what the evaluator itself refuses, for all of them.

Two files have other names here: `variance.py` is `spread.py`, and `quantile.py` is `quantiles.py`.
