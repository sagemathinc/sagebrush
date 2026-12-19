# The ruled differences of corr and cov from pandas' values (known.json's value_divergences), pinned: this .out is
# Sagebrush's (sagebrush-only.txt). A covariance without missing values is NumPy's cov, whose dot is OpenBLAS's,
# with fused multiply-adds on most machines; Sagebrush adds the products in OpenBLAS's order without them. A frame a
# method consolidated from several blocks is one block in pandas, so a callable's inputs are read-only there;
# Sagebrush takes it as several, and passes a writable copy.
import numpy as np
import pandas as pd
from _cases import case

D = pd.DataFrame
case("cov.no-missing-dot", lambda: D({"a": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], "b": [0.7, 0.1, 0.5, 0.3, 0.9, 0.2, 0.4]}).cov().to_numpy().tolist())
case("cov.no-missing-dot-overflow", lambda: D({"a": [1e300, -1e300, 1e300], "b": [1e300, 1e300, -1e300]}).cov().to_numpy().tolist())


def derived():
    f = pd.concat([pd.Series([0.0, 1.0]), pd.Series([1.0, 0.0])], axis=1).head()
    return f.corr(lambda a, b: float(a.flags.writeable)).to_numpy().tolist()


case("blocks.derived-corr-callable", derived)
