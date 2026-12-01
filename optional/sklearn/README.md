# @sagebrush/sklearn

Sagebrush's sklearn 0.x: a subset of scikit-learn 1.9.1's API, in Python over Sagebrush's numpy and pandas, as an optional package. `import sklearn` works in a notebook with the package set; `sklearn.__version__` and `importlib.metadata.version("scikit-learn")` both give the package's own version, 0.1.0.

## The subset, so far

- **Estimators:** `BaseEstimator` with get_params, set_params and scikit-learn's text repr; `clone`; `ClassifierMixin`, `RegressorMixin`, `TransformerMixin` and `MetaEstimatorMixin`; `is_classifier`, `is_regressor`; the estimator tags.
- **Configuration:** `get_config`, `set_config` and `config_context`, with scikit-learn's keys.
- **Input checks (`sklearn.utils.validation`):** `check_array` and `check_X_y` for numpy arrays, lists and pandas DataFrames and Series of numbers and booleans, `validate_data` with `n_features_in_` and `feature_names_in_`, `check_is_fitted`, `check_random_state`, `check_scalar`, `column_or_1d` and the other checks, with scikit-learn's messages.
- **Utilities (`sklearn.utils`):** `Bunch`, `resample`, `shuffle`, `gen_batches`, `gen_even_slices` and `_safe_indexing`.
- **Metrics (`sklearn.metrics`):** `r2_score`, `mean_squared_error`, `root_mean_squared_error` and `mean_absolute_error` (sample weights; multioutput as raw values, a uniform average or custom weights; `r2_score` also with "variance_weighted" and `force_finite`), and, for binary and multiclass targets, `accuracy_score`, `confusion_matrix`, `multilabel_confusion_matrix`, `precision_recall_fscore_support`, `precision_score`, `recall_score`, `f1_score`, `fbeta_score` and `classification_report`. The tested values match scikit-learn's to the bit, except where a result goes through `np.dot`, whose summation order isn't OpenBLAS's: weighted, unnormalized `accuracy_score` is held to a relative 1e-12 of the exactly rounded sum instead, for weights that don't cancel (known.json's `tolerances`, which also cover weighted `StandardScaler`). Multilabel indicator targets are not supported yet.
- **Targets (`sklearn.utils.multiclass`):** `type_of_target`, `unique_labels`, `is_multilabel` and `check_classification_targets`. A pandas Series of strings works as labels: its values are a str array inside, where scikit-learn makes an object array.
- **Splitting (`sklearn.model_selection`):** `train_test_split` (with `stratify`), `KFold`, `StratifiedKFold`, `ShuffleSplit`, `StratifiedShuffleSplit`, `LeaveOneOut` and `check_cv`, drawing the same indices as scikit-learn for the same `random_state`; `resample` with `stratify`.
- **Pipelines and baselines:** `Pipeline` and `make_pipeline` (named steps, slicing, `stepname__parameter` fit parameters, verbose timing; no caching or metadata routing), `StandardScaler` (weights, NaNs, `partial_fit`, float32), `DummyClassifier` (all strategies but "stratified") and `DummyRegressor`. Estimators check their parameters at fit with scikit-learn's `InvalidParameterError` messages.
- **Preprocessing:** MinMaxScaler (dense data, NaNs, clipping, partial fits and inverse transforms), OneHotEncoder (dense output with `sparse_output=False`, explicit or inferred categories, drop and unknown handling), and PolynomialFeatures (degree ranges, interactions, bias, C/Fortran order and powers). Feature-name outputs are object arrays. OneHotEncoder refuses sparse output, infrequent-category grouping and inverse transforms.
- **Linear models (`sklearn.linear_model`):** dense `LinearRegression` with `positive=False`, and dense `Ridge` with `solver="auto"` or `solver="cholesky"` and `positive=False`. Both support sample weights and multiple outputs. Ridge accepts a shared penalty or separate penalties per output.
- **Clustering (`sklearn.cluster`):** dense `KMeans` with Lloyd's algorithm: k-means++, "random", array or callable initialization, restarts (`n_init`), sample weights and float32, with the same RandomState draws as scikit-learn. `fit`, `predict`, `fit_predict` and `score`. It refuses `algorithm="elkan"`, and an empty-cluster relocation whose result would rest on NumPy's argpartition order (two or more empty clusters, or a tie for the farthest sample).
- **Datasets:** `load_wine`, `load_iris`, `load_breast_cancer` and `load_digits`, with `return_X_y` and `as_frame`. The data (about 237 KB) is a package of its own, `@sagebrush/sklearn-datasets`, fetched from the package set the first time a loader is called, never from the internet.

**Dependencies:** none that `import sklearn` fetches. pandas, as in scikit-learn, is optional: it is imported only for `as_frame=True`, and a DataFrame passed in has already brought it. pandas and the datasets' data are the manifest's `optional_requires` (optional/README.md).

Every other scikit-learn name raises `NotImplementedError("... is not in Sagebrush's sklearn 0.x subset")`; a name scikit-learn doesn't have raises `AttributeError`, as there. Submodules are reached as names, not always as modules: `import sklearn.experimental` works, but its enabling modules (`enable_iterative_imputer` and the others) are names that raise `NotImplementedError`, so `import sklearn.experimental.enable_iterative_imputer` raises `ModuleNotFoundError`, as does `import sklearn.externals` (scikit-learn's vendored code, whose attribute `sklearn.externals` raises `NotImplementedError`). NumPy's floating-point warnings, which Sagebrush's numpy doesn't give yet, are given only by `r2_score`'s final division (divide by zero, overflow and invalid value, honouring `np.errstate`); an overflow elsewhere, such as in the squared residuals, is silent. An object array is checked as scikit-learn checks it (`dtype="numeric"` converts it to float64; otherwise only NaN is looked for), but a pandas DataFrame or Series of text, which scikit-learn turns into an object array, is still refused, and `feature_names_in_` is a str array. `tests/test_unsupported.py` lists each such divergence, and `known.json` gives the reason for each one.

## Tests

`tests/test_*.py` run under the built CLI with the package set (`node scripts/optional-packages.mjs test --pkgset ...`). Each is compared with its `.out`:

- **scikit-learn's own output** (`tests/oracle/`, recorded by `tests/gen-oracle.sh` in the environment `tests/oracle-env.txt`; `tests/ORACLE.md`) for every other test;
- **Sagebrush's output** for the tests listed in `tests/sagebrush-only.txt`, where the oracle can't speak: `test_unsupported`, `test_version` and `test_known` (which checks `known.json`, and that every test is either in that list or has an oracle output, never both).

After changing a file under `py/`, run `python3 -I tests/gen-manifest.py optional/sklearn` to update `sagebrush.json`.

## Notices

See `NOTICE.md`. The licenses ship as `py/sklearn/_sk_license.py`.
