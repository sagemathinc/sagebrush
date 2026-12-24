"""Building the data frames and tibbles the verbs return."""

from ..frames import _auto_rows, _is_auto_rows, _take, make_df, nrow_of
from ..factors import is_factor
from ..values import RList, RVector

TBL_CLASS = ["tbl_df", "tbl", "data.frame"]


def classed(v, name):
    """Whether v (a vector or a list: a data frame is one) has class `name`."""
    cls = (getattr(v, "attrs", None) or {}).get("class")
    return cls is not None and name in cls.data


def take(col, rows):
    """Column `col` at `rows` (0-based), keeping its class and other attributes, its elements with their names."""
    if is_factor(col):
        return _take(col, rows)
    attrs = {k: v for k, v in (col.attrs or {}).items() if k != "names"} or None
    if isinstance(col, RList):
        return RList([col.data[r] for r in rows], attrs)
    if col.attrs and "names" in col.attrs:
        names = col.attrs["names"].data
        attrs = {"names": RVector("character", [names[r] for r in rows]), **(attrs or {})}
    return RVector(col.type, [col.data[r] for r in rows], attrs)


def columns(df):
    return list(zip(df.attrs["names"].data, df.data))


def like(df, cols, n, rows=None, auto=False):
    """A data frame of `cols` ([(name, column)]) with n rows, of df's class.  Its row names: with the same rows
    (mutate, select: rows None), df's own, integer ones too (a frame reordered by indexing keeps 2, 1); with rows
    taken (filter, arrange), df's at `rows` when they are names (mtcars's), else automatic; always automatic when
    auto (summarise).  A tibble has none."""
    names = [k for k, _ in cols]
    rn = df.attrs["row.names"]
    if auto:
        row_names = _auto_rows(n)
    elif rows is not None and not _is_auto_rows(rn) and rn.type == "character":
        row_names = RVector("character", [rn.data[r] for r in rows])
    elif rows is None and len(rn.data) == n:
        # (shared, never copied, automatic ones too: no new buffer to reserve)
        row_names = rn
    else:
        row_names = _auto_rows(n)
    out = make_df([c for _, c in cols], names, row_names)
    # (in the order dplyr's verbs leave them, R 4.5.3 with dplyr 1.2.1)
    return RList(out.data, {"row.names": row_names, "names": out.attrs["names"],
                            "class": RVector("character", list(df.attrs["class"].data))})


def tibble_of(cols, n):
    out = make_df([c for _, c in cols], [k for k, _ in cols], _auto_rows(n))
    out.attrs["class"] = RVector("character", list(TBL_CLASS))
    return out
