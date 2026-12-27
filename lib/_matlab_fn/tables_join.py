"""innerjoin, outerjoin and combinations (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The work is in _table_join.py, loaded by the first call: it needs the table's file, which registers functions of its own."""

from _matlab_fn import bi, bs


@bi("innerjoin")
def innerjoin_(nargout, a, b, *args):
    """[T, ileft, iright] = innerjoin(Tleft, Tright, Name=Value): the rows of two tables whose keys match, side by side"""
    from _matlab_fn._table_join import joined
    return joined("innerjoin", nargout, a, b, args, ())


@bi("outerjoin")
def outerjoin_(nargout, a, b, *args):
    """[T, ileft, iright] = outerjoin(Tleft, Tright, Name=Value): as innerjoin, and the rows without a match too"""
    from _matlab_fn._table_join import joined
    return joined("outerjoin", nargout, a, b, args, ("MergeKeys", "Type"))


@bs("combinations", sparse=True)
def combinations_(a, *more):
    """combinations(A1, ..., An): a table with a row for each choice of one element of each array, the last changing fastest"""
    from _matlab_fn._table_join import combinations
    return combinations((a,) + more)
