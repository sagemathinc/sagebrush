# qcut of a nested list that holds itself, or the same list many times over:
# Sagebrush raises numpy's inhomogeneous-shape error at once.  NumPy 2.5.1's
# shape discovery runs on without end for both, so this test's .out is
# Sagebrush's; it checks that qcut ends, not identity with pandas.
import pandas as pd
from _cases import case

x = []
x.extend([x, x])
case("self-twice", lambda: pd.qcut(x, 2))
y = [1]
for _ in range(40):
    y = [y, y]
case("shared-deep", lambda: pd.qcut(y, 2))
z = [[]]
for _ in range(40):
    z = [z, z]
case("shared-deep-empty", lambda: pd.qcut(z, 2))
