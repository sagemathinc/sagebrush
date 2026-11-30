"""One Sagebrush Smith-form case, run by run.py on the native package:
    python3 sagebrush_smith.py CASE.json OUT.json REPEATS
writes {"id", "D", "U", "V", "smith_form_s", "elementary_divisors_s", "elementary_divisors"}; the times
are the minimum over REPEATS runs of smith_form() (with U and V) and of elementary_divisors()."""
# ruff: noqa: F401,F403,F405

import json
import sys
import time

import sagebrush.sage  # install the Sage-compatible modules
import _sage_shim

_sage_shim.install()
from sagebrush.sage import *  # noqa: E402,F401,F403

case_path, out_path, repeats = sys.argv[1], sys.argv[2], int(sys.argv[3])
with open(case_path) as f:
    case = json.load(f)
A = matrix(ZZ, case["rows"], case["cols"], [x for row in case["m"] for x in row])
ts, te = [], []
for _ in range(repeats):
    t = time.perf_counter()
    D, U, V = A.smith_form()
    ts.append(time.perf_counter() - t)
    t = time.perf_counter()
    e = A.elementary_divisors()
    te.append(time.perf_counter() - t)
r, c = case["rows"], case["cols"]


def rows(m, r, c):
    return [[int(m[i, j]) for j in range(c)] for i in range(r)]


with open(out_path, "w") as f:
    json.dump(
        {
            "id": case["id"],
            "D": rows(D, r, c),
            "U": rows(U, r, r),
            "V": rows(V, c, c),
            "smith_form_s": min(ts),
            "elementary_divisors_s": min(te),
            "repeats": repeats,
            "elementary_divisors": [int(x) for x in e],
        },
        f,
    )
