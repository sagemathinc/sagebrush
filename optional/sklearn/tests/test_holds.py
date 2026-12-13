# Review findings on the stack that became M1, each a case: object arrays
# through check_array, check_X_y and assert_all_finite; type_of_target of
# objects that aren't strings; a sample_weight of the wrong length in
# confusion_matrix; missing labels in a text Series given as stratify;
# NumPy's division warnings in r2_score(force_finite=False). Then the next
# round: weighted averages over labels without support, DummyClassifier's
# constant after set_params, resample of nothing and its parameter checks,
# _safe_indexing by a stepped slice, check_scalar of NumPy scalars, r2_score's
# division overflow and importing sklearn.experimental.
import warnings

import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import StratifiedKFold, StratifiedShuffleSplit, train_test_split
from sklearn.utils import resample
from sklearn.utils.multiclass import type_of_target
from sklearn.utils.validation import assert_all_finite, check_array, check_X_y
from _cases import case

warnings.simplefilter("ignore")


def shown(a):
    return (str(a.dtype), a.shape, a.tolist())


# object arrays: dtype="numeric" converts them to float64; only NaN is looked for in an object array kept as it is
case("object-numeric", lambda: shown(check_array(np.array([["1", "2"]], dtype=object))))
case("object-numbers", lambda: shown(check_array(np.array([[1, 2.5], [3, 4]], dtype=object))))
case("object-nan-numeric", lambda: check_array(np.array([[1.0, float("nan")]], dtype=object)))
case("object-nan-allowed", lambda: shown(check_array(np.array([[1.0, float("nan")]], dtype=object), ensure_all_finite="allow-nan")))
case("object-kept", lambda: shown(check_array(np.array([["a", "b"]], dtype=object), dtype=None)))
case("object-kept-nan", lambda: check_array(np.array([["a", float("nan")]], dtype=object), dtype=None))
case("object-text-numeric", lambda: check_array(np.array([["a", "b"]], dtype=object)))
case("y-numeric-object", lambda: [shown(a) for a in check_X_y([[1], [2]], np.array(["1", "2"], dtype=object), y_numeric=True)])
case("y-object-kept", lambda: shown(check_X_y([[1], [2]], np.array(["a", "b"], dtype=object))[1]))
case("finite-object-nan", lambda: assert_all_finite(np.array([float("nan")], dtype=object)))
case("finite-object-nan-allowed", lambda: assert_all_finite(np.array([float("nan")], dtype=object), allow_nan=True))
case("finite-object-text", lambda: assert_all_finite(np.array(["a", 1.0], dtype=object)))

# type_of_target: an object array whose first value isn't a string is "unknown"
for y in ([None], [None, None], np.array([1, "a"], dtype=object), np.array(["a", "b"], dtype=object),
          np.array(["a", "b", "c"], dtype=object)):
    case("type_of_target %r" % (y,), lambda: type_of_target(y))
case("type_of_target-raise", lambda: type_of_target([None], raise_unknown=True))

# confusion_matrix: a sample_weight of another length (empty too) is refused
case("cm-weight-empty-int", lambda: confusion_matrix([0, 1], [0, 1], sample_weight=np.array([], dtype=np.int64)))
case("cm-weight-empty-list", lambda: confusion_matrix([0, 1], [0, 1], sample_weight=[]))
case("cm-weight-short", lambda: confusion_matrix([0, 1, 1], [0, 1, 0], sample_weight=[1, 2]))
case("cm-weight-ok", lambda: confusion_matrix([0, 1, 1], [0, 1, 0], sample_weight=[1, 2, 3]).tolist())

# missing labels in a text Series given as stratify: refused, not a class of their own
y_nan = pd.Series(["a", "a", np.nan, np.nan], dtype="str")
case("tts-stratify-nan", lambda: train_test_split([0, 1, 2, 3], stratify=y_nan, test_size=2, random_state=0))
case("sss-nan", lambda: list(StratifiedShuffleSplit(n_splits=1, test_size=2, random_state=0).split(np.zeros((4, 1)), y_nan)))
case("resample-stratify-nan", lambda: resample([0, 1, 2, 3], stratify=y_nan, random_state=0))
case("tts-stratify-text", lambda: train_test_split([0, 1, 2, 3], stratify=pd.Series(["a", "a", "b", "b"], dtype="str"),
                                                  test_size=2, random_state=0))

