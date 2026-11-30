"""Writes the corpus cases as text for the engine's native benchmark
(engine/arith/examples/snf_bench.rs): "id rows cols", then the rows.

    python3 bench/smith/to_text.py CORPUSDIR OUTDIR
"""

import json
import os
import sys

corpus, outdir = sys.argv[1], sys.argv[2]
os.makedirs(outdir, exist_ok=True)
for name in sorted(os.listdir(corpus)):
    if name.endswith(".json"):
        with open(os.path.join(corpus, name)) as f:
            c = json.load(f)
        with open(os.path.join(outdir, c["id"] + ".txt"), "w") as f:
            f.write("%s %d %d\n" % (c["id"], c["rows"], c["cols"]))
            for row in c["m"]:
                f.write(" ".join(map(str, row)) + "\n")
