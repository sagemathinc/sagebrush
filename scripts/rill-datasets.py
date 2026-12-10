"""Record R's datasets as Rill's lazy data modules (rill-data: lib/_rill/data/, design/rill.md §5.6).

    RILL_ORACLE_RSCRIPT=/path/to/Rscript python3 scripts/rill-datasets.py [NAME ...]

Runs scripts/rill-datasets.R on the R 4.5.3 oracle (R as a black box: each object's type, values and attributes)
and writes lib/_rill/data/<module>.py for each set, with lib/_rill/data/__init__.py's index of them.  With no
names it re-records every set the index lists.  Each set's published source is written by hand, in our words, in
lib/_rill/DATASETS.md; nothing of R's help text is stored.
"""

import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "lib" / "_rill" / "data"


def module_of(name):
    """The module a set's name is stored in: R's dots become underscores (state.x77 is state_x77)."""
    return re.sub(r"[^A-Za-z0-9_]", "_", name)


def literal(node):
    """A value tree as a Python literal: (type, values, attributes), attributes as ((name, tree), ...); automatic
    row names are ("auto", n)."""
    t = node["t"]
    if t == "auto":
        return '("auto", %d)' % node["n"]
    if t == "list":
        vals = [literal(v) for v in node["v"]]
    elif t == "double":
        vals = [number(v) for v in node["v"]]
    elif t == "integer":
        vals = ["None" if v is None else str(int(v)) for v in node["v"]]
    elif t == "logical":
        vals = ["None" if v is None else ("True" if v else "False") for v in node["v"]]
    elif t == "character":
        vals = ["None" if v is None else json.dumps(v, ensure_ascii=False) for v in node["v"]]
    else:
        raise SystemExit("a value of type %s" % t)
    attrs = ["(%s, %s)" % (json.dumps(k), literal(v)) for k, v in node["a"]]
    return '("%s", (%s), (%s))' % (t, "".join(v + "," for v in vals), "".join(a + "," for a in attrs))


def number(v):
    if v is None:
        return "None"
    if v == "NaN":
        return "NAN"
    if v in ("Inf", "-Inf"):
        return v.replace("Inf", "INF")
    f = float(v)
    r = repr(f)
    # (whole numbers without the ".0": the loader makes every element of a double vector a float)
    return r[:-2] if r.endswith(".0") else r


def main():
    rscript = os.environ.get("RILL_ORACLE_RSCRIPT")
    if not rscript:
        raise SystemExit("set RILL_ORACLE_RSCRIPT to the R 4.5.3 oracle's Rscript")
    names = sys.argv[1:]
    index_path = DATA / "__init__.py"
    if not names:
        names = [k for k, _ in _index(index_path)]
    env = dict(os.environ, LC_ALL="C.UTF-8", TZ="UTC")
    out = subprocess.run([rscript, "--vanilla", str(ROOT / "scripts" / "rill-datasets.R")] + names,
                         capture_output=True, text=True, env=env, check=True, timeout=300).stdout
    DATA.mkdir(exist_ok=True)
    index = dict(_index(index_path)) if index_path.exists() else {}
    for line in out.splitlines():
        name, tree = line.split("\t", 1)
        mod = module_of(name)
        text = literal(json.loads(tree))
        head = ('"""R 4.5.3\'s %s, recorded by scripts/rill-datasets.py (its source: lib/_rill/DATASETS.md)."""\n\n'
                % name)
        uses = [w for w in ("NAN", "INF") if re.search(r"\b%s\b" % w, text)]
        if uses:
            head += "".join({"NAN": 'NAN = float("nan")\n', "INF": 'INF = float("inf")\n'}[w] for w in uses) + "\n"
        (DATA / (mod + ".py")).write_text(head + "VALUE = " + text + "\n")
        index[name] = mod
    body = ('"""rill-data: R\'s datasets, one module per set (scripts/rill-datasets.py); SETS maps each R name to its '
            'module, and tree(name) imports that one module (a static import each, never a computed one)."""\n\nSETS = {\n'
            + "".join('    %s: %s,\n' % (json.dumps(k), json.dumps(v)) for k, v in sorted(index.items())) + "}\n\n\n"
            + "def tree(name):\n"
            + "".join('    if name == %s:\n        from . import %s\n        return %s.VALUE\n' % (json.dumps(k), v, v)
                      for k, v in sorted(index.items()))
            + "    return None\n")
    index_path.write_text(body)
    # (the names alone, outside rill-data: a lookup of a set Rill doesn't hold never loads the family)
    (ROOT / "lib" / "_rill" / "data_index.py").write_text(
        '"""The R names of the sets in rill-data (lib/_rill/data/), written by scripts/rill-datasets.py: a lookup '
        'checks here first, so a set Rill doesn\'t hold never loads the family."""\n\nSETS = frozenset((\n'
        + "".join("    %s,\n" % json.dumps(k) for k in sorted(index)) + "))\n")


def _index(path):
    ns = {}
    exec(compile(path.read_text(), str(path), "exec"), ns)
    return ns["SETS"].items()


if __name__ == "__main__":
    main()