# r2_score(force_finite=False) of a constant y_true: NumPy's division warnings, under np.errstate
from sklearn.metrics import r2_score


def r2_warned(y_true, y_pred, **errstate):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        with np.errstate(**errstate):
            v = r2_score(y_true, y_pred, force_finite=False)
    return v, [(c.category.__name__, str(c.message)) for c in w]


case("r2-divide-warning", lambda: r2_warned([2, 2], [1, 1]))
case("r2-invalid-warning", lambda: r2_warned([2, 2], [2, 2]))
case("r2-divide-ignored", lambda: r2_warned([2, 2], [1, 1], divide="ignore"))
case("r2-divide-raise", lambda: r2_warned([2, 2], [1, 1], divide="raise"))
case("r2-multioutput", lambda: r2_warned([[2, 1], [2, 3]], [[1, 1], [2, 3]]))

# weighted averages over labels without support: the weights sum to zero, so the plain mean of the scores
from sklearn.metrics import (accuracy_score, classification_report, f1_score, mean_absolute_error,
                             precision_recall_fscore_support)

for zd in (1, 0, "warn"):
    case("prfs-weighted-no-support zd=%r" % (zd,),
         lambda: precision_recall_fscore_support([0, 1], [0, 1], labels=[2], average="weighted", zero_division=zd))
case("prfs-weighted-some-support",
     lambda: precision_recall_fscore_support([0, 1], [0, 1], labels=[2, 0], average="weighted", zero_division=1))
case("f1-weighted-no-support", lambda: f1_score([0, 1], [1, 0], labels=[3], average="weighted", zero_division=1))
case("report-weighted-no-support",
     lambda: classification_report([0, 1], [0, 1], labels=[2], zero_division=1, output_dict=True)["weighted avg"])
case("report-text-no-support", lambda: classification_report([0, 1], [0, 1], labels=[2], zero_division=1))
case("accuracy-zero-weights", lambda: accuracy_score([0, 1], [0, 1], sample_weight=[0, 0]))
case("mae-zero-weights", lambda: mean_absolute_error([0, 1], [0, 1], sample_weight=[0, 0]))

# DummyClassifier(strategy="constant") predicts its constant as set_params left it
from sklearn.dummy import DummyClassifier


def dummy_constant_list():
    clf = DummyClassifier(strategy="constant", constant=0).fit([[0], [1]], [0, 1])
    clf.set_params(constant=[0, 1])
    return clf.predict([[0], [1]]).tolist()


case("dummy-constant-list", dummy_constant_list)

# resample: nothing from nothing; its parameters checked as validate_params checks them
case("resample-empty", lambda: resample([], random_state=0))
case("resample-empty-array", lambda: resample(np.zeros((0, 2)), random_state=0).shape)
case("resample-empty-no-replace", lambda: resample([], replace=False, random_state=0))
case("resample-weight-scalar", lambda: resample([0, 1, 2], sample_weight=2, random_state=1))
case("resample-replace-str", lambda: resample([0, 1, 2], replace="no", random_state=1))
case("resample-replace-int", lambda: resample([0, 1, 2], replace=1, random_state=1))
case("resample-random-state-str", lambda: resample([0, 1, 2], random_state="x"))
case("resample-stratify-scalar", lambda: resample([0, 1, 2], stratify=1, random_state=1))
case("resample-replace-np-bool", lambda: resample([0, 1, 2], replace=np.bool_(False), random_state=1))
case("shuffle-random-state-negative", lambda: __import__("sklearn.utils", fromlist=["shuffle"]).shuffle([0, 1], random_state=-1))

