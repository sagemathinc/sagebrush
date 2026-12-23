# seaborn.heatmap's mask and range.  test/seaborn_heatmap_mask.out is the output with seaborn 0.13.2.
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
def show(name, f, *a, **k):
    try:
        print(name, f(*a, **k))
    except Exception as e:
        print(name, type(e).__name__, e)
    plt.close("all")
import pandas as pd, seaborn as sns
d = pd.DataFrame([[1., 2.], [3., 4.]], index=["A", "B"], columns=["x", "y"])
def cells(data, **k):
    # (the values written, each where it is)
    fig, ax = plt.subplots()
    drawn, text = [], ax.text
    def record(x, y, s, **kw):
        drawn.append((str(s), float(x), float(y)))
        return text(x, y, s, **kw)
    ax.text = record
    sns.heatmap(data, annot=True, cbar=False, fmt="g", ax=ax, **k)
    return sorted(drawn)
T, F = True, False
show("mask", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["x", "y"]))
show("mask rows", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["B", "A"], columns=["x", "y"]))
show("mask cols", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["y", "x"]))
show("mask array", cells, d, mask=np.array([[T, F], [F, F]]))
show("mask shape", cells, d, mask=np.array([[T, F]]))
show("nan", cells, pd.DataFrame([[1., 2.], [float("nan"), 4.]], index=["A", "B"], columns=["x", "y"]),
     mask=pd.DataFrame([[F, F], [F, T]], index=["A", "B"], columns=["x", "y"]))
show("mask other", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["x", "z"]))
show("range", cells, d, vmin=3, vmax=1)
show("range ok", cells, d, vmin=1, vmax=1)
