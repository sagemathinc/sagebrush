"""Write test/scipy_hyp2f1_refs.json from Arb's values (arb.py): python mkrefs.py ROWS, rows a, b, c, x, value a family."""
import json
import sys
import numpy as np
from corpus import families

out = {}
for name in families(8):
    x, r = np.load(name + ".npy").T, np.load(name + ".arb.npy")
    y = np.load(name + ".out.npy")[:len(r)]
    size = np.abs(r[:, 0])
    ok = np.flatnonzero((size > 1e-290) & (size < 1e300) & np.isfinite(y) & (y != 1))
    out[name] = [[float(v) for v in x[i]] + [float(r[i, 0])] for i in ok[:int(sys.argv[1])]]
with open("scipy_hyp2f1_refs.json", "w") as f:
    f.write("{\n" + ",\n".join(json.dumps(k) + ": [\n" + ",\n".join(json.dumps(r) for r in v) + "\n]" for k, v in out.items()) + "\n}\n")