# _safe_indexing of a DataFrame by a slice with a step and no bounds
from sklearn.utils import _safe_indexing

frame = pd.DataFrame({"a": [1, 2], "b": [3, 4]})
case("safe-indexing-columns-reversed", lambda: _safe_indexing(frame, slice(None, None, -1), axis=1).columns.tolist())
case("safe-indexing-rows-reversed", lambda: _safe_indexing(frame, slice(None, None, -1), axis=0).index.tolist())
case("safe-indexing-columns-step", lambda: _safe_indexing(frame, slice(None, None, 2), axis=1).columns.tolist())
case("safe-indexing-series-reversed", lambda: _safe_indexing(frame["a"], slice(None, None, -1)).tolist())
case("safe-indexing-columns-int-slice", lambda: _safe_indexing(frame, slice(1, None), axis=1).columns.tolist())

# check_scalar: NumPy's integer and bool scalars are not Python ints
from sklearn.utils import check_scalar
import numbers

for x, t in ((np.int32(3), int), (np.int64(3), int), (np.int32(3), numbers.Integral), (np.uint8(3), (int, float)),
             (np.float64(1.5), float), (np.float32(1.5), float), (np.float32(1.5), numbers.Real),
             (np.bool_(True), int), (np.bool_(True), bool), (np.bool_(True), numbers.Integral), (True, int),
             (3, int), (np.complex128(1), complex), (np.str_("a"), str)):
    case("check_scalar %r %r" % (x, t), lambda: check_scalar(x, "x", t))

# r2_score's division overflowing: NumPy's overflow warning, under np.errstate
case("r2-overflow-warning", lambda: r2_warned([1e-150, 2e-150], [1e10, 1e10]))
case("r2-overflow-raise", lambda: r2_warned([1e-150, 2e-150], [1e10, 1e10], over="raise"))
case("r2-overflow-ignored", lambda: r2_warned([1e-150, 2e-150], [1e10, 1e10], over="ignore"))


# (and with force_finite=True, the default: residuals ~1e300 over a total sum of squares ~1e-10)
def r2_default_warned(y_true, y_pred, **errstate):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        with np.errstate(**errstate):
            v = r2_score(y_true, y_pred)
    return v, [(c.category.__name__, str(c.message)) for c in w]


case("r2-finite-overflow-warning", lambda: r2_default_warned([0.0, 1e-5], [1e150, 1e150]))
case("r2-finite-overflow-raise", lambda: r2_default_warned([0.0, 1e-5], [1e150, 1e150], over="raise"))

# sklearn.experimental imports, as scikit-learn's does
def experimental():
    import sklearn.experimental
    import sklearn
    return sklearn.experimental.__name__, sklearn.experimental is __import__("sys").modules["sklearn.experimental"]


case("import-experimental", experimental)
# weights of both signs summing to zero: refused (r2_score), or the unweighted mean (a weighted average of scores)
case("r2-weights-cancel", lambda: r2_score([1, 2], [1, 2], sample_weight=[-1, 1]))
case("prfs-weighted-weights-cancel",
     lambda: precision_recall_fscore_support([0, 1], [0, 1], sample_weight=[-1, 1], average="weighted"))
# weights summed as np.average sums them, in its float result dtype: uint64 2**63 weights don't wrap to a zero sum
w_u64 = np.array([2 ** 63, 2 ** 63], dtype=np.uint64)
case("accuracy-uint64-weights", lambda: accuracy_score([0, 1], [0, 0], sample_weight=w_u64))
case("mae-uint64-multioutput", lambda: mean_absolute_error([[0, 0]], [[0, 1]], multioutput=w_u64))
case("accuracy-weights-cancel", lambda: accuracy_score([0, 1], [0, 0], sample_weight=[-1, 1]))
case("prfs-weighted-uint64-weights",
     lambda: precision_recall_fscore_support([0, 1], [0, 1], sample_weight=w_u64, average="weighted"))
