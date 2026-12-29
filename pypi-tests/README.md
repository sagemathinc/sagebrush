# Curated PyPI packages

Sagebrush carries a short, curated list of pure-Python packages from PyPI
(William, Oct 16: "a curated PyPI allowlist, which users can easily search").
Each one is a Sagebrush package, `packages/pypi-<name>/`, imported on first use
in Python and Sage mode, like any other package (packages/registry.json,
src/compile.ts).

## What a curated package is

- **One pinned wheel.** The package's `sagebrush.json` records the wheel's URL
  on files.pythonhosted.org and its SHA-256 (`source.pypi`).
  - `scripts/pypi-import.mjs PROJECT VERSION` downloads it, checks the hash
    and every file against the wheel's RECORD, and writes the package. Only a
    pure-Python wheel (`*-none-any`) with Python sources is accepted.
  - The sources are committed, unchanged, so a reviewer reads exactly the
    bytes a build loads, and builds stay offline.
  - `node scripts/pypi-import.mjs --check` (CI) re-derives every committed
    package from its pinned wheel and fails on any difference. It also checks
    the license notices and that web/llms.txt names the package.
- **Permissive licenses only**: MIT, BSD, Apache-2.0, ISC or PSF. The license
  goes into NOTICE.md (generated) and the third-party notices of every
  distribution that carries the library.
- **No C extensions and no third-party JavaScript.** Where a project has C
  speedups whose pure-Python path differs, it is left out.

## Tested before it is listed

`pypi-tests/<name>/` holds the project's own test suite, copied unchanged from
its source at the release (SOURCE.json pins the archive's URL and SHA-256, and
each file's). `python3 pypi-tests/run.py` runs it under CPython 3.14 and under
Sagebrush with pypi-tests/harness.py, one line per test:

- CPython must print the committed `expected.out`;
- Sagebrush must print exactly the same, but for its known differences;
- each must exit 0 with nothing on stderr (the harness writes only its
  records, to stdout), `--refresh` included: a crash or fatal error after
  the expected records fails the run;
- traceback presentation is not compared: a package file's path (the
  repository's, or the CLI bundle's), and CPython's caret lines.

**A package whose tests do not all agree is not listed.** Unimplemented means
an error, never a wrong answer.

An optional `excluded.json` names upstream tests that are outside the package's
declared supported surface, with a plain-language reason for each. The harness
excludes exactly those names under both CPython and Sagebrush and refuses stale,
duplicate, malformed or unexplained entries. Exclusions therefore do not count
as parity results and cannot hide a Sagebrush-only failure.

**Three exceptions.** networkx, mpmath and Pint, below.

**networkx (temporary).** Its suite (292 files) is pytest classes, fixtures and `parametrize`. The harness runs those now ("Suites written for pytest", below), but networkx's suite is not in yet: networkx 3.6.1 is listed on `test/networkx_cases.py`, rows compared with CPython 3.14.10 and networkx 3.6.1 (`test/networkx.test.ts`, which re-checks the recording where `python3` has networkx 3.6.1). Issue #7228 adds its suite with its `excluded.json`; this exception ends when it lands.

**Pint (22 tests).** Of its 2,758 tests CPython passes 2,594 and skips 153 (what they need, babel, dask, xarray and others, isn't there either), 9 are failures Pint expects, and 2 are excluded with reasons. Sagebrush gives the same result on all but 22, which its known.json lists: each is a feature Sagebrush refuses in words (NumPy's timedelta64, float16 and masked arrays, eigenvalues of complex matrices, scipy.optimize.milp, a deep copy of a whole registry), never another answer. They could pass once those are in Sagebrush, so this is an exception to "only when no Sagebrush could pass it"; each entry goes when its feature lands, as a known test that starts to pass fails the run.

**mpmath.** Its suite (341 tests) already runs on every PR in
CI's numeric group, in parallel, through `bench/mpmath/compare.py`, which is its
gate. Running it here as well, serially, would add 7+ minutes and no coverage.
So `pypi-tests/mpmath/` is the pinned listing (SOURCE.json, expected.out and
`--refresh`), and its SOURCE.json names that gate (`"gate"`). The default
`run.py` checks its pinned files and skips its suite;
`python3 pypi-tests/run.py mpmath` runs it here. `test/pypi-mpmath.test.ts`
fails if CI stops running compare.py over the same release, or if the files
diverge.

## Suites written for pytest

A SOURCE.json with `"pytest": {"package": "pint.testsuite"}` is collected as pytest collects it, by
`pypi-tests/shim/_collect.py`: test functions and `Test*` classes in the order they are written, fixtures (a module's,
a class's, conftest.py's), `parametrize` (each case a test of its own, `module.Class.function[id]`), marks, `subtests`,
`importorskip` and `xfail`. `package` is the name the tests' relative imports need. No pytest is installed: the shim
has what the suites use, and fails on anything else. Other keys:

- `"requires"`: the curated packages the package imports, put on CPython's path beside it.
- `"gate"`: the test file that runs the suite in CI, with the reason `run.py`'s default run leaves it out. Pint's is
  `test/pypi-pint.test.ts`: a pull request runs five of its modules, the long tier all of them, each in its own process,
  against the committed `expected.out`. `python3 pypi-tests/run.py pint` runs both sides, and needs a `python3` that has
  NumPy 2.5.1 and SciPy 1.18.1.

`PYPI_TESTS_ONLY=test_numpy.` runs one module.

## Known differences

Sometimes a test cannot pass anywhere but CPython, whatever Sagebrush does.
`test_ref_counts` lists CPython's heap with `gc.get_objects()`, which a
JavaScript engine cannot provide. Such a test may be listed in
`packages/pypi-<name>/known.json`:

```json
{"tests": [{"test": "module.test_function", "error": "AttributeError", "message": "module 'gc' has no attribute 'get_objects'", "reason": "in plain words"}]}
```

The coordinator's conditions (Oct 17):
- **Exactly that failure.** The runner requires Sagebrush's result for each
  listed test to be exactly that failure, where CPython passes: its line
  `module.test_function: FAIL <error>: <message>`, the exception type and
  its message's first line as the harness prints them. A failure of the
  same type with another message fails the run. It is an error, never a
  wrong answer.
- **Nothing else.** Any other difference fails the run. So does a known test
  that starts passing, so that its entry gets removed.
- **Named fully.** A test in a class or a case of a `parametrize` is named with them, as its line in expected.out is:
  `module.Class.function[id]`. An excluded.json entry may also name a whole module.
- **Visible.** The package's search entry shows each known difference in
  plain words (`sagebrush --search <name>`, lib/_python_docsearch.py).
- **Reviewed.** Reviewers check every known.json entry.

## Adding a package

1. `node scripts/pypi-import.mjs PROJECT VERSION [SPDX]` (SPDX when PyPI's
   license metadata is not one of the plain names), then `node scripts/packages.mjs`
   and `node scripts/third-party-notices.mjs` (the package's NOTICE.md section
   is in the sagebrush package's generated notices; CI's checks compare them).
2. Copy its upstream tests into `pypi-tests/<name>/upstream/` with SOURCE.json,
   and its LICENSE. A file it reads beside its modules (Pint's `default_en.txt`) comes with `--data=PATH,...`, a part left
   out with `--exclude=`; packages it imports are added first, each the same way. Write expected.out with `python3 pypi-tests/run.py --refresh <name>`.
3. `python3 pypi-tests/run.py <name>` must agree. Fix Sagebrush, or list a
   known difference only when no Sagebrush could pass it.
4. Name it in web/llms.txt with its version, and send it for review:
   correctness (fidelity), and provenance, licenses and the supply chain.
