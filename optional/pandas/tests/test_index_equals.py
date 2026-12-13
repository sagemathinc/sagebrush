# Index.equals: the dtype is not compared; missing labels in the same place are equal (None and a float NaN, numpy's
# too, each other's, NaT only NaT's); an IntervalIndex equals no object Index of the same intervals (#4779's review).
import numpy as np
import pandas as pd

O = lambda *v: pd.Index(list(v), dtype=object)
nan32 = np.float32("nan")
print(O(None, "A").equals(O(float("nan"), "A")), O(float("nan"), "A").equals(O(None, "A")))
print(O(float("nan"), "A").equals(O(nan32, "A")), O(nan32, "A").equals(O(None, "A")))
print(O(None, "A").equals(pd.Index([np.nan, "A"])), pd.Index([np.nan, 1.0]).equals(O(None, 1)))
print(pd.Index([1.0, np.nan]).equals(pd.Index([1.0, np.nan])), pd.Index([1.0, np.nan]).equals(pd.Index([np.nan, 1.0])))
print(O(pd.NaT).equals(O(pd.NaT)), O(pd.NaT).equals(O(float("nan"))), O(None).equals(O("None")))
print(O(None, "A").equals(O(None)), pd.Index([1, 2]).equals(pd.Index([1.0, 2.0])), pd.Index(["1"]).equals(pd.Index([1])))
ix = pd.qcut([0.0, 1.0, 2.0, 3.0], 2).categories
print(type(ix).__name__, ix.equals(ix), ix.equals(O(*list(ix))), O(*list(ix)).equals(ix))