# resample under skip_parameter_validation: its parameters aren't checked, as validate_params skips them
import sklearn
with sklearn.config_context(skip_parameter_validation=True):
    case("resample-replace-int-skip-validation", lambda: resample([0, 1, 2], replace=1, random_state=1))
# the weighted values summed in np.average's float result dtype too, not only the weights: integer weights near
# their dtype's limits (the largest each holds that a double holds exactly, as Sagebrush's numpy needs), with
# several correct predictions, never wrap the numerator
w_u64_max = np.array([2 ** 64 - 2 ** 11] * 5, dtype=np.uint64)
w_i64_max = np.array([2 ** 63 - 2 ** 10] * 5, dtype=np.int64)
w_i64_4 = np.array([2 ** 62] * 4, dtype=np.int64)
case("accuracy-uint64-weights-all-correct", lambda: accuracy_score([0, 1], [0, 1], sample_weight=w_u64))
case("accuracy-int64-weights-half", lambda: accuracy_score([0, 1, 2, 3], [0, 1, 0, 1], sample_weight=w_i64_4))
case("accuracy-uint64-max-3-of-5", lambda: accuracy_score([0, 1, 2, 3, 4], [0, 1, 2, 0, 0], sample_weight=w_u64_max))
case("accuracy-int64-max-3-of-5", lambda: accuracy_score([0, 1, 2, 3, 4], [0, 1, 2, 0, 0], sample_weight=w_i64_max))
case("accuracy-int64-mixed",
     lambda: accuracy_score([0, 1, 2, 3], [0, 1, 0, 3],
                            sample_weight=np.array([2 ** 63 - 2 ** 10, 2 ** 63 - 2 ** 10, 1, 2 ** 62], dtype=np.int64)))
case("mae-int64-multioutput-half", lambda: mean_absolute_error([[0, 0, 0, 0]], [[1, 0, 1, 0]], multioutput=w_i64_4))
case("mae-uint64-max-multioutput",
     lambda: mean_absolute_error([[0, 0, 0, 0, 0]], [[1, 1, 1, 0, 0]], multioutput=w_u64_max))
case("r2-int64-multioutput",
     lambda: r2_score([[0, 0, 0, 0], [1, 2, 3, 4]], [[0, 1, 0, 1], [1, 2, 3, 3]], multioutput=w_i64_4))
for avg in ["micro", "macro", "weighted"]:
    case("prfs-uint64-max-" + avg, lambda: precision_recall_fscore_support(
        [0, 1, 2, 0, 1], [0, 1, 2, 1, 1], sample_weight=w_u64_max, average=avg))
    case("prfs-int64-max-" + avg, lambda: precision_recall_fscore_support(
        [0, 1, 2, 0, 1], [0, 1, 2, 1, 1], sample_weight=w_i64_max, average=avg))
case("f1-int64-max-binary", lambda: f1_score([0, 1, 1, 0, 1], [0, 1, 1, 1, 1], sample_weight=w_i64_max))
case("report-uint64-max-avgs", lambda: {k: v for k, v in classification_report(
    [0, 1, 2, 0, 1], [0, 1, 2, 1, 1], sample_weight=w_u64_max, output_dict=True).items() if "avg" in k})
# resample's weights checked as NumPy's choice checks p, in its order, before the draw: even a draw of no samples
with sklearn.config_context(skip_parameter_validation=True):
    case("resample-n0-negative-weight",
         lambda: resample([0, 1, 2], n_samples=0, sample_weight=[1, -1, 2], random_state=1))
    case("resample-n0-weights-cancel", lambda: resample([0, 1], n_samples=0, sample_weight=[1, -1], random_state=1))
    case("resample-n2-weights-cancel", lambda: resample([0, 1], n_samples=2, sample_weight=[1, -1], random_state=1))
    case("resample-n0-weights-overflow",
         lambda: resample([0, 1, 2], n_samples=0, sample_weight=[1e308, 1e308, 1], random_state=1))
    case("resample-n0-weights-ok", lambda: resample([0, 1, 2], n_samples=0, sample_weight=[1, 1, 2], random_state=1))
