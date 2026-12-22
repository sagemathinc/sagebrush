# The ruled difference of concat from pandas (known.json's value_divergences, "concat.object-none-nan"), pinned:
# this .out is Sagebrush's (sagebrush-only.txt). Where an object index has a None label and another index a float
# NaN (or a None the union infers as NaN), pandas' union can make both NaN labels and then reindex the piece with the
# None by its NaN, which it doesn't find: that piece's value at None is lost. Sagebrush keeps the union's labels
# objects, None and NaN apart, so every piece finds its own label and no value pandas keeps is lost; the result may
# differ from pandas in its labels (None for a NaN), its dtype (object for float64 or str) or the extra row holding
# the value pandas drops. Float64 indexes with NaN labels are not affected: those match pandas (test_concat).
import numpy as np
import pandas as pd
from _cases import case

O = lambda v: pd.Index(v, dtype=object)


def labels_of(r):
    return (r.shape, str(r.index.dtype), [(type(v).__name__, v) for v in r.index])


def side_by_side(a, b, **kw):
    def run():
        r = pd.concat([pd.Series([10.0 + k for k in range(len(a))], index=a),
                       pd.Series([20.0 + k for k in range(len(b))], index=b)], axis=1, **kw)
        return labels_of(r), r.to_numpy().tolist()
    return run


def end_to_end(a, b, **kw):
    def run():
        r = pd.concat([pd.DataFrame([[10.0 + k for k in range(len(a))]], columns=a),
                       pd.DataFrame([[20.0 + k for k in range(len(b))]], columns=b)], **kw)
        return [(type(v).__name__, v) for v in r.columns], str(r.columns.dtype), r.to_numpy().tolist()
    return run


xo = pd.DataFrame({"x": [1, 2]}, index=O([None, "a"]))
yo = pd.DataFrame({"y": [3, 4]}, index=O([np.nan, "b"]))
# (pandas: rows NaN, a, NaN, b of str dtype, x's 1 lost; Sagebrush: None, a, NaN, b of object, x's 1 at None)
case("columns-none-nan", lambda: pd.concat([xo, yo], axis=1))
case("columns-none-nan.labels", lambda: labels_of(pd.concat([xo, yo], axis=1)))
case("columns-none-nan-sort", lambda: labels_of(pd.concat([xo, yo], axis=1, sort=True)))
case("columns-series-none-nan", lambda: pd.concat([xo["x"], yo["y"]], axis=1))
# (an object [None, 1] with [2, None]: pandas' rows NaN, 1, 2, NaN of float64 lose both pieces' values at None;
# Sagebrush keeps None one label, both values on it)
case("concat.object-none-nan", side_by_side(O([None, 1]), O([2, None])))
case("none-1-2-none-sort", side_by_side(O([None, 1]), O([2, None]), sort=True))
case("none-1-2-none-axis0", end_to_end(O([None, 1]), O([2, None])))
# (a float NaN with an object None: pandas makes the None a second NaN row and loses its value; Sagebrush a None row)
case("nan-1-none", side_by_side(pd.Index([np.nan, 1.0]), O([None])))
case("nan-1-none-axis0", end_to_end([np.nan, 1.0], [None]))
case("object-nan-1-none-sort", side_by_side(O([np.nan, 1]), [None], sort=True))
