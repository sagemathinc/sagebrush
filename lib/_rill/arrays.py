"""Arrays of one dimension or of three and more (rill-tests/arr/): array(), `dim<-`, is.array() and how print()
shows them, as R 4.5.3 gives them.  A matrix is the two-dimensional case (mat.py).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- array(data = NA, dim = length(data), dimnames = NULL): data's values (as.vector: its names and other attributes
  dropped), recycled or cut to prod(dim); no values at all is NAs.  dim is as.integer(dim): a fraction truncates
  (array(1:3, 2.7) has 2 values), TRUE is 1, none is "'dims' cannot be of length 0", and an NA or a negative
  extent "negative length vectors are not allowed".  dimnames is NULL or a list (else "'dimnames' must be a
  list"), one entry per extent at most, a shorter list taken as NULL for the rest; each entry is NULL or as many
  names as its extent ("length of 'dimnames' [k] not equal to array extent"), numbers taken as their strings.
- `dim<-`(x, value): NULL drops the dim and dimnames; otherwise value as integers, "length-0 dimension vector is
  invalid" for none, "the dims contain missing values" for an NA (a string that isn't a number is NA, with its
  coercion warning), "the dims contain negative values", "dims [product p] do not match the length of object
  [n]"; x's names and dimnames are dropped.
- print(): one extent prints as the vector it is, under its dimnames' names; three or more print slice by slice,
  each ", , k" (the later extents' names, or their indices, the first fastest) and a blank line, then the slice as
  a matrix, then a blank line.
- Built-in functions that haven't been checked on such an array refuse it (base.ARRAY_BUILTINS, eval._apply),
  never a result that drops what R keeps.

Refused: a list or factor data, named dimnames (their headers), an extent of 0 past the second (R prints a summary
line), and printing past the second dimension of more than 100000 values.
"""

import itertools

from . import mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector

MAX_PRINT = 100000


