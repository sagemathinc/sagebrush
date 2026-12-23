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
  each ", , k" (the later extents' names, or their indices, the first fastest; "name = k" where the dimnames have
  names) and a blank line, then the slice as a matrix, then a blank line.
- Built-in functions that haven't been checked on such an array refuse it (base.ARRAY_BUILTINS, check_builtin),
  never a result that drops what R keeps.

Refused: a list or factor data, an extent of 0 past the second (R prints a summary
line), and printing past the second dimension of more than 100000 values.

array()'s length is the product of its extents as a double, an NA counting as -2^31 (_length_of); its dim strings
are read as as.integer reads them (access._parse_number: hex too).
"""

import itertools

from . import mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, Sym

MAX_PRINT = 100000


def check_builtin(sess, f, e, v, args):
    """An array of one dimension or of three and more reaches only the builtins whose results on one have been
    checked against R 4.5.3's (base.ARRAY_BUILTINS); any other is refused, never a result that drops its dim.
    True for one dimension with dimnames, which group.one_extent_call() decides, and for three and more, which
    tablefns.call_of() does."""
    from .base import ARRAY_BUILTINS
    name = e.fn.name if isinstance(e.fn, Sym) else None
    if f is sess.builtins.get("[") and len(v.attrs["dim"].data) == 1 and "dimnames" in v.attrs:
        # (tapply()'s value or an index that is one: group.index_one_extent keeps its dimension)
        return True
    if f is sess.builtins.get("[") and len(v.attrs["dim"].data) > 2:
        return True
    # (by the function itself: a replacement such as dim(x) <- NULL calls `dim<-` under the call `<-`)
    if not any(sess.builtins.get(allowed) is f for allowed in ARRAY_BUILTINS):
        n = len(v.attrs["dim"].data)
        if n > 2 or n == 1 and "dimnames" in v.attrs and not (name == "which" and len(e.args) > 1):
            # (one dimension: as a named vector; which(x, arr.ind = TRUE) gives a matrix, R 4.5.3)
            return True
        if n == 1 and args[0][1] is not v and any(sess.builtins[g] is f for g in ("[", "[[", "[<-", "[[<-")):
            # (as a subscript: its elements)
            return True
        raise NotSupported("%s of an array" % ("%s()" % name if name else "this call"))
    return False


def _extent_values(v, what):
    """value's extents as as.integer() makes them, one at a time (None for an NA), and whether a string had to be
    read as NA (R's coercion warning, given once)."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "character") or v.attrs and \
            "class" in v.attrs:
        raise NotSupported("%s of this kind of value" % what)
    for e in v.data:
        if e is None:
            yield None, False
            continue
        if v.type == "character":
            # (as as.integer reads a string: decimal or hex, "0x2" is 2; "1_0" isn't a number, NA with R's warning)
            from .access import _parse_number
            e = _parse_number(e)
            if e is None or e is False:
                yield None, e is False
                continue
        if e != e:
            yield None, False
            continue
        if not abs(e) < 2147483648:
            raise NotSupported("%s of an extent past the integer range" % what)
        yield int(e), False


def _extents(sess, call, v, what):
    """value's extents as a list, built under the caller's reservation; R's one coercion warning."""
    out, coerced = [], False
    for d, c in _extent_values(v, what):
        out.append(d)
        coerced = coerced or c
    if coerced:
        sess.warn("NAs introduced by coercion", call)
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
    titles = dn.attrs.get("names") if dn.attrs else None
    if titles is not None and None in titles.data:
        raise NotSupported("array(dimnames =) with an NA name")
    if len(dn.data) > len(dims):
        raise NotSupported("array(dimnames =) longer than dim")
    entries = []
    for k, d in enumerate(list(dn.data) + [NULL] * (len(dims) - len(dn.data))):
        if d is NULL or isinstance(d, (RVector, RList)) and not d.data:
            # (an empty entry is NULL: array(1:4, c(2, 2), dimnames = list(character(0), NULL)), list() too)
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
    # (a list of NULL or empty parts is kept, R 4.5.3: array(1:4, c(2, 2), dimnames = list(NULL)) has dimnames
    # list(NULL, NULL); only an empty list() gives none)
    if not entries or not dn.data:
        return None
    return RList(entries, None if titles is None else
                 {"names": RVector("character", list(titles.data) + [""] * (len(dims) - len(dn.data)))})


# (the most elements a vector can have, ?LongVectors: 2^52)
_MOST = 2 ** 52
# (as far as rill-tests/arr/test_4.R has R 4.5.3's error for more, "vector is too large"; refused past it)
_KNOWN_TO = 2 ** 62


def _length_of(sess, call, v):
    """array()'s length from its extents: their product, a whole number.  Its errors are R 4.5.3's (rill-tests/arr/
    test_4.R): "negative length vectors are not allowed" for a negative product or one NA beside positive extents, "vector
    is too large" for a product above 2^52, "the dims contain negative values" for the others with a negative extent.
    An NA beside another, a 0 or a negative extent and a product past 2^62 are refused: R's error depends on them."""
    count, coerced, missing, negative, zero, p = 0, False, 0, False, False, 1
    for d, c in _extent_values(v, "array(dim =)"):
        count += 1
        coerced = coerced or c
        if d is None:
            missing += 1
        elif d == 0:
            zero = True
        elif abs(p) <= _KNOWN_TO:
            p *= int(d)
        negative = negative or d is not None and d < 0
    if coerced:
        sess.warn("NAs introduced by coercion", call)
    if not count:
        raise RError("'dims' cannot be of length 0", call)
    if missing > 1 or missing and (zero or negative):
        raise NotSupported("array() with these extents and NA")
    if abs(p) > _KNOWN_TO:
        raise NotSupported("array() with extents whose product is this large")
    n = 0 if zero else p
    if missing or n < 0:
        raise RError("negative length vectors are not allowed", call)
    if n > _MOST:
        raise RError("vector is too large", call)
    if negative:
        raise RError("the dims contain negative values", call)
    return count, n


def array(sess, call, args):
    """array(data = NA, dim = length(data), dimnames = NULL); an empty argument is its default."""
    from .values import MISSING
    a = {k: v for k, v in args if v is not MISSING}
    if a.get("data") is NULL:
        raise RError("'data' must be of a vector type, was 'NULL'", call)
    t, data = _atomic_data(a.get("data", RVector("logical", [None])), "array()")
    if "dim" in a:
        count, n = _length_of(sess, call, a["dim"])
    else:
        count, n = 1, len(data)
    dn_arg = a.get("dimnames")
    # (the whole peak reserved first: the extents, the values, and the dimnames' strings made from numbers)
    made = sum(len(d.data) for d in (dn_arg.data if isinstance(dn_arg, RList) else ())
               if isinstance(d, RVector) and d.type != "character")
    # (an extent costs an integer and its conversion from the value read: a double's, held while it is read)
    with mem.reserve(count, "integer", (count, "double"), (n, t), (made, "character")):
        dims = [d for d, _ in _extent_values(a["dim"], "array(dim =)")] if "dim" in a else [n]
        vals = [None] * n if not data else list(itertools.islice(itertools.cycle(data), n))
        attrs = {"dim": RVector("integer", dims)}
        dn = _dimnames(dn_arg, dims, call)
        if dn is not None:
            attrs["dimnames"] = dn
        return RVector(t, vals, attrs)


def dim_assign(sess, call, args):
    """`dim<-`(x, value)."""
    if len(args) != 2:
        raise RError("%d argument%s passed to 'dim<-' which requires 2" % (len(args), "" if len(args) == 1 else "s"),
                     call)
    x, value = args[0][1], args[1][1]
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) - {"names", "dim", "dimnames"}):
        raise NotSupported("dim<- of this kind of value")
    if value is NULL:
        # (R 4.5.3 drops names too: x <- c(a = 1, b = 2); dim(x) <- NULL; x["a"] is NA)
        attrs = {k: v for k, v in (x.attrs or {}).items() if k not in ("dim", "dimnames", "names")}
        return RVector(x.type, x.data, attrs or None)
    if not isinstance(value, RVector):
        raise NotSupported("dim<- of this kind of value")
    with mem.reserve(len(value.data), "integer", (len(value.data), "double")):
        return _dim_assign(sess, call, x, value)


