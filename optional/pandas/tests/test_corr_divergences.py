# The ruled differences of corr and cov from pandas' values (known.json's value_divergences), pinned: this .out is
# Sagebrush's (sagebrush-only.txt). A covariance without missing values is NumPy's cov, whose dot is OpenBLAS's
# fused multiply-adds in an order that depends on the machine; Sagebrush sums the products pairwise. A frame whose
# column was added after construction is two blocks in pandas, so a callable's inputs are a writable copy there.
import numpy as np
import pandas as pd
from _cases import case

D = pd.DataFrame
case("cov.no-missing-dot", lambda: D({"a": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], "b": [0.7, 0.1, 0.5, 0.3, 0.9, 0.2, 0.4]}).cov().to_numpy().tolist())
case("cov.no-missing-dot-overflow", lambda: D({"a": [1e300, -1e300, 1e300], "b": [1e300, 1e300, -1e300]}).cov().to_numpy().tolist())


def added():
    f = D({"a": [0.0, 1.0]})
    f["b"] = [1.0, 0.0]
    return f.corr(lambda a, b: float(a.flags.writeable)).to_numpy().tolist()


case("blocks.added-col-corr-callable", added)
