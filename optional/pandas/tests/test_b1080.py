# Positional array-like keys are cast to integer positions on retrieval.
import numpy as np
import pandas as pd
from _cases import case

s = pd.Series([7])
case("iloc-float-list", lambda: s.iloc[[0.0]].tolist())
case("iloc-fractional-list", lambda: s.iloc[[0.5, -1.9]].tolist())
case("iloc-float-array", lambda: s.iloc[np.array([0.0])].tolist())
case("iloc-float-list-out-of-bounds", lambda: s.iloc[[1.1]].tolist())
case("iloc-float-scalar", lambda: s.iloc[0.0])
case("iloc-float-column-list", lambda: pd.DataFrame({"a": [7], "b": [9]}).iloc[:, [1.8]].columns.tolist())
case("iloc-float-column-list-out-of-bounds", lambda: pd.DataFrame({"a": [7], "b": [9]}).iloc[:, [-2.8]].columns.tolist())

df = pd.DataFrame({"a": [7], "b": [9]})
case("iloc-float-row", lambda: df.iloc[[-1.9]].to_numpy().tolist())
case("iloc-float-tuple-row-out-of-bounds", lambda: df.iloc[[-1.9], :].to_numpy().tolist())
case("iloc-float-list-write", lambda: s.iloc.__setitem__([0.5], 100))