def _dim_assign(sess, call, x, value):
    dims = _extents(sess, call, value, "dim<-")
    if not dims:
        raise RError("length-0 dimension vector is invalid", call)
    for d in dims:
        # (the first bad extent, in order: dim(x) <- c(-2, NA) is "negative values", c(NA, -2) "missing values")
        if d is None:
            raise RError("the dims contain missing values", call)
        if d < 0:
            raise RError("the dims contain negative values", call)
    p = 1
    for d in dims:
        p *= d
    if p != len(x.data):
        raise RError("dims [product %d] do not match the length of object [%d]" % (p, len(x.data)), call)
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
    titles = dn.attrs.get("names") if dn is not None and dn.attrs else None
    if titles is not None:
        from .mat import has_control
        if any(s is None or has_control(s) for s in titles.data) or len(dims) != 1 and any(d == 0 for d in dims):
            # (R writes a title's line breaks and tabs as they are)
            return None
        if len(dims) > 2 and dn.data[0] is NULL and dn.data[1] is NULL:
            return None
    if len(dims) == 1:
        if titles is not None and v.data and dn.data[0] is not NULL:
            # (one extent's dimnames' own name, on a line above: tapply(x, list(k = g), sum), R 4.5.3)
            write(titles.data[0] + "\n")
        attrs = None
        if dn is not None and dn.data[0] is not NULL:
            attrs = {"names": dn.data[0]}
        return fmt.print_value(RVector(v.type, v.data, attrs), write, opts, quote)
    if any(d == 0 for d in dims[2:]):
        return _print_no_slices(v, write, opts)
    if len(v.data) > MAX_PRINT:
        return None
    nr, nc = dims[0], dims[1]
    size = nr * nc
    later = dims[2:]
    slice_names = [dn.data[k + 2] if dn is not None else NULL for k in range(len(later))]

    def label(k, i):
        # (each heading's parts made as its slice prints: nothing proportional to the slices is built first)
        if slice_names[k] is NULL:
            s = str(i + 1)
        else:
            e = slice_names[k].data[i]
            s = "NA" if e is None else e
        return s if titles is None or slice_names[k] is NULL else titles.data[k + 2] + " = " + s
    rows_cols = None
    if dn is not None and (dn.data[0] is not NULL or dn.data[1] is not NULL):
        rows_cols = RList([dn.data[0], dn.data[1]],
                          None if titles is None else {"names": RVector("character", titles.data[:2])})
    index = [0] * len(later)
    for s in range(len(v.data) // size if size else _count(later)):
        lab = ", ".join(label(k, index[k]) for k in range(len(later)))
        write(", , " + lab + "\n\n")
        attrs = {"dim": RVector("integer", [nr, nc])}
        if rows_cols is not None:
            attrs["dimnames"] = rows_cols
        # (each slice is a copy of its values, held while it prints)
        if nr == 0 and nc == 0 and rows_cols is None:
            # (a 0 x 0 slice is a line of four spaces, not "<0 x 0 matrix>": R 4.5.3, array(integer(), c(0, 0, 2)))
            write("    \n")
        else:
            with mem.reserve(size, v.type):
                print_matrix(RVector(v.type, v.data[s * size:(s + 1) * size], attrs), write, opts, quote)
        write("\n")
        for k in range(len(later)):
            index[k] += 1
            if index[k] < later[k]:
                break
            index[k] = 0
    return True


def _print_no_slices(v, write, opts):
    """print() of an array with a zero extent past its second.  R prints no slice: the heading
    <2 x 2 x 0 array of integer>, then the headings and row labels of its first two extents' matrix, which has
    no values (row labels [i,] as wide as [nr + 1,], its row names unused when it has no rows), and a blank line.
    Its peak is reserved here, where the width is known (print_need counts only the heading)."""
    from . import fmt
    dims = v.attrs["dim"].data
    dn = v.attrs.get("dimnames")
    nr, nc = dims[0], dims[1]
    rn = dn.data[0] if dn is not None and dn.data[0] is not NULL and nr else None
    cn = dn.data[1] if dn is not None and dn.data[1] is not NULL else None
    with mem.reserve(0, "character", (nr + nc, "character"), extra_bytes=_no_slices_need(nr, nc, rn, cn, opts.width)):
        # (labels escaped as print_matrix's: R 4.5.3, dimnames list(c("a\n", "b"), ...) prints a\n)
        heads = [("<NA>" if s is None else fmt.escape_string(s, "")) for s in cn.data] if cn is not None else \
            ["[,%d]" % (j + 1) for j in range(nc)]
        if rn is not None:
            rlab = ["<NA>" if s is None else fmt.escape_string(s, "") for s in rn.data]
            rw = max([fmt.width(s) for s in rlab] + [0])
            rlab = [fmt._pad(s, rw, True) for s in rlab]
        else:
            # (R 4.5.3: 9 rows label [1,] to [9,] at width 5, 99 rows at width 6)
            rw = len("[%d,]" % (nr + 1))
            rlab = [("[%d,]" % (i + 1)).rjust(rw) for i in range(nr)]
        write("<%s array of %s>\n" % (" x ".join(str(d) for d in dims), v.type))
        # (the headings wrap as a matrix of no rows does, a line of exactly width not fitting: R 4.5.3,
        # print(array(integer(), c(2, 30, 0))) at width 79 puts [,14] on a second line); each row line is its label
        j0 = 0
        while True:
            j1, w = j0, rw
            while j1 < nc and (j1 == j0 or w + fmt.width(heads[j1]) + 1 <= opts.width - 1):
                w += fmt.width(heads[j1]) + 1
                j1 += 1
            write(" " * rw + "".join(" " + heads[j] for j in range(j0, j1)) + "\n")
            for i in range(nr):
                write(rlab[i] + "\n")
            j0 = j1
            if j0 >= nc:
                break
        write("\n")
    return True


def _no_slices_need(nr, nc, rn, cn, width):
    """_print_no_slices's bytes beyond its nr + nc label strings, as running scalars (nothing proportional to
    the extents is built before the reservation is admitted): the labels, each up to ESCAPE_BOUND times its
    length, and the lines, held twice, the row labels repeated in each block of headings.  Two consecutive
    blocks' headings are together wider than the room beside the row labels, so there are at most
    1 + 2 * heads // room blocks (and at most one per column)."""
    from .base import ESCAPE_BOUND
    if rn is not None:
        rw = labels = 0
        for s in rn.data:
            b = 4 if s is None else ESCAPE_BOUND * len(s)
            rw = max(rw, b)
            labels += b
    else:
        rw = len("[%d,]" % (nr + 1))
        labels = nr * rw
    if cn is not None:
        heads = 0
        for s in cn.data:
            heads += (4 if s is None else ESCAPE_BOUND * len(s)) + 1
    else:
        # (" [,j]" for j = 1..nc: 4 characters and j's digits each)
        heads, p = 4 * nc, 1
        while p <= nc:
            heads += nc - p + 1
            p *= 10
    room = width - 1 - rw
    blocks = max(1, nc if room <= 0 else min(nc, 1 + 2 * heads // room))
    lines = heads + blocks * (rw + 1) + blocks * nr * (rw + 1)
    return 2 * labels + heads + 2 * lines


class _Slice:
    """One slice of an array's values, read in place (nothing copied), for print_need."""
    __slots__ = ("data", "start", "size")

    def __init__(self, data, start, size):
        self.data, self.start, self.size = data, start, size

    def __len__(self):
        return self.size

    def __iter__(self):
        for i in range(self.start, self.start + self.size):
            yield self.data[i]


def print_need(v):
    """print_array's peak as (strings, bytes beyond them), base._print_reservation's rule: a one-dimensional
    array as its named vector; for three or more, every slice's matrix need (mat.print_need, the slices read in
    place) and heading, as the whole printout is held; each slice's copy is reserved as it prints."""
    from . import mat
    from .base import ESCAPE_BOUND, _print_need
    dims = v.attrs["dim"].data
    dn = v.attrs.get("dimnames")
    titles = dn.attrs.get("names") if dn is not None and dn.attrs else None
    if len(dims) == 1:
        names = dn.data[0] if dn is not None and dn.data[0] is not NULL else None
        return _print_need(RVector(v.type, v.data, {"names": names} if names is not None else None))
    nr, nc = dims[0], dims[1]
    size = nr * nc
    rows_cols = None
    if dn is not None and (dn.data[0] is not NULL or dn.data[1] is not NULL):
        rows_cols = RList([dn.data[0], dn.data[1]],
                          None if titles is None else {"names": RVector("character", titles.data[:2])})
    if any(d == 0 for d in dims[2:]):
        # (no slice: its heading; _print_no_slices reserves its labels and lines, with the width it wraps at)
        return 0, 2 * (len(dims) * 22 + 24)
    heading = 0
    for k, d in enumerate(dims[2:]):
        names = dn.data[k + 2] if dn is not None else NULL
        widest = len(str(d))
        if names is not NULL:
            widest = 0
            for e in names.data:
                b = 4 if e is None else ESCAPE_BOUND * len(e)
                if b > widest:
                    widest = b
        heading += 2 + widest + (3 + len(titles.data[k + 2] or "") if titles is not None else 0)
    # (the whole printout is held, every slice's lines and heading: the sum over the slices, read in place)
    strings = extra = 0
    for s in range(_count(dims[2:])):
        attrs = {"dim": RVector("integer", [nr, nc])}
        if rows_cols is not None:
            attrs["dimnames"] = rows_cols
        k, b = mat.print_need(RVector(v.type, _Slice(v.data, s * size, size), attrs))
        strings += k
        extra += b + 2 * (heading + 8)
    return strings, extra


def _count(later):
    p = 1
    for d in later:
        p *= d
    return p


ENTRIES = {"array": array, "dim<-": dim_assign, "is.array": is_array}
