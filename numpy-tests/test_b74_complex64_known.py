# complex64 exp, sin and cos KNOWN rows (B74, backlog #2734): six arguments past |x| = 88 where Sagebrush's result is
# 1 ulp from NumPy 2.5.1's in one part (2 ulps in both parts of the sixth) (glibc's expf and sincosf round a
# near-halfway case the other way; Sagebrush doesn't port them). b74_complex64_known.json holds each row's argument, NumPy's, master's and Sagebrush's
# parts. Both sides print the same lines; each side checks its own recorded value (Sagebrush's bit for bit, NumPy's
# within 1 ulp: its C library may round differently) and exits 1 on a change.
import json
import sys

import numpy as np

sagebrush = sys.implementation.name == "pyjs"
known = json.load(open("b74_complex64_known.json"))
changed = []
for k, r in enumerate(known["rows"]):
    z = complex(float.fromhex(r["re"]), float.fromhex(r["im"]))
    v = getattr(np, r["fn"])(np.array([z], np.complex64))[0]
    got = [float(v.real), float(v.imag)]
    want = [float.fromhex(h) for h in r["sagebrush" if sagebrush else "numpy"]]
    if sagebrush:
        ok = got == want
    else:
        ok = all(abs(g - w) <= abs(float(np.spacing(np.float32(w)))) for g, w in zip(got, want))
    if not ok:
        changed.append((k, [g.hex() for g in got]))
    print("row", k, r["fn"], "(%s, %s)" % (r["re"], r["im"]), "dtype", v.dtype, "finite", bool(np.isfinite(v)))
if changed:
    side = "Sagebrush" if sagebrush else "NumPy"
    for k, got in changed:
        print("%s's value changed for KNOWN row %d: %r" % (side, k, got), file=sys.stderr)
    print("b74_complex64_known.json: the KNOWN rows need re-review (complex64 past |x| = 88: backlog #2734)", file=sys.stderr)
    sys.exit(1)
print(len(known["rows"]), "KNOWN rows as recorded")
