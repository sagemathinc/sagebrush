"""Check the stored Rill data frames with the R 4.5.3 oracle.

Run with RILL_ORACLE_RSCRIPT set, as for run.py --regen with a local oracle.
The R code reconstructs each frame from the Rill constructor's output and
compares its dput bytes with those of the dataset on the R search path.
"""

import json
import os
from pathlib import Path
import subprocess
import sys

sys.path.append(str(Path(__file__).resolve().parents[1] / "lib"))
from _rill.datasets import make_dataset
from _rill.eval import FRAME_DATASETS
from _rill.values import RList, RVector


def make_df(columns, names, row_names):
    # #2516's constructor contract, so the check runs before frames.py lands.
    return RList(columns, {
        "names": RVector("character", names),
        "class": RVector("character", ["data.frame"]),
        "row.names": row_names,
    })


def auto_rows(n):
    # #2516's automatic row-name marker.
    return RVector("integer", list(range(1, n + 1)), {"automatic": RVector("logical", [True])})


def r_vector(vector):
    if vector.type == "integer":
        elements = ["NA_integer_" if item is None else f"{item}L" for item in vector.data]
    elif vector.type == "double":
        elements = ["NA_real_" if item is None else item.hex() for item in vector.data]
    elif vector.type == "character":
        elements = [json.dumps(item, ensure_ascii=False) for item in vector.data]
    else:
        raise AssertionError(vector.type)
    literal = "c(" + ", ".join(elements) + ")"
    if vector.attrs:
        literal = r_structure(literal, {name: r_vector(value) for name, value in vector.attrs.items()})
    return literal


def r_structure(value, attrs):
    return "structure(" + value + ", " + ", ".join(f"{key} = {val}" for key, val in attrs.items()) + ")"


def r_value(value):
    """Any stored value (rill-data's trees: vectors, lists, data frames, factors, matrices, tables) as an R literal."""
    if isinstance(value, RList):
        literal = "list(" + ", ".join(r_value(v) for v in value.data) + ")"
    else:
        literal = r_vector(RVector(value.type, value.data))
    if not value.attrs:
        return literal
    attrs = {}
    for name, v in value.attrs.items():
        if name == "row.names" and v.type == "integer" and v.attrs and "automatic" in v.attrs:
            attrs[name] = "c(NA_integer_, %dL)" % -len(v.data)
        else:
            attrs[name] = r_value(v)
    # (structure() would reorder row.names and names; attributes<- keeps the recorded order)
    return "`attributes<-`(" + literal + ", list(" + ", ".join(
        "%s = %s" % (json.dumps(k) if not k.replace(".", "").isalnum() or k[0].isdigit() else
                     ("`%s`" % k), v) for k, v in attrs.items()) + "))"


def r_frame(frame):
    columns = "list(" + ", ".join(r_vector(column) for column in frame.data) + ")"
    attrs = {}
    for name, vector in frame.attrs.items():
        if name == "row.names" and vector.type == "integer":
            n = len(vector.data)
            assert vector.data == list(range(1, n + 1))
            count = -n if vector.attrs and vector.attrs["automatic"].data == [True] else n
            attrs[name] = f"c(NA_integer_, {count}L)"
        else:
            attrs[name] = r_vector(vector)
    return r_structure(columns, attrs)


R_CHECK = """
stopifnot(getRversion() == "4.5.3")
options(width = 80, digits = 7, scipen = 0, OutDec = ".")
capture <- function(x, ...) {
    f <- tempfile()
    on.exit(unlink(f))
    dput(x, file = f, ...)
    readBin(f, "raw", n = file.size(f))
}
check <- function(name, stored) {
    ref <- get(name, pos = "package:datasets", inherits = FALSE)
    exact <- c("keepNA", "keepInteger", "niceNames", "showAttributes", "hexNumeric")
    if (!identical(capture(ref), capture(stored)))
        stop(name, ": default dput bytes differ")
    if (!identical(capture(ref, control = exact), capture(stored, control = exact)))
        stop(name, ": exact dput bytes differ")
    cat(name, ": default and exact dput matched byte for byte\n", sep = "")
}
"""


def main():
    rscript = os.environ.get("RILL_ORACLE_RSCRIPT")
    if not rscript:
        raise SystemExit("set RILL_ORACLE_RSCRIPT to the R 4.5.3 oracle")
    checks = []
    for name in sorted(FRAME_DATASETS):
        frame = make_dataset(name, make_df, auto_rows)
        literal = r_frame(frame)
        checks.append(f'check("{name}", {literal})')
        frame.attrs["names"].data[0] = "changed"
        frame.attrs["row.names"].data[0] = "changed"
        for column in frame.data:
            column.data[0] = None
            if column.attrs:
                column.attrs["levels"].data[0] = "changed"
        assert r_frame(make_dataset(name, make_df, auto_rows)) == literal, name
    from _rill.data import SETS
    from _rill.datasets import stored
    for name in sorted(SETS):
        literal = r_value(stored(name))
        checks.append(f'check("{name}", {literal})')
    env = dict(os.environ, LC_ALL="C.UTF-8", TZ="UTC")
    subprocess.run([rscript, "--vanilla", "-"], input=R_CHECK + "\n".join(checks) + "\n",
                   text=True, env=env, check=True, timeout=120)


if __name__ == "__main__":
    main()
