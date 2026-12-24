"""A3's data frames (design/rill.md §4): data.frame, its printing, `$`, `[[`, `[`, head and tail, and nrow, ncol
and dim, which also read a matrix's or an array's "dim" attribute.  What each returns, prints and refuses is R
4.5.3's (rill-tests/df/); each result's whole peak is reserved before it is built (§8.5).

A data frame is a list of columns of one length, with attributes "names", "class" ("data.frame") and
"row.names" (integers 1..n until given, else strings).  A column is an atomic vector or a factor (with
names in a model frame).

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import bisect
import itertools
import math
import re

from . import fmt, mem
from .eval import PLAIN, NotSupported, RError, argument_expr, plain_error
from .values import MISSING, NULL, Lang, REnv, RList, RVector, Sym, has_class


def is_df(v):
    if not isinstance(v, RList) or not v.attrs:
        return False
    c = v.attrs.get("class")
    if c is None or "data.frame" not in c.data:
        return False
    if type(v) is not RList:
        # (framecol.py's ListFrame: its list columns aren't the vectors every reader of a data frame takes)
        raise NotSupported("a data frame with a list column here")
    return True


def nrow_of(df):
    return len(df.attrs["row.names"].data)


def make_df(cols, names, row_names):
    return RList(cols, {"names": RVector("character", names), "class": RVector("character", ["data.frame"]),
                        "row.names": row_names})


def class_last(df):
    """df with its class behind its other attributes, as subscripts, assignments, merge() and most of R's functions
    leave it (attributes(), R 4.5.3; data.frame() and cbind() set the row names last)."""
    df.attrs["class"] = df.attrs.pop("class")
    return df


# (marks the row names a data frame gets when none are given: R treats them apart from row names that happen to be
# 1..n, which a row subset, head() or tail() or row.names = 1:n gives, R 4.5.3)
AUTO_ROWS = "automatic"


def _auto_rows(n):
    return RVector("integer", list(range(1, n + 1)), {AUTO_ROWS: RVector("logical", [True])})


def _is_auto_rows(rn):
    """Whether these are the row names a data frame gets when none are given (not merely 1..n)."""
    return bool(rn.attrs) and AUTO_ROWS in rn.attrs


def _factors():
    from . import factors
    return factors


def _column_ok(v):
    """A value data.frame() takes as one column: an atomic vector (its names dropped) or a factor."""
    f = _factors()
    if f.is_factor(v):
        return True
    return isinstance(v, RVector) and v.type != "complex" and (not v.attrs or set(v.attrs) == {"names"})


# ---------------------------------------------------------------- names

_INVALID = re.compile(r"[^A-Za-z0-9._\x80-\U0010ffff]")
_RESERVED = {"if", "else", "repeat", "while", "function", "for", "next", "break", "TRUE", "FALSE", "NULL",
             "Inf", "NaN", "NA", "NA_integer_", "NA_real_", "NA_character_", "NA_complex_", "in"}


def _name_character(ch):
    """Whether ch, not ASCII, may stand in a name, first or later (R 4.5.3 in a UTF-8 locale, every code point compared
    by its Unicode category): letters and decimal digits may; signs, punctuation, spaces and other numbers may not."""
    if ch.isalpha() or ch.isdecimal():
        return True
    if "\u0300" <= ch <= "\u0344":
        return False
    import unicodedata
    c, o = unicodedata.category(ch), ord(ch)
    if c[0] in "PZ" or c in ("No", "Sm", "Sc", "Sk", "Cc", "Cf") or c == "So" and not (
            0x24B6 <= o <= 0x24E9 or 0x1F130 <= o <= 0x1F189):
        return False
    # (marks, letter numbers, circled letters: some may, some not)
    raise NotSupported("names with the character U+%04X" % o)


def make_name(s, allow=True):
    """make.names(s): each invalid character a ".", an "X" before a name that doesn't begin with a letter or a dot
    not followed by a digit, and a "." after a reserved word (?make.names); allow false: each "_" a "." too."""
    # (the X is judged on the name as given, before its characters are replaced: -a is X.a, not .a, R 4.5.3)
    t = s
    if not s.isascii():
        t = "".join(ch if ch.isascii() or _name_character(ch) else "." for ch in s)
        first = s[0].isalpha() if s[0].isascii() else t[0] == s[0]
    else:
        first = bool(t) and t[0].isalpha()
    if not first and not (t and t[0] == s[0] == "." and not (len(t) > 1 and "0" <= s[1] <= "9")):
        t = "X" + t
    t = _INVALID.sub(".", t)
    if not allow:
        t = t.replace("_", ".")
    if t in _RESERVED:
        t += "."
    return t


def _repair_names(names, allow=True, given=None):
    """make.names(names, unique = TRUE) as R 4.5.3 gives it: each made syntactic, then made unique with the names
    that were already syntactic first, so a repaired name gets the suffix and an existing valid name keeps its own
    (`a-b`, a.b gives a.b.1, a.b)."""
    made = [make_name(s, allow) for s in names]
    # (given: the names with None for an NA, written "NA." in names: those are served last, R 4.5.3)
    given = names if given is None else given
    order = sorted(range(len(names)), key=lambda k: 2 if given[k] is None else made[k] != given[k])
    unique = make_unique([made[k] for k in order])
    out = [None] * len(names)
    for k, u in zip(order, unique):
        out[k] = u
    return out


def unique_bytes(count, longest):
    """A bound on make_unique's bytes beyond its input for `count` names none longer than `longest`, counted before
    any is made: its tables of the names seen and taken and its result, an element each, and each name's new text
    if it is repeated (its characters, a dot and the most digits its suffix can have, 4 bytes a character)."""
    if count < 2:
        return 0
    return count * (3 * mem.ELEMENT_BYTES["character"] + 4 * (longest + 1 + len(str(count))))


def make_unique(names, sep="."):
    """make.unique: a repeated name gets .1, .2, ... in order (?make.unique; rbind()'s row names have no dot); None, an
    NA, is a name of its own that is written NA."""
    seen = {}
    taken = set(names)
    out = []
    for s in names:
        if s not in seen:
            seen[s] = 0
            out.append(s)
            continue
        k = seen[s]
        while True:
            k += 1
            cand = "%s%s%d" % ("NA" if s is None else s, sep, k)
            if cand not in taken:
                break
        seen[s] = k
        taken.add(cand)
        out.append(cand)
    return out


# ---------------------------------------------------------------- data.frame()

FORMALS = ("row.names", "check.rows", "check.names", "fix.empty.names", "stringsAsFactors")


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("%s other than TRUE or FALSE" % what)


def data_frame(sess, call, args, plain=False):
    """data.frame(..., row.names = NULL, check.names = TRUE, stringsAsFactors = FALSE).  plain: called by a function
    of R's own (cbind), whose error or warning is shown by its message alone."""
    f = _factors()
    check_names, as_factors, row_names = True, False, None
    items = []
    for k, (name, v) in enumerate(args):
        if name == "check.names":
            check_names = _flag(v, "data.frame(check.names =)")
        elif name == "stringsAsFactors":
            as_factors = _flag(v, "data.frame(stringsAsFactors =)")
        elif name == "row.names":
            row_names = v
        elif name in ("check.rows", "fix.empty.names"):
            raise NotSupported("data.frame(%s =)" % name)
        else:
            items.append((name, v, call.args[k][1]))
    cols, names, framed, lengths = [], [], [], []
    # (the first argument with row names of its own, all distinct: a named vector or factor, or a data frame whose
    # row names aren't 1..n; a vector whose names repeat is passed over, R 4.5.3)
    first_names = None
    for name, v, expr in items:
        if v is NULL:
            # (NULL is an argument of no rows: data.frame(NULL, a = 1:2) is R's "differing number of rows: 0, 2")
            lengths.append(0)
            continue
        if type(v) is RList and not (v.attrs and "class" in v.attrs) or isinstance(v, RVector) and v.attrs and \
                "dim" in v.attrs and "class" not in v.attrs:
            from .dfbind import as_frame
            v = as_frame(sess, v, name, expr, as_factors)
        if isinstance(v, RVector) and v.attrs and "class" in v.attrs and list(v.attrs["class"].data) == ["table"] and \
                "dim" in v.attrs:
            from .dfops import table_frame
            # (a table of strings, summary(d)'s, has its factors as strings, or factors under stringsAsFactors = TRUE;
            # one of counts always as factors; its cells stay as they are, R 4.5.3)
            v = table_frame(v, strings=as_factors if v.type == "character" else None)
        if is_df(v):
            # (a data frame's columns, under their own names, each after the argument's tag and a dot when it has
            # more than one column, R 4.5.3)
            sub = v.attrs["names"].data
            for c, nm in zip(v.data, sub):
                cols.append(c)
                framed.append(True)
                names.append("%s.%s" % (name, nm) if name and len(sub) > 1 else nm)
            # (its rows, with or without columns: a 2-row frame of no columns makes a 2-row frame)
            lengths.append(nrow_of(v))
            rn = v.attrs["row.names"]
            if first_names is None and not _is_auto_rows(rn):
                # (kept as they are, integer or character, and shared, R 4.5.3)
                first_names = rn
            continue
        if not _column_ok(v) and not _is_time_column(v):
            raise NotSupported("data.frame() of this kind of value")
        own = v.attrs.get("names") if v.attrs else None
        # (one element whose name is "" has no row name: unlist(list(1, a = 2)[1]), R 4.5.3)
        if first_names is None and own is not None and own.data != [""] and len(set(own.data)) == len(own.data):
            first_names = own
        cols.append(v)
        framed.append(False)
        lengths.append(len(v.data))
        if name is None:
            expr = argument_expr(expr)
            if not isinstance(expr, Sym):
                from .apply import written_name
            # (a name as it is, without the backticks a deparse has: `my var` is my.var, "my var" with check.names =
            # FALSE)
            name = expr.name if isinstance(expr, Sym) else written_name(expr)
        names.append(name)
    if check_names:
        names = _repair_names(names)
    # (with no arguments but row.names, the rows are the row names: data.frame(row.names = c("a", "b")) is a frame of
    # 2 rows and no columns, R 4.5.3)
    n = max(lengths) if lengths else len(row_names.data) if isinstance(row_names, RVector) else 0
    # (a time difference isn't recycled, R 4.5.3)
    if any(L != n and (L == 0 or n % L) for L in lengths) or any(has_class(c, "difftime") and len(c.data) != n
                                                                 for c in cols):
        seen = []
        for L in lengths:
            if L not in seen:
                seen.append(L)
        message = "arguments imply differing number of rows: %s" % ", ".join(str(L) for L in seen)
        if plain:
            from .dfbind import error
            raise error(message)
        raise RError(message, call)
    if row_names is None and first_names is not None and len(first_names.data) < n:
        sess.warn("row names were found from a short variable and have been discarded", None if plain else call,
                  caller=False if plain else None)
    # (every column at n elements, a copy of each factor's levels, and the factors made from strings: the whole
    # peak, first)
    levels = sum(len(f.levels_of(c)) for c in cols if f.is_factor(c))
    # (and the result's column list and names, whatever its rows: 128 columns of no rows are 128 columns)
    with mem.reserve(n * len(cols), "character", (n, "integer"), (levels, "list"),
                     (len(cols), "list"), (len(cols), "character")):
        out = []
        for c, from_frame in zip(cols, framed):
            if f.is_factor(c):
                reps = c.data if len(c.data) == n else [c.data[i % len(c.data)] for i in range(n)]
                out.append(f.make(reps, list(f.levels_of(c)), "ordered" in c.attrs["class"].data))
                continue
            data = c.data if len(c.data) == n else [c.data[i % len(c.data)] for i in range(n)]
            # (a frame's Date column stays Dates, with its names, R 4.5.3)
            v = RVector(c.type, list(data), _date_attrs(c, n, from_frame) if _is_time_column(c) else None)
            # (stringsAsFactors makes factors of the character vectors given here, not of a frame's columns)
            if as_factors and c.type == "character" and not from_frame:
                from .mkfactor import factor
                v = factor(sess, call, [("x", v)])
            out.append(v)
        if row_names is NULL:
            rn = _auto_rows(n)
        elif row_names is not None:
            rn = _row_names_arg(row_names, n, bool(lengths), call)
        elif first_names is not None and len(first_names.data) == n and (n or not any(framed)):
            if None in first_names.data:
                message = "row names contain missing values"
                if plain:
                    from .dfbind import error
                    raise error(message)
                raise RError(message, call)
            # (shared, and of their own type: a frame's integer row names stay integer, so a later filter() renumbers
            # them, #14728; a vector's names are strings, R 4.5.3)
            rn = first_names
        else:
            rn = _auto_rows(n)
        df = make_df(out, names, rn)
        # (data.frame() without arguments has its class last, R 4.5.3)
        return df if out or items else class_last(df)


def _row_names_arg(v, n, has_args, call):
    if isinstance(v, RVector) and v.type in ("character", "integer") and len(v.data) == n and not v.attrs \
            and None not in v.data and len(set(v.data)) == n:
        return RVector(v.type, list(v.data))
    # (names of the wrong length are R's error, checked before their duplicates or NAs; a single string or number
    # beside arguments picks a column, not done here, R 4.5.3)
    if isinstance(v, RVector) and v.type in ("character", "integer") and len(v.data) != n \
            and not (has_args and len(v.data) == 1):
        raise RError("row names supplied are of the wrong length", call)
    raise NotSupported("data.frame(row.names =) other than n distinct names")


# ---------------------------------------------------------------- printing

def _is_date_column(col):
    """A Date column (model.frame() makes one), classed "Date" and nothing else."""
    return bool(col.attrs) and "class" in col.attrs and list(col.attrs["class"].data) == ["Date"]


def _is_time_column(col):
    """A Date or a time difference (dates.is_time_column)."""
    if not (isinstance(col, RVector) and col.attrs and "class" in col.attrs):
        return False
    from .dates import is_time_column
    return is_time_column(col)


def _date_attrs(col, n, named=True):
    """A Date's or time difference's class, unit and names (recycled to n rows) for its copy."""
    attrs = {k: a for k, a in col.attrs.items() if k in ("class", "units")}
    nm = col.attrs.get("names") if named else None
    if nm is not None:
        attrs["names"] = RVector("character", [nm.data[i % len(nm.data)] for i in range(n)])
    return attrs


def _cells(col, opts, quote=False, right=True):
    """A column's cells as print.data.frame shows them: numbers in their common layout, strings unquoted and a
    factor's labels, each escaped as print() escapes a string (a newline is \\n), with <NA> for a missing string
    or level.  With quote each is in quotes, a missing string, level or date a bare NA; a number keeps its column's
    layout inside them, a missing one too: c(1.5, 22, NA) is " 1.5" "22.0" "  NA".  Without right a number keeps
    that layout as well, left-justified as one string (R 4.5.3)."""
    f = _factors()
    if f.is_factor(col):
        strs = f.labels_of(col)
    elif col.type == "character":
        strs = col.data
    elif _is_date_column(col):
        # (a Date column, from model.frame(), as its dates, <NA> where missing, R 4.5.3)
        from . import dates
        strs = dates.as_character(col).data
    else:
        if _is_time_column(col):
            from . import dates
            cells = dates.cells(col, opts)
        else:
            cells = fmt.format_elements(col, False, opts)
        if quote or not right:
            w = max(map(len, cells), default=0)
            cells = [s.rjust(w) for s in cells]
        return ['"%s"' % s for s in cells] if quote else cells
    if quote:
        return ["NA" if s is None else '"' + fmt.escape_string(s) + '"' for s in strs]
    return ["<NA>" if s is None else fmt.escape_string(s, "") for s in strs]


def print_head(df, limit):
    """(df's first limit %/% ncol rows, the rows left out) when it has more than limit cells, else (df, 0): print()
    shows those rows, formatted on their own, then R's line counting the rest (R 4.5.3, #3107).  The rows are
    slices sharing each column's attributes (a factor's levels aren't copied), reserved before they are taken."""
    k = len(df.data)
    n = nrow_of(df)
    if limit is None or not k or n * k <= limit:
        return df, 0
    shown = limit // k
    if shown == 0:
        raise NotSupported("printing a data frame with more columns than max.print")
    with mem.reserve(shown * k, "list", (shown, "character")):
        cols = [RList(c.data[:shown], c.attrs) if isinstance(c, RList) else RVector(c.type, c.data[:shown], c.attrs)
                for c in df.data]
        rn = RVector("character", [str(r) for r in df.attrs["row.names"].data[:shown]])
        return make_df(cols, list(df.attrs["names"].data), rn), n - shown


def print_df(df, write, opts, omitted=0, quote=False, right=True):
    """print() of a data frame (print_head's rows, with omitted the rows it left out), its cells in quotes with quote
    and right-justified under their names, or left-justified without right (_cells)."""
    k = len(df.data)
    n = nrow_of(df)
    # (column and row names escaped too, unquoted, R 4.5.3)
    names = [fmt.escape_string(s, "") for s in df.attrs["names"].data]
    if k == 0:
        write("data frame with 0 columns and %d row%s\n" % (n, "" if n == 1 else "s"))
        return
    if n == 0:
        fmt.print_value(RVector("character", list(names)), write, opts, quote=False)  # (the names, unquoted)
        write("<0 rows> (or 0-length row.names)\n")
        return
    rn = [fmt.escape_string(str(s), "") for s in df.attrs["row.names"].data]
    rw = max(fmt.width(s) for s in rn)
    cols = []
    for nm, col in zip(names, df.data):
        cells = _cells(col, opts, quote, right)
        w = max([fmt.width(nm)] + [fmt.width(s) for s in cells])
        cols.append((nm, cells, w))
    # (columns in blocks narrower than the line, each block under the row names, as R wraps a wide frame: a block
    # of exactly `width` columns wraps, R 4.5.3)
    i = 0
    while i < k:
        j, used = i, rw
        while j < k and (j == i or used + 1 + cols[j][2] < opts.width):
            used += 1 + cols[j][2]
            j += 1
        block = cols[i:j]
        write(" " * rw + "".join(" " + fmt._pad(nm, w, not right) for nm, _, w in block) + "\n")
        for r in range(n):
            write(fmt._pad(rn[r], rw, True) + "".join(" " + fmt._pad(cells[r], w, not right) for _, cells, w in block) + "\n")
        i = j
    if omitted:
        write(" [ reached 'max' / getOption(\"max.print\") -- omitted %d rows ]\n" % omitted)


def print_need(df, quote=False):
    """print_df's peak as (strings, bytes beyond them), computed in running scalars before anything is built: a
    string per cell, row name and column name, each at most its escaped bound (a string ten times its length, a
    number 24 characters, as print() of a vector, base._print_need), and the laid-out lines, every column at its
    widest bound and the row names repeated in each block (at most one block per column), held twice (the lines
    and their join).  quote adds two characters a cell."""
    from .base import ESCAPE_BOUND
    f = _factors()
    n, k = nrow_of(df), len(df.data)
    chars = 0
    rw = 0
    for s in df.attrs["row.names"].data:
        x = ESCAPE_BOUND * len(str(s))
        chars += x
        rw = max(rw, x)
    line = 0
    for nm, col in zip(df.attrs["names"].data, df.data):
        w = ESCAPE_BOUND * len(nm)
        chars += w
        if f.is_factor(col):
            # (each cell one of the levels, or <NA>)
            cw = 4
            for l in f.levels_of(col):
                cw = max(cw, ESCAPE_BOUND * len(l or ""))
            chars += cw * n
        elif col.type == "character":
            cw = 0
            for e in col.data:
                x = 4 if e is None else ESCAPE_BOUND * len(e)
                chars += x
                cw = max(cw, x)
        else:
            cw = {"logical": 5, "complex": 50}.get(col.type, 30 if col.attrs else 24)
            chars += cw * n
        if quote:
            chars += 2 * n
            cw += 2
        line += 1 + max(w, cw)
    laid_out = (n + 1) * (k * rw + line)
    return n * k + n + k, chars + 2 * laid_out


# ---------------------------------------------------------------- $ and [[

def dollar_df(df, name):
    """df$name: the column of that name, else the one name it begins, else NULL; an empty name matches nothing
    (R 4.5.3: data.frame(a = 1)$"" is NULL)."""
    if name == "":
        return NULL
    names = df.attrs["names"].data
    for k, nm in enumerate(names):
        if nm == name:
            return df.data[k]
    hits = [k for k, nm in enumerate(names) if nm.startswith(name)]
    return df.data[hits[0]] if len(hits) == 1 else NULL


def dollar_assign(sess, call, args):
    """`$<-`(x, name, value): a data frame's column (framecol.py), an environment's binding, a list's element."""
    if len(args) != 3:
        from .language import count_error
        raise count_error("$<-", len(args), call)
    if not (isinstance(args[1][1], RVector) and args[1][1].type == "character" and
            len(args[1][1].data) == 1 and args[1][1].data[0] is not None):
        raise NotSupported("$<- with this name")
    if not (isinstance(call.fn, Sym) and call.fn.name in ("<-", "<<-", "=")) and \
            (len(call.args) != 3 or not isinstance(call.args[1][1], RVector)):
        # (called by its name, R takes the argument as written, never its value: `$<-`(x, v, 5) sets the element v)
        raise NotSupported("$<- called by its name with a name that isn't a string")
    x, name, value = args[0][1], args[1][1].data[0], args[2][1]
    if name == "" and not is_df(x):
        raise RError("attempt to use zero-length variable name", call)
    if isinstance(x, REnv):
        from .envs import env_dollar_assign
        return env_dollar_assign(sess, x, name, value, call)
    if x is NULL or (isinstance(x, RList) and not is_df(x)):
        from .listassign import _list_assign2
        return _list_assign2(sess, call, x, args[1][1], value, dollar=True)
    if not is_df(x):
        raise NotSupported("$<- on this kind of value")
    from .framecol import dollar_column
    if "tbl_df" not in x.attrs["class"].data:
        return dollar_column(x, name, value)
    if value is not NULL and not isinstance(value, (RVector, RList)):
        # (tibble's error for a function, a formula or an environment isn't Rill's yet)
        raise NotSupported("$<- on a tibble with a value that isn't a vector or a list")
    if value is not NULL and len(value.data) not in (1, nrow_of(x)):
        # (a tibble recycles one value only, and its error for another length isn't Rill's yet)
        raise NotSupported("$<- on a tibble with a value of another length than 1 or its rows")
    if isinstance(value, RVector) and len(value.data) == 1 and not nrow_of(x):
        # (one value for no rows is a column of none, tibble 3.3.1)
        value = RVector(value.type, [], {k: v for k, v in (value.attrs or {}).items() if k != "names"} or None)
    return _grouped_again(x, name, dollar_column(x, name, value))


def _grouped_again(x, name, out):
    """out, x with column `name` replaced or removed: a grouped tibble whose grouping variable it is grouped again by
    those still columns, as dplyr 1.2.1 does (its groups kept, summarise() would answer for the old values)."""
    if "groups" not in x.attrs:
        return out
    from .dplyr.groups import group_vars_of, regroup
    by = group_vars_of(x)
    return regroup(out, [g for g in by if g in out.attrs["names"].data]) if name in by else out


def _subset2_error(message):
    """An error of df[[i]]: R 4.5.3's message, without the call of its own code that it names."""
    err = RError(message, PLAIN)
    err.frames = ("[[", "[[.data.frame", "<Anonymous>")
    return err


def _cell(df, i, call):
    """df[[i]], i a matrix of one number: that cell of the frame as a matrix, counted down its columns (R 4.5.3:
    data.frame(a = 1:2, b = 3:4)[[matrix(3)]] is 3); a string picks nothing."""
    from .rare import element
    kinds = ("logical", "integer", "double", "character")
    cols = df.data
    if not cols or any(type(c) is not RVector or c.type not in kinds or c.attrs and set(c.attrs) != {"names"} for c in cols):
        raise NotSupported("[[ with a matrix subscript on a data frame with these columns")
    widest = max((c.type for c in cols), key=kinds.index)
    if widest == "character" and any(c.type != "character" for c in cols):
        # (the numbers are formatted by column first)
        raise NotSupported("[[ with a matrix subscript on a data frame of strings and numbers")
    convert = {"logical": bool, "integer": int, "double": float, "character": str}[widest]
    with mem.reserve(sum(len(c.data) for c in cols), widest):
        cells = RVector(widest, [None if e is None else convert(e) for c in cols for e in c.data])
        try:
            return element(cells, RVector(i.type, i.data), call, True)
        except RError as err:
            raise plain_error(err.message)


def double_bracket_df(df, i, call, exact=True):
    """df[[name]] (partially matched with exact = FALSE) and df[[k]]: a column, NULL for a name it lacks, an empty
    name, NaN or Inf (R 4.5.3)."""
    if not isinstance(i, RVector):
        raise NotSupported("[[ on a data frame with this subscript")
    if i.attrs and "dim" in i.attrs and len(i.attrs["dim"].data) == 2:
        return _cell(df, i, call)
    if not (isinstance(i, RVector) and len(i.data) == 1 and i.data[0] is not None):
        raise NotSupported("[[ on a data frame with this subscript")
    names = df.attrs["names"].data
    e = i.data[0]
    if i.type == "character":
        if e == "":
            return NULL
        if e in names:
            return df.data[names.index(e)]
        if not exact:
            hits = [k for k, nm in enumerate(names) if nm.startswith(e)]
            if len(hits) == 1:
                return df.data[hits[0]]
        return NULL
    if i.type in ("integer", "double"):
        if e != e or e == math.inf:
            return NULL
        k = -1 if e == -math.inf else int(e)
        if 1 <= k <= len(df.data):
            return df.data[k - 1]
        if k > len(df.data):
            raise _subset2_error("subscript out of bounds")
        if e < 0:
            # (a negative subscript leaves the other columns, of which [[ takes exactly one, R 4.5.3, #3107: an
            # integer one names R's integerOneIndex, a double one get1index, which takes only a two-column frame's)
            # (decided in constant space: only a two-column frame has one column left; R 4.5.3, #3107)
            k2 = len(df.data) == 2 and k in (-1, -2)
            if i.type == "integer":
                if k2:
                    return df.data[2 + k]
                raise _subset2_error("attempt to select %s than one element in integerOneIndex"
                                     % ("less" if len(df.data) < 2 else "more"))
            if k == 0:
                raise _subset2_error("attempt to select less than one element in get1index <real>")
            if k2 and e != -math.inf:
                return df.data[2 + k]
            raise _subset2_error("invalid negative subscript in get1index <real>")
    raise NotSupported("[[ on a data frame with this subscript")


# ---------------------------------------------------------------- [

def _undefined(call):
    from .dfops import undefined_columns
    return undefined_columns(call)


def _cols_index(df, j, call):
    """The column positions df[, j] takes (0-based): positive or negative numbers, a logical mask, names."""
    names = df.attrs["names"].data
    k = len(names)
    if j is MISSING:
        return list(range(k))
    if j is NULL:
        # (d[NULL] selects no column, R 4.5.3, #3107)
        return []
    if not isinstance(j, RVector) or j.attrs and set(j.attrs) != {"names"}:
        raise NotSupported("selecting columns with this index")
    if j.type == "character":
        out = []
        for s in j.data:
            if s not in names:
                raise _undefined(call)
            out.append(names.index(s))
        return out
    if j.type in ("integer", "double"):
        vals = [e for e in j.data]
        if any(e is None for e in vals):
            raise NotSupported("selecting columns with NA")
        # (signs after truncation toward zero, as R takes them: -0.5 is 0; a negative with a positive, NaN or
        # Inf is R's mixed-sign error, before "undefined columns", R 4.5.3)
        finite = [e for e in vals if e == e and e not in (math.inf, -math.inf)]
        if any(int(e) < 0 for e in finite) and (any(int(e) > 0 for e in finite)
                                                or any(e != e or e == math.inf for e in vals)):
            raise RError("only 0's may be mixed with negative subscripts", call)
        if any(e == -math.inf for e in vals):
            raise NotSupported("selecting columns with -Inf")
        if any(e != e or e == math.inf for e in vals):
            # (NaN or Inf names no column, R 4.5.3)
            raise _undefined(call)
        ks = [int(e) for e in vals]
        if all(e < 0 for e in ks if e != 0) and any(e < 0 for e in ks):
            drop = {-e - 1 for e in ks if e < 0}
            return [c for c in range(k) if c not in drop]
        if any(e < 0 for e in ks):
            raise RError("only 0's may be mixed with negative subscripts", call)
        out = [e - 1 for e in ks if e > 0]
        if any(c >= k for c in out):
            raise _undefined(call)
        return out
    if j.type == "logical":
        # (an empty mask selects no column: d[logical(0)] is n x 0, R 4.5.3, #3107)
        if not j.data:
            return []
        if None in j.data:
            raise _undefined(call)
        if any(j.data[k:]):
            # (a mask longer than the columns selects columns that don't exist, R 4.5.3)
            raise _undefined(call)
        return [c for c in range(k) if j.data[c % len(j.data)]]
    raise NotSupported("selecting columns with a %s index" % j.type)


def _named_rows(names, wanted):
    """The rows whose names are these strings: the first of exactly that name, else the only one that begins with it,
    else none, None (?`[.data.frame`; R 4.5.3 as pmatch(duplicates.ok = TRUE): NA is the string "NA", "" is no name)."""
    where = {}
    for r, s in enumerate(names):
        where.setdefault(s, r)
    out, ordered = [], None
    for s in wanted:
        s = "NA" if s is None else s
        r = where.get(s) if s else None
        if r is None and s:
            if ordered is None:
                ordered = sorted(names)
            k = bisect.bisect_left(ordered, s)
            if ordered[k:k + 1] and ordered[k].startswith(s) and not (ordered[k + 1:k + 2] and ordered[k + 1].startswith(s)):
                r = where[ordered[k]]
        out.append(r)
    return out


def _rows_index(df, i, call):
    """The rows df[i, ] takes, 0-based, None for a row of NA: a missing subscript, one past the last row, a name no
    row has (R 4.5.3)."""
    n = nrow_of(df)
    if i is MISSING:
        return list(range(n))
    if isinstance(i, RList) and not is_df(i):
        raise plain_error("invalid subscript type 'list'")
    # (a factor picks rows by its codes, a matrix by its elements, R 4.5.3)
    if not isinstance(i, RVector) or i.attrs and set(i.attrs) - {"names", "dim", "dimnames"} and not _factors().is_factor(i):
        raise NotSupported("selecting rows with this index")
    tibble = "tbl_df" in df.attrs["class"].data
    if i.type == "logical":
        m = len(i.data)
        if tibble and (not m or m > n or None in i.data):
            # (a tibble takes a mask of 1 or all its rows, with its own errors)
            raise NotSupported("selecting a tibble's rows with this mask")
        if m == 0:
            return []
        if m == n and None not in i.data:
            return [r for r, e in enumerate(i.data) if e]
        return [r if e is not None and r < n else None for r in range(max(n, m)) for e in (i.data[r % m],) if e is not False]
    if i.type == "character":
        if tibble:
            raise NotSupported("selecting a tibble's rows by name")
        return _named_rows([str(s) for s in df.attrs["row.names"].data], i.data)
    if i.type in ("integer", "double"):
        ks = [None if e is None or e != e or e == math.inf else -math.inf if e == -math.inf else int(e) for e in i.data]
        if any(e is not None and e < 0 for e in ks):
            if None in ks or -math.inf in ks:
                raise NotSupported("selecting rows with negative numbers and NA, or -Inf")
            if any(e > 0 for e in ks):
                raise plain_error("only 0's may be mixed with negative subscripts")
            drop = {-e - 1 for e in ks}
            return [r for r in range(n) if r not in drop]
        return [e - 1 if e is not None and e <= n else None for e in ks if e != 0]
    raise NotSupported("selecting rows with a %s index" % i.type)


def _picked_row_names(rn, rows, tibble):
    """The names of these rows, None a row of NA: "NA" for one of those, and repeated ones made unique (a, a.1, NA,
    NA.1); a tibble's are its row numbers (R 4.5.3, tibble 3.3)."""
    if None not in rows and len(set(rows)) == len(rows):
        return RVector(rn.type, [rn.data[r] for r in rows])
    if tibble:
        return _auto_rows(len(rows))
    return RVector("character", make_unique(["NA" if r is None else str(rn.data[r]) for r in rows]))


def _take(col, rows, every=False):
    """The column's elements at rows (positions), with their names, a factor's levels and the class of a Date, a time
    difference or I(): what [ keeps of them, R 4.5.3 (a model frame's columns may have names)."""
    f = _factors()
    factor = f.is_factor(col)
    # (every row of a column with nothing to drop: the column itself, shared, as Rill never writes a vector in
    # place; a selection of columns copies none of them)
    if every and (not col.attrs or set(col.attrs) == {"names"}
                  or factor and set(col.attrs) <= {"levels", "class", "names"}
                  and list(col.attrs["class"].data) in (["factor"], ["ordered", "factor"])):
        return col
    # (a packed column's rows, or a factor's packed codes, stay packed: packed.py)
    if None in rows:
        data = [None if r is None else col.data[r] for r in rows]
    else:
        data = col.data.take(rows) if hasattr(col.data, "take") else [col.data[r] for r in rows]
    names = col.attrs.get("names") if col.attrs else None
    if names is not None:
        names = RVector("character", [None if r is None else names.data[r] for r in rows])
    if factor:
        return f.make(data, list(f.levels_of(col)), "ordered" in col.attrs["class"].data, names)
    attrs = {}
    if _is_time_column(col):
        attrs = {k: a for k, a in col.attrs.items() if k in ("class", "units")}
    elif col.attrs and "class" in col.attrs and list(col.attrs["class"].data) == ["AsIs"]:
        attrs = {"class": col.attrs["class"]}
    if names is not None:
        attrs = {"names": names, **attrs}
    return RVector(col.type, data, attrs or None)


def index_df(df, args, call):
    """df[j], df[i, j] and df[i, j, drop =]: R 4.5.3's rules (rill-tests/df/).  The selected columns' names are
    made unique (a.1 after a repeated a).  Without drop, a single selected column is its vector; with drop = TRUE, a
    single row of several columns is a list of their values."""
    drop = None
    pos = []
    if sum(name == "drop" for name, _ in args[1:]) > 1:
        raise RError('formal argument "drop" matched by multiple actual arguments')  # (drop-data-frame)
    for name, v in args[1:]:
        if name == "drop":
            drop = _flag(v, "[ (drop =)")
        elif name is not None:
            raise NotSupported("[ on a data frame with a named argument other than drop")
        else:
            pos.append(v)
    if pos in ([], [MISSING]) and drop is None:
        # (d[] is d itself, R 4.5.3, #3107)
        return df
    if not pos:
        # (R 4.5.3: d itself, with a warning)
        raise NotSupported("`[` of a data frame with drop = alone")
    if len(pos) not in (1, 2):
        raise RError("incorrect number of dimensions", call)
    j = pos[-1]
    names = df.attrs["names"].data
    cbound = max(len(names), len(j.data) if isinstance(j, RVector) else 0)
    if len(pos) == 1:
        # (one index: columns, as a list's; their positions, the result's column list and names, reserved first)
        if drop is not None:
            raise NotSupported("df[j, drop =]")
        with mem.reserve(cbound, "list", (cbound, "integer"), (cbound, "character"),
                         extra_bytes=unique_bytes(cbound, _longest(names))):
            cs = _cols_index(df, j, call)
            return class_last(make_df([df.data[c] for c in cs], make_unique([names[c] for c in cs]), df.attrs["row.names"]))
    i = pos[0]
    # (the selected columns' names made unique, unless only rows are selected)
    repair = unique_bytes(cbound, _longest(names)) if i is MISSING or j is not MISSING else 0
    with _pick_reservation(df, len(i.data) if isinstance(i, RVector) else 0, cbound, extra_bytes=repair):
        return _pick(df, i, j, drop, call)


def _longest(names):
    """The most characters of any name."""
    return max((len(s) for s in names if s is not None), default=0)


def _pick_reservation(df, ilen, cbound, *extra, extra_bytes=0):
    """df[i, j]'s whole peak: the rows picked are at most the frame's rows or the index's length; their positions,
    a cell for each picked row of each column, the copied factor levels and the row names, the columns'
    positions, and any `extra` the caller holds through it, reserved before any is built (§8.5)."""
    bound = max(nrow_of(df), ilen)
    f = _factors()
    # (each selected column may be a factor whose levels are copied: the most levels, once per selected column)
    most = 0
    for c in df.data:
        if f.is_factor(c):
            most = max(most, len(f.levels_of(c)))
    # (a column's names are picked with it: a cell for each picked row, for as many columns as may have names)
    named = cbound if any(c.attrs and "names" in c.attrs for c in df.data) else 0
    return mem.reserve(bound * max(1, cbound), "character", (bound, "integer"), (bound, "character"),
                       (cbound, "integer"), (most * cbound, "list"), (bound * named, "character"), *extra,
                       extra_bytes=extra_bytes)


def _absent_column(df, j):
    """Whether j selects one column and that one isn't there: a name not among the columns (NA and "" too), a position
    past the last column, NA, NaN, Inf or -Inf, zeros aside, or a mask with one TRUE or NA that isn't a column's TRUE
    (d[1, c(FALSE, NA)] is NULL, R 4.5.3)."""
    if not isinstance(j, RVector) or (j.attrs and set(j.attrs) != {"names"}):
        return False
    k = len(df.data)
    if j.type == "logical":
        m = len(j.data)
        if not m:
            return False
        at = list(itertools.islice((c for c in range(max(k, m)) if j.data[c % m] is not False), 2))
        return len(at) == 1 and (at[0] >= k or j.data[at[0] % m] is None)
    if j.type in ("integer", "double"):
        # (NA too: d[1, match("q", names(d))] is NULL, R 4.5.3)
        picked = list(itertools.islice((e for e in j.data if e is None or e != e or math.isinf(e) or int(e)), 2))
        if len(picked) != 1:
            return False
        e = picked[0]
        return e is None or e != e or math.isinf(e) or int(e) > k
    if len(j.data) != 1:
        return False
    # ("" never names a column, even one named "": R 4.5.3)
    e = j.data[0]
    return j.type == "character" and (e is None or e == "" or e not in df.attrs["names"].data)


def _pick(df, i, j, drop, call):
    """df[i, j] inside its reservation."""
    names = df.attrs["names"].data
    if i is not MISSING and drop is not False and _absent_column(df, j):
        # (with rows given, one column that names nothing is NULL, whatever the rows are: m[c("x", "absent"), "g"]
        # after merge() renamed g to g.x and g.y; without rows, or with drop = FALSE or several columns, it is
        # "undefined columns selected", R 4.5.3)
        return NULL
    cs = _cols_index(df, j, call)
    rows = _rows_index(df, i, call)
    every = i is MISSING
    if len(cs) == 1 and drop is not False:
        return _take(df.data[cs[0]], rows, every)
    picked = [_take(df.data[c], rows, every) for c in cs]
    if drop and len(rows) == 1 and cs:
        if set(df.attrs) - {"names", "row.names", "class"}:
            # (a model frame's terms stay on the list, R 4.5.3)
            raise NotSupported("df[i, , drop = TRUE] of a data frame with other attributes")
        # (a list of the row's values under the columns' own names: repeated ones kept when a row subscript is
        # given, d[1, ] and d[1, j], made unique when it is omitted, d[, ] and d[, j], R 4.5.3)
        row_names = [names[c] for c in cs]
        return RList(picked, {"names": RVector("character", row_names if i is not MISSING else make_unique(row_names))})
    rn = df.attrs["row.names"]
    # (no row subscript keeps the row names as they are, automatic ones automatic, so a later data.frame() can
    # take its row names from another argument; any row subscript makes them explicit, R 4.5.3)
    if i is MISSING:
        new_rn = RVector(rn.type, list(rn.data), dict(rn.attrs) if rn.attrs else None)
    else:
        new_rn = _picked_row_names(rn, rows, "tbl_df" in df.attrs["class"].data)
    # (names are made unique unless only rows are selected: d[1:2, ] keeps repeated names, d[, ] and d[, j] don't,
    # R 4.5.3)
    picked_names = [names[c] for c in cs]
    keep = j is MISSING and i is not MISSING
    out = make_df(picked, picked_names if keep else make_unique(picked_names), new_rn)
    kept = {k: v for k, v in df.attrs.items() if j is MISSING and k in ("terms", "na.action", "out.attrs")}
    if i is MISSING and kept and set(kept) <= {"na.action", "out.attrs"}:
        # (with neither subscript the attributes keep the order they have, R 4.5.3)
        out.attrs = {k: new_rn if k == "row.names" else out.attrs.get(k, v) for k, v in df.attrs.items()}
    elif kept or i is not MISSING:
        # (rows of a model frame, m[, ] too, are one, with its terms, unless columns are selected: R 4.5.3)
        out.attrs = {"names": out.attrs["names"], **kept, "row.names": new_rn, "class": out.attrs["class"]}
    return out


# ---------------------------------------------------------------- nrow, ncol, dim

def _extents(x, what):
    """x's extents: a data frame's rows and columns, else its "dim" attribute's entries (a matrix's two, an
    array's more), or None when it has none."""
    if is_df(x):
        return [nrow_of(x), len(x.data)]
    if x is NULL or isinstance(x, (RVector, RList)):
        d = x.attrs.get("dim") if x is not NULL and x.attrs else None
        return None if d is None else list(d.data)
    raise NotSupported("%s() of this kind of value" % what)


def nrow(sess, call, args):
    """nrow(x): dim(x)[1], NULL without a dim."""
    d = _extents(args[0][1], "nrow")
    with mem.reserve(1, "integer"):
        return NULL if d is None else RVector("integer", d[:1])


def ncol(sess, call, args):
    """ncol(x): dim(x)[2], NULL without a dim (or NA for a one-extent array)."""
    d = _extents(args[0][1], "ncol")
    with mem.reserve(1, "integer"):
        return NULL if d is None else RVector("integer", [d[1] if len(d) > 1 else None])


def dim_(sess, call, args):
    """dim(x): a data frame's rows and columns, else x's "dim" attribute, a fresh integer vector, or NULL."""
    d = _extents(args[0][1], "dim")
    if d is None:
        return NULL
    with mem.reserve(len(d), "integer"):
        return RVector("integer", d)


def dimnames_(sess, call, args):
    """dimnames(x): a data frame's row names (as strings) and column names; else x's "dimnames" attribute as it
    was set (matrix(dimnames =), table()), names and NULL entries kept; NULL when it has none, as for a vector
    with only names, a function, a call, a symbol, a formula or an environment (R 4.5.3)."""
    from .values import Lang, RBuiltin, RClosure, REnv, Sym
    x = args[0][1]
    if is_df(x):
        rn = x.attrs["row.names"].data
        names = x.attrs["names"].data
        # (reserved before the labels are built)
        with mem.reserve(len(rn) + len(names), "character"):
            return RList([RVector("character", [str(r) for r in rn]), RVector("character", list(names))])
    if x is NULL or isinstance(x, (RVector, RList)):
        dn = x.attrs.get("dimnames") if x is not NULL and x.attrs else None
        if dn is None:
            return NULL
        # (a copy of the list: changing it changes x's dimnames no more than in R)
        return RList(list(dn.data), dict(dn.attrs) if dn.attrs else None)
    if isinstance(x, (RBuiltin, RClosure, Lang, Sym, REnv)):
        return NULL
    raise NotSupported("dimnames() of this kind of value")


# ---------------------------------------------------------------- head and tail

def _head_n(args, call):
    """head()'s and tail()'s n as a number (Inf and -Inf allowed), and their other arguments, which only tail() of a
    matrix reads (R 4.5.3: rill-tests/table/test_14.R head-more); NA and NaN are refused (R stops, naming the S3
    method)."""
    if args[0][0] not in ("x", None) or any(name == "x" for name, _ in args[1:]):
        raise NotSupported("head()/tail() with another argument before x")
    more = list(args[1:])
    names = [name for name, _ in more]
    if "n" not in names and None not in names:
        return 6, more
    _, v = more.pop(names.index("n" if "n" in names else None))
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 \
            and v.data[0] is not None and v.data[0] == v.data[0]:
        return v.data[0], more
    raise NotSupported("head()/tail() with this n")


def _head_count(n, total, tail=False):
    """How many elements head(x, n) or tail(x, n) keeps (R 4.5.3, fitted on 1:5 with fractional n): head keeps
    trunc(min(n, total)), or trunc(total + n) for a negative n; tail keeps ceiling(min(n, total)), or total less
    trunc(-n) for a negative n.  Inf keeps everything, -Inf nothing."""
    if n == -math.inf:
        return 0
    if n >= 0:
        k = min(n, total)
        return int(math.ceil(k)) if tail else int(k)
    return max(total - int(-n), 0) if tail else max(int(total + n), 0)

def _head_tail(sess, call, args, tail):
    if not args:
        raise NotSupported("head()/tail() without x")
    x = args[0][1]
    n, more = _head_n(args, call)
    from .dispatch import refuse_own_default
    refuse_own_default(sess, "tail" if tail else "head", x)
    if is_df(x):
        total = nrow_of(x)
        if tail and more:
            from .tablefns import _keepnums
            _keepnums(more)
    elif isinstance(x, RVector) and (not x.attrs or set(x.attrs) == {"names"} or _factors().is_factor(x) or
                                     _is_time_column(x)):
        total = len(x.data)
    elif isinstance(x, RVector) and x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 2 and \
            set(x.attrs) <= {"dim", "dimnames"}:
        from .tablefns import head_rows
        return head_rows(x, _head_count(n, x.attrs["dim"].data[0], tail), tail, call, more)
    else:
        raise NotSupported("head()/tail() of this kind of value")
    k = _head_count(n, total, tail)
    if is_df(x):
        # (one reservation for the whole peak: the k positions and the index made of them, held through the
        # selection, and the selection's own; a data frame's head stays a data frame, even of one column)
        with _pick_reservation(x, k, len(x.data), (k, "integer"), (k, "integer")):
            rows = list(range(total - k, total)) if tail else list(range(k))
            index = RVector("integer", [r + 1 for r in rows])
            return _pick(x, index, MISSING, False, call)
    # (one reservation: the result, its k positions, its names and a factor's copied levels, before any is built)
    f = _factors()
    levels = len(f.levels_of(x)) if f.is_factor(x) else 0
    has_names = bool(x.attrs) and x.attrs.get("names") is not None
    with mem.reserve(k, x.type, (k, "integer"), (levels, "list"), *([(k, "character")] if has_names else [])):
        rows = list(range(total - k, total)) if tail else list(range(k))
        return _take(x, rows)


def head(sess, call, args):
    return _head_tail(sess, call, args, False)


def tail(sess, call, args):
    return _head_tail(sess, call, args, True)
