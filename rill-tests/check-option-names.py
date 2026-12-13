"""Check Rill's list of R's own options (lib/_rill/access.py R_OPTIONS) with the R 4.5.3 oracle.

Run with RILL_ORACLE_RSCRIPT set, as for run.py --regen with a local oracle.
R's own options are every name R's ?options page documents (an item may name
more than one) and every name a vanilla session sets; the check prints any
name the oracle has and R_OPTIONS lacks, or the reverse, and exits 1 then.
Only the help page's text and names(options()) are read: R as a black box.
"""

import os
from pathlib import Path
import subprocess
import sys

sys.path.append(str(Path(__file__).resolve().parents[1] / "lib"))
from _rill.access import R_OPTIONS

SCRIPT = r"""
db <- tools::Rd_db("base")
txt <- capture.output(tools::Rd2txt(db[[grep("/options.Rd$|^options.Rd$", names(db))[1]]]))
heads <- sub(":.*$", "", grep("^ *[‘'][A-Za-z0-9._]+[’'](, *[‘'][A-Za-z0-9._]+[’'])*:", txt, value = TRUE))
doc <- gsub("[‘’']", "", unlist(regmatches(heads, gregexpr("[‘'][A-Za-z0-9._]+[’']", heads))))
cat(sort(unique(c(doc, names(options())))), sep = "\n")
"""


def main():
    rscript = os.environ.get("RILL_ORACLE_RSCRIPT")
    if not rscript:
        raise SystemExit("no oracle: set RILL_ORACLE_RSCRIPT to a local R 4.5.3 Rscript")
    env = {"LC_ALL": "C.UTF-8", "TZ": "UTC", "PATH": os.environ.get("PATH", "")}
    p = subprocess.run([rscript, "--vanilla", "-"], input=SCRIPT, capture_output=True, text=True, env=env)
    if p.returncode:
        raise SystemExit(p.stderr)
    oracle = set(p.stdout.split())
    missing, extra = sorted(oracle - R_OPTIONS), sorted(R_OPTIONS - oracle)
    for n in missing:
        print("R has, R_OPTIONS lacks:", n)
    for n in extra:
        print("R_OPTIONS has, R lacks:", n)
    print("%d names, %d in R_OPTIONS" % (len(oracle), len(R_OPTIONS)))
    sys.exit(1 if missing or extra else 0)


if __name__ == "__main__":
    main()
