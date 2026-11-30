# Review findings on the stack that became M1, each a case: object arrays
# through check_array, check_X_y and assert_all_finite; type_of_target of
# objects that aren't strings; a sample_weight of the wrong length in
# confusion_matrix; missing labels in a text Series given as stratify;
# NumPy's division warnings in r2_score(force_finite=False).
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
