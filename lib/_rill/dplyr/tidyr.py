"""library(tidyr)'s exports: the ones it shares with tibble (tibble(), as_tibble(), the pipe), and drop_na()."""

from ..eval import NotSupported
from ..frames import _pick_reservation, nrow_of
from ..values import RList, RVector
from .attach import METHODS, _data_and_dots, _trampolined, as_tibble_, pipe, tibble_
from .frame import classed, columns, like, take
from .rlang import RlangError
from .tidyselect import SelectError, select_columns


def _missing_at(col):
    """Whether each element of an atomic column is missing as tidyr counts it: NA, and NaN in a double column."""
    if isinstance(col, RList) or not isinstance(col, RVector) or col.type not in ("logical", "integer", "double",
                                                                                     "character"):
        raise NotSupported("drop_na() of a list or complex column")
    if col.attrs and "dim" in col.attrs:
        raise NotSupported("drop_na() of a matrix column")
    if col.type == "double":
        return [x is None or x != x for x in col.data]
    return [x is None for x in col.data]


def _sliced(col, rows):
    """A column's rows, its element names kept with them (vctrs slices names too)."""
    out = take(col, rows)
    names = col.attrs.get("names") if isinstance(col, RVector) and col.attrs else None
    if names is not None:
        out.attrs = {**(out.attrs or {}), "names": RVector("character", [names.data[r] for r in rows])}
    return out


@_trampolined
def drop_na_(sess, call, args):
    """drop_na(data, ...): data without the rows that have a missing value in any of the columns ... selects (all of
    them when none is given), as tidyr 1.3.2 gives it: NA, and NaN in a double column, count; "" doesn't.  The rows
    kept keep their names when the frame has its own (automatic ones are numbered again); a grouped tibble stays
    grouped by the same variables."""
    # (drop_na's first formal is data, not .data)
    args = [(".data" if name == "data" else name, v) for name, v in args]
    data, dots = yield from _data_and_dots(sess, call, args, "drop_na")
    if any(name is not None for name, _ in dots):
        raise NotSupported("drop_na() with a named selection")
    cols = columns(data)
    names = [k for k, _ in cols]
    for _, c in cols:
        # (a matrix or data frame column, selected or not, isn't sliced by rows here yet)
        if (isinstance(c, RList) and c.attrs and "class" in c.attrs) or (c.attrs and "dim" in c.attrs):
            raise NotSupported("drop_na() of a frame with a matrix or data frame column")
    if dots:
        try:
            picked = select_columns(sess, dots, names)
        except SelectError as err:
            raise RlangError(err.message, call, "drop_na")
        if any(new != names[i] for new, i in picked):
            raise NotSupported("drop_na() with a renaming selection")
        chosen = sorted(set(i for _, i in picked))
    else:
        chosen = range(len(cols))
    n = nrow_of(data)
    # (the whole peak, as filter() admits it: the copy of up to n rows, the row mask and the row positions)
    with _pick_reservation(data, n, len(data.data), (n, "logical"), (n, "integer")):
        keep = [True] * n
        for i in chosen:
            keep = [k and not m for k, m in zip(keep, _missing_at(cols[i][1]))]
        rows = [r for r in range(n) if keep[r]]
        out = like(data, [(k, _sliced(c, rows)) for k, c in cols], len(rows), rows)
    if classed(data, "grouped_df"):
        from .groups import regroup_like
        out = regroup_like(data, out)
    return out


ENTRIES = {"tibble": tibble_, "as_tibble": as_tibble_, "%>%": pipe, "drop_na": drop_na_}
