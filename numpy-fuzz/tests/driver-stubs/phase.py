"""One strict CLI stub, linked under the three phase names in a temporary directory."""
import argparse
import json
import os
from pathlib import Path
import sys
import time

phase = Path(sys.argv[0]).stem
p = argparse.ArgumentParser(allow_abbrev=False)
p.add_argument("--out", type=Path, required=True)
if phase in ("run", "shrink"):
    p.add_argument("--numpy-python", required=True)
    p.add_argument("--sagebrush", action="append", required=True)
    p.add_argument("-j", type=int, required=True)
    p.add_argument("--deadline", type=float, required=True)
if phase == "run":
    p.add_argument("--seed", type=int, required=True)
    p.add_argument("--count", type=int, required=True)
    p.add_argument("--sagebrush-commit", action="append")
if phase == "triage":
    p.add_argument("--cost", required=True)
a = p.parse_args()
out = a.out
pins = ("NPY_DISABLE_CPU_FEATURES", "OPENBLAS_CORETYPE", "OPENBLAS_NUM_THREADS",
        "OMP_NUM_THREADS", "LC_ALL", "TZ", "PYTHONHASHSEED")
(out / f"{phase}.json").write_text(json.dumps(
    {**vars(a), "env": [os.getenv(key) for key in pins]}, default=str))
print(f"stub {phase}")
if phase == "run":
    status = int(os.getenv("RUN_STATUS", "0"))
    if status:
        sys.exit(status)
    (out / "programs").mkdir()
    (out / "results.jsonl").write_text('{"id":"1-0"}\n')
    (out / "provenance.json").write_text("{}")
    (out / "run-stats.json").write_text('{"programs":1}')
elif phase == "shrink":
    assert (out / "results.jsonl").exists()
    (out / "shrunk").mkdir()
    (out / "shrunk/index.jsonl").write_text("{}\n")
    (out / "shrunk/1-0.ast.json").write_text("{}")
    (out / "shrunk/1-0.py").touch()
    time.sleep(0.06)
elif phase == "triage":
    assert (out / "shrunk/index.jsonl").exists()
    (out / "issues").mkdir()
    (out / "issues/stub.md").touch()
    (out / "signatures.json").write_text("{}")
    (out / "report.md").touch()
    (out / "summary.txt").write_text(f"stub summary ${a.cost}\n")
