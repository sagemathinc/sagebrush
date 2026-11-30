# numpy.linalg.lstsq's KNOWN rows (B86): 14 systems whose solution x is beyond float64's range (or underflows below
# it). NumPy 2.5.1 gives NaN or +0 there (LAPACK dgelsd's order of operations); Sagebrush gives +-inf or a signed
# zero and doesn't emulate that order. b86_lstsq_known.json holds each row's inputs, NumPy's x and Sagebrush's x.
# Both sides print the same lines; each side checks its own recorded x (Sagebrush's exactly, signs of infinities
# and zeros by math.copysign; NumPy's NaN and zero pattern) and exits 1 on a change.
import json
import math
import sys

import numpy as np

sagebrush = sys.implementation.name == "pyjs"
known = json.load(open("b86_lstsq_known.json"))
changed = []
for r in known["rows"]:
    a = np.array([[float.fromhex(v) for v in q] for q in r["a"]])
    b = np.array([float.fromhex(v) for v in r["b"]]).reshape(r["b_shape"])
    x, resid, rank, _ = np.linalg.lstsq(a, b)
    got = [float(v) for v in np.asarray(x).ravel()]
    want = [float.fromhex(v) for v in r["sagebrush_x" if sagebrush else "numpy_x"]]
    if len(got) != len(want):
        ok = False
    elif sagebrush:
        # (exact, NaN never expected; the sign of an infinity or a zero by copysign)
        ok = all(g == w and math.copysign(1, g) == math.copysign(1, w) for g, w in zip(got, want))
    else:
        # (NumPy's NaNs and zeros where recorded, its finite entries close: its BLAS may round differently)
        ok = all((math.isnan(w) and math.isnan(g)) or (w == 0 and g == 0) or
                 (math.isfinite(w) and w != 0 and abs(g - w) <= 1e-12 * abs(w)) for g, w in zip(got, want))
    if not ok:
        changed.append((r["row"], got))
    print("row", r["row"], "shape", a.shape, "rank", int(rank), "residuals", [float("%.10g" % v) for v in resid])
if changed:
    side = "Sagebrush" if sagebrush else "NumPy"
    for row, got in changed:
        print("%s's x changed for KNOWN row %d: %r" % (side, row, got), file=sys.stderr)
    print("b86_lstsq_known.json: the KNOWN rows need re-review (x beyond float64's range: see NUMPY.md)", file=sys.stderr)
    sys.exit(1)
print(len(known["rows"]), "KNOWN rows as recorded")
