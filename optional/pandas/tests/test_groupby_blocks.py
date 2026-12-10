# The ruled groupby difference (known.json's value_divergences): pandas picks its summation path per internal block
# of columns, and a float column added after construction is its own block; Sagebrush's frame treats a frame's
# columns of one float dtype as one block. Each case prints what Sagebrush gives, so a change in which path is taken
# shows up here. pandas 3.1 gives the same as Sagebrush in every case but blocks.added-nan-col and its mean (x sums
# 0.0 and 0.0 there, means 0.0 and 0.0, from numpy's reduceat on [1e100, 1, -1e100, 1]; Sagebrush 1.0 and 0.25), and
# blocks.added-f32-std (pandas float32 and float64: the added column's std doesn't fit float32, a's does, each in its
# own block; Sagebrush float64 for both).
# Sagebrush's own output (sagebrush-only.txt).
import pickle

import numpy as np
import pandas as pd
from _cases import case

v = [1e100, 1.0, -1e100, 1.0] * 2
k = ["a"] * 4 + ["b"] * 4
y = [1.0, np.nan, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]


def added_nan_col():
    df = pd.DataFrame({"k": k, "x": v})
    df["y"] = y
    return df


case("blocks.series", lambda: pd.Series(v).groupby(k).sum().tolist())
case("blocks.series-unsorted", lambda: pd.Series(v[::-1]).groupby(k).sum().tolist())
case("blocks.ctor-same-block", lambda: pd.DataFrame({"k": k, "x": v, "y": y}).groupby("k").sum().to_numpy().tolist())
case("blocks.ctor-no-nan", lambda: pd.DataFrame({"k": k, "x": v, "y": [1.0] * 8}).groupby("k").sum().to_numpy().tolist())
case("blocks.added-nan-col", lambda: added_nan_col().groupby("k").sum().to_numpy().tolist())
case("blocks.added-nan-col-mean", lambda: added_nan_col().groupby("k").mean().to_numpy().tolist())


def added_f32_col():
    df = pd.DataFrame({"k": [1, 1, 2, 2], "a": np.array([1.0, 2.0, 3.0, 5.0], dtype=np.float32)})
    df["b"] = np.array([0.0, 30005.0, 3.0, 5.0], dtype=np.float32)
    return df


case("blocks.ctor-f32-std", lambda: [str(d) for d in pd.DataFrame({"k": [1, 1, 2, 2], "a": added_f32_col()["a"], "b": added_f32_col()["b"]}).groupby("k").std().dtypes])
case("blocks.added-f32-std", lambda: [str(d) for d in added_f32_col().groupby("k").std().dtypes])

# (known.json's other value divergence: StringDtype with no na_value is the str dtype, where pandas makes its nullable
# 'string' dtype with pd.NA, which the subset lacks; a missing value shows NaN here, pd.NA in pandas)
case("str-dtype.no-na-value", lambda: (str(pd.StringDtype()), pd.StringDtype() == "str",
                                       pd.Series(["x", None], dtype=pd.StringDtype()).tolist()))
# (a StringDtype pickled by protocol 0 or 1 before it kept its storage (#4855), with Sagebrush's bytes of then: it loads
# with storage 'python'; and protocol 2's of then)
old_pickles = [b"ccopy_reg\n_reconstructor\np0\n(cpandas\nStringDtype\np1\nc__builtin__\nobject\np2\nNtp3\nRp4\n.",
               b"ccopy_reg\n_reconstructor\nq\x00(cpandas\nStringDtype\nq\x01c__builtin__\nobject\nq\x02Ntq\x03Rq\x04.",
               b"\x80\x02cpandas\nStringDtype\nq\x00X\x06\x00\x00\x00pythonq\x01G\x7f\xf8\x00\x00\x00\x00\x00\x00\x86q\x02\x81q\x03."]
case("str-dtype.old-pickles", lambda: [(lambda d: (type(d).__name__, type(d.storage).__name__, d.storage, d == "str",
                                                   pickle.loads(pickle.dumps(d, 0)).storage))(pickle.loads(b))
                                       for b in old_pickles])