def _extents(sess, call, v, what):
    """value's extents as as.integer() makes them, or None for an NA among them; a string that isn't a number is NA
    with R's coercion warning."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "character") or v.attrs and \
            "class" in v.attrs:
        raise NotSupported("%s of this kind of value" % what)
    out = []
    for e in v.data:
        if e is None:
            out.append(None)
            continue
        if v.type == "character":
            try:
                e = float(e.strip())
            except ValueError:
                sess.warn("NAs introduced by coercion", call)
                out.append(None)
                continue
        if e != e:
            out.append(None)
            continue
        if not abs(e) < 2147483648:
            raise NotSupported("%s of an extent past the integer range" % what)
        out.append(int(e))
    return out


def _atomic_data(v, what):
    if v is NULL:
        return "logical", []
    if not isinstance(v, RVector) or (v.attrs and "class" in v.attrs):
        raise NotSupported("%s of this kind of value" % what)
    return v.type, v.data


def _dimnames(dn, dims, call):
    if dn is NULL or dn is None:
        return None
    if not isinstance(dn, RList):
        raise RError("'dimnames' must be a list", call)
    if dn.attrs and "names" in dn.attrs:
        raise NotSupported("array(dimnames =) with names")
    if len(dn.data) > len(dims):
        raise NotSupported("array(dimnames =) longer than dim")
    entries = []
    for k, d in enumerate(list(dn.data) + [NULL] * (len(dims) - len(dn.data))):
        if d is NULL:
            entries.append(NULL)
            continue
        if not isinstance(d, RVector) or d.attrs or d.type not in ("character", "integer", "double", "logical"):
            raise NotSupported("array(dimnames =) of this kind of value")
        if len(d.data) != dims[k]:
            raise RError("length of 'dimnames' [%d] not equal to array extent" % (k + 1), call)
        if d.type == "character":
            entries.append(d)
        else:
            from .base import coerce
            entries.append(RVector("character", coerce(d, "character")))
    if all(e is NULL for e in entries):
        return None
    return RList(entries)


def array(sess, call, args):
    """array(data = NA, dim = length(data), dimnames = NULL)."""
    a = dict(args)
    t, data = _atomic_data(a.get("data", RVector("logical", [None])), "array()")
    if "dim" in a:
        dims = _extents(sess, call, a["dim"], "array(dim =)")
        if not dims:
            raise RError("'dims' cannot be of length 0", call)
        if any(d is None or d < 0 for d in dims):
            raise RError("negative length vectors are not allowed", call)
    else:
        dims = [len(data)]
    n = 1
    for d in dims:
        n *= d
    with mem.reserve(n, t):
        if not data:
            vals = [None] * n
        else:
            vals = list(itertools.islice(itertools.cycle(data), n))
        attrs = {"dim": RVector("integer", dims)}
        dn = _dimnames(a.get("dimnames"), dims, call)
        if dn is not None:
            attrs["dimnames"] = dn
        return RVector(t, vals, attrs)


def dim_assign(sess, call, args):
    """`dim<-`(x, value)."""
    x, value = args[0][1], args[1][1]
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) - {"names", "dim", "dimnames"}):
        raise NotSupported("dim<- of this kind of value")
    if value is NULL:
        attrs = {k: v for k, v in (x.attrs or {}).items() if k not in ("dim", "dimnames")}
        return RVector(x.type, x.data, attrs or None)
    dims = _extents(sess, call, value, "dim<-")
    if not dims:
        raise RError("length-0 dimension vector is invalid", call)
    if any(d is None for d in dims):
        raise RError("the dims contain missing values", call)
    if any(d < 0 for d in dims):
        raise RError("the dims contain negative values", call)
    p = 1
    for d in dims:
        p *= d
    if p != len(x.data):
        raise RError("dims [product %d] do not match the length of object [%d]" % (p, len(x.data)), call)
    with mem.reserve(len(dims), "integer"):
        return RVector(x.type, x.data, {"dim": RVector("integer", dims)})


def is_array(sess, call, args):
    x = args[0][1]
    return RVector("logical", [isinstance(x, RVector) and bool(x.attrs) and "dim" in x.attrs])


def print_array(v, write, opts, quote=True):
    """print() of an array of one extent or of three and more; None for what isn't printed yet."""
    from . import fmt
    from .mat import print_matrix
    dims = v.attrs["dim"].data
    dn = v.attrs.get("dimnames")
    if dn is not None and dn.attrs and "names" in dn.attrs:
        return None
    if len(dims) == 1:
        attrs = None
        if dn is not None and dn.data[0] is not NULL:
            attrs = {"names": dn.data[0]}
        return fmt.print_value(RVector(v.type, v.data, attrs), write, opts, quote)
    if any(d == 0 for d in dims[2:]) or len(v.data) > MAX_PRINT:
        return None
    nr, nc = dims[0], dims[1]
    size = nr * nc
    later = dims[2:]
    labels = []
    for k, d in enumerate(later):
        names = dn.data[k + 2] if dn is not None else NULL
        labels.append([names.data[i] if names is not NULL else str(i + 1) for i in range(d)])
    rows_cols = None
    if dn is not None and (dn.data[0] is not NULL or dn.data[1] is not NULL):
        rows_cols = RList([dn.data[0], dn.data[1]])
    index = [0] * len(later)
    for s in range(len(v.data) // size if size else _count(later)):
        lab = ", ".join("<NA>" if labels[k][index[k]] is None else labels[k][index[k]] for k in range(len(later)))
        write(", , " + lab + "\n\n")
        attrs = {"dim": RVector("integer", [nr, nc])}
        if rows_cols is not None:
            attrs["dimnames"] = rows_cols
        # (each slice is a copy of its values, held while it prints)
        with mem.reserve(size, v.type):
            print_matrix(RVector(v.type, v.data[s * size:(s + 1) * size], attrs), write, opts, quote)
        write("\n")
        for k in range(len(later)):
            index[k] += 1
            if index[k] < later[k]:
                break
            index[k] = 0
    return True


def _count(later):
    p = 1
    for d in later:
        p *= d
    return p


ENTRIES = {"array": array, "dim<-": dim_assign, "is.array": is_array}
