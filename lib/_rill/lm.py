"""Linear models (design/rill.md A3): lm(), its print and summary, as R 4.5.3 prints them for the models its
corpus fits (rill-tests/stats/); imported at the first call (rill-more).

The fit is lib/_rill/qr.py's Householder QR with R's limited pivoting (rank, pivot and the NA coefficients of
aliased columns as R reports them).  The design matrix is built here for the models whose terms are numeric
variables (main effects, an intercept or not); factors, interactions and transformed terms wait for
model.frame and model.matrix, and are refused.  Rows with a missing value in any variable are dropped, as R's
default na.action (na.omit) drops them.  subset = and weights = are looked up in data first, then where the formula
was made (R's help page of lm); offset = is refused.

An lm object is a list as R's: coefficients, residuals, effects, rank, fitted.values, assign, qr (a "qr" list:
the decomposition, qraux, pivot, tol, rank), df.residual, call and terms, class "lm".
"""

import math

from . import fmt, mem
from .eval import PLAIN, LazyArg, NotSupported, RError, _Promise, method_call
from .qr import coef, decompose, qty, residuals
from .values import MISSING, NULL, Lang, RList, RVector, Sym, sym

# (in the order R reads them: lm11-read-order)
ROW_ARGS = ("weights", "offset", "subset")
LM_FORMALS = ("formula", "data", "subset", "weights", "na.action", "method", "model", "x", "y", "qr", "singular.ok",
              "contrasts", "offset")


def _chr(*s):
    return RVector("character", list(s))


def _is_factor(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and "factor" in cls.data


def _class_of(v):
    cls = v.attrs.get("class") if v.attrs else None
    return cls.data if cls is not None else ()


def _named_list(pairs, cls=None):
    attrs = {"names": RVector("character", [k for k, _ in pairs])}
    if cls is not None:
        attrs["class"] = RVector("character", list(cls))
    return RList([v for _, v in pairs], attrs)


def _get(lst, name):
    names = lst.attrs["names"].data
    return lst.data[names.index(name)] if name in names else NULL


# ---------------------------------------------------------------- the model frame (numeric main effects)

def _variable(sess, expr, data):
    """A model variable's values: a column of data, else the session's binding of that name."""
    if not isinstance(expr, Sym):
        raise NotSupported("lm() with a transformed term (model.frame comes later)")
    if data is not None:
        names = data.attrs["names"].data
        if expr.name in names:
            return data.data[names.index(expr.name)]
    return sess.evaluate(expr)


def _written_here(call):
    """Whether the call itself has the formula written out, lm(y ~ x, ...): its environment is where lm() is called."""
    return any(isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "~" for name, e in call.args
               if name in (None, "formula"))


def _check_lookup(sess, formula, exprs, data, call):
    """R looks a variable data hasn't up in the formula's environment: refused where that isn't where Rill looks
    (the caller's): a formula made inside a function or with() (make <- function() { x <- 1:4; y ~ x }; lm(make())
    fits make()'s x, not the caller's), or lm() called inside one with a formula made elsewhere."""
    from .formula import GLOBAL_ENV
    if _written_here(call):
        return
    names = set(data.attrs["names"].data) if data is not None else set()
    if all(_only(sess, e, names) for e in exprs):
        return
    if formula.attrs.get(".Environment", GLOBAL_ENV) is not GLOBAL_ENV:
        raise NotSupported("lm() of a formula made in another environment, with variables data doesn't have")
    if sess.frame is not None or sess.scopes:
        raise NotSupported("lm() inside a function or with(), with variables data doesn't have")


def _only(sess, e, names):
    """Whether the expression e reads no variable but names, and calls Rill's own functions only."""
    if isinstance(e, _Promise):
        return False
    if isinstance(e, Sym):
        return e.name in names
    if isinstance(e, Lang):
        from .conns import _is_builtin
        return isinstance(e.fn, Sym) and _is_builtin(sess, e.fn.name) and all(_only(sess, a, names) for _, a in e.args)
    return True


def _has_dot(e):
    if isinstance(e, Sym):
        return e.name == "."
    return isinstance(e, Lang) and any(_has_dot(a) for _, a in e.args)


def _design(sess, terms, data, call):
    """The model's variables, checked, and the design's size: (values, exprs, labels, attrs, n, p); _select picks
    subset's rows and _build makes (y, the columns of X, their names, assign, the row names) after dropping incomplete
    rows."""
    attrs = terms.attrs
    if attrs["response"].data[0] != 1:
        raise NotSupported("lm() without a response")
    if any(o != 1 for o in attrs["order"].data):
        raise NotSupported("lm() with interaction terms (model.matrix comes later)")
    exprs = [e for _, e in attrs["variables"].args]
    labels = attrs["term.labels"].data
    if fmt.deparse(exprs[0]) in labels:
        raise NotSupported("lm() with the response on the right-hand side")
    values = [_variable(sess, e, data) for e in exprs]
    n = None
    for e, v in zip(exprs, values):
        if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or _is_factor(v):
            raise NotSupported("lm() with a variable that isn't numeric (factors come with model.matrix)")
        if v.type == "logical" and e is not exprs[0]:
            # (R 4.5.3 expands a logical predictor to xFALSE and xTRUE columns, as it does a factor: refused)
            raise NotSupported("lm() with a logical predictor (its columns come with model.matrix)")
        if n is None:
            n = len(v.data)
        elif len(v.data) != n:
            raise RError("variable lengths differ (found for '%s')" % fmt.deparse(e), call)
    p = len(labels) + (1 if attrs["intercept"].data[0] else 0)
    if p == 0:
        raise NotSupported("lm() with no coefficients")
    return values, exprs, labels, attrs, n, p


def _row_names(values, data, n):
    """The rows' names: the data frame's when the variables have its rows, else the response's names, else 1..n."""
    if data is not None and len(data.attrs["row.names"].data) == n:
        return data.attrs["row.names"]
    yn = values[0].attrs.get("names") if values[0].attrs else None
    if data is None and yn is not None:
        return yn
    return RVector("integer", list(range(1, n + 1)))


def _select(values, rn, subset):
    """The variables' and the row names' subset: the rows that [ picks of a data frame of them, an NA or a row
    that isn't there giving a row of NAs, which is then dropped as incomplete (lm/test_12.R)."""
    from .frames import index_df, make_df
    if rn.type == "character" and len(set(rn.data)) < len(rn.data):
        raise NotSupported("lm(subset =) with repeated names of the response")
    df = make_df([RVector(v.type, v.data) for v in values], ["V%d" % (k + 1) for k in range(len(values))], rn)
    df = index_df(df, [(None, df), (None, subset), (None, MISSING), ("drop", RVector("logical", [False]))], PLAIN)
    return list(df.data), df.attrs["row.names"]


def _build(values, exprs, labels, attrs, rn, n, p, weights):
    rows = [str(r) if r is not None else "NA" for r in rn.data]
    keep = [i for i in range(n) if all(v.data[i] is not None and v.data[i] == v.data[i] for v in values)]
    if weights is not None and weights.type not in ("integer", "double"):
        raise RError("'weights' must be a numeric vector", PLAIN)
    if not keep:
        raise RError("0 (non-NA) cases", PLAIN)
    if weights is not None:
        if any(weights.data[i] < 0 for i in keep):
            raise RError("missing or negative weights not allowed", PLAIN)
        if not any(weights.data[i] for i in keep):
            raise NotSupported("lm() with weights that are all 0")
    # (weights are the last of values: the model frame's column (weights))
    fitted = [i for i in keep if weights is None or weights.data[i]]
    if len(fitted) < p:
        raise NotSupported("lm() with more coefficients than complete observations")
    cols = [[float(v.data[i]) for i in keep] for v in values]
    names = [fmt.deparse(e) for e in exprs] + ["(weights)"] * (weights is not None)
    # (a row of weight 0 takes no part in the fit, whatever is in it)
    used = [k for k, i in enumerate(keep) if weights is None or weights.data[i]]
    # (R 4.5.3's lm.fit refuses an infinite value, the design's before the response's)
    for which, cs in (("x", [cols[names.index(label)] for label in labels]), ("y", [cols[0]])):
        if any(math.isinf(c[k]) for c in cs for k in used) or weights is not None and which == "x" and any(
                math.isinf(cols[-1][k]) for k in used):
            err = RError("NA/NaN/Inf in '%s'" % which, PLAIN)
            err.frames = ["lm", "lm.fit"]
            raise err
    X, xnames, assign = [], [], []
    if attrs["intercept"].data[0]:
        X.append([1.0] * len(keep))
        xnames.append("(Intercept)")
        assign.append(0)
    for k, label in enumerate(labels):
        X.append(cols[names.index(label)])
        xnames.append(label)
        assign.append(k + 1)
    kept = set(keep)
    dropped = [i for i in range(n) if i not in kept]
    frame = [(names[j], RVector(values[j].type, [values[j].data[i] for i in keep])) for j in range(len(values))]
    return (cols[0], X, xnames, assign, RVector(rn.type, [rn.data[i] for i in keep]), [rows[i] for i in keep],
            [(i + 1, rows[i]) for i in dropped], frame)


def _model_frame(frame, rn, terms):
    """The model frame: a data frame of the variables over the rows used, with the terms as an attribute."""
    from .frames import make_df
    df = make_df([v for _, v in frame], [nm for nm, _ in frame], rn)
    df.attrs["terms"] = terms
    return df


# ---------------------------------------------------------------- lm()

class RowScope(dict):
    """The columns of data while subset = or weights = is evaluated."""
    eval_call = PLAIN


def _row_arg(sess, name, arg, data):
    """The value of weights =, offset = or subset =, looked up in data first; an error of its own is R's."""
    from .withdata import _DataScope, _jumps
    expr = arg.expr
    if isinstance(expr, _Promise) or data is None:
        return sess.evaluate(expr)
    if _jumps(expr):
        raise NotSupported("return, break or next inside lm(%s =)" % name)
    names = data.attrs["names"].data
    with mem.reserve(len(names), "character"):
        scope = RowScope()
        for k, v in zip(names, data.data):
            if k and k not in scope:
                scope[k] = v
        sess.note_bindings(scope)
        with _DataScope(sess, scope, False):
            return sess.evaluate(expr)


def _weights(v, n):
    """weights ='s value checked, n the variables' length: a plain vector of it."""
    if isinstance(v, RList):
        raise RError("invalid type (list) for variable '(weights)'", PLAIN)
    if not isinstance(v, RVector):
        raise NotSupported("lm() with weights of this kind")
    if v.attrs and set(v.attrs) - {"names"} and not _is_factor(v):
        raise NotSupported("lm() with weights that have a class or dimensions")
    if len(v.data) != n:
        raise RError("variable lengths differ (found for '(weights)')", PLAIN)
    # (a factor isn't numeric, whatever its codes)
    if _is_factor(v):
        return RVector("character", ["" if a is not None else None for a in v.data])
    return RVector(v.type, v.data)


def lm(sess, call, args):
    formula = data = None
    rows = {}
    for name, v in args:
        if name == "formula":
            formula = v
        elif name == "data":
            data = v
        elif isinstance(v, LazyArg):
            rows[name] = v
        else:
            raise NotSupported("lm(%s =)" % name if name else "lm() with more arguments")
    from .formula import is_formula, terms_formula
    if not is_formula(formula):
        if rows and formula is None:
            for name in ROW_ARGS:
                if name in rows:
                    _row_arg(sess, name, rows[name], None)
        raise NotSupported("lm() of something other than a formula")
    if _has_dot(formula):
        raise NotSupported("lm() with '.' in the formula")
    if data is not None and not (isinstance(data, RList) and "data.frame" in _class_of(data)):
        raise NotSupported("lm(data =) other than a data frame")
    terms = terms_formula(formula, False, call)
    exprs = [e for _, e in terms.attrs["variables"].args]
    _check_lookup(sess, formula, exprs, data, call)
    if rows:
        for e in exprs:
            _variable(sess, e, data)
        _check_lookup(sess, formula, [a.expr for a in rows.values() if not isinstance(a.expr, _Promise)], data, call)
    given = {name: _row_arg(sess, name, rows[name], data) for name in ROW_ARGS if name in rows}
    if given.get("offset", NULL) is not NULL:
        raise NotSupported("lm(offset =)")
    values, exprs, labels, attrs, nv, p = _design(sess, terms, data, call)
    weights, subset = given.get("weights", NULL), given.get("subset", NULL)
    weighted, picked = weights is not NULL, subset is not NULL
    # (subset = picks at most as many rows as the data has or it has values itself)
    most = max(nv, len(subset.data)) if picked and isinstance(subset, (RVector, RList)) else nv
    columns = len(values) + weighted
    # (the whole peak, reserved before a row name or a column is built: the variables' complete-case copies, the row
    # names, the design, the QR's working copy and its reflections, and the fit's vectors; with subset = the rows it
    # picks of the variables and of the row names; with weights = the rows times sqrt(w) and the fit of the rows
    # themselves)
    extra = [(columns * most, "double"), (most, "character")] if picked else []
    if weighted:
        extra.append(((p + 5) * most, "double"))
    with mem.reserve(0, "double", ((columns + 4 * (p + 2)) * most, "double"), *extra):
        if weighted:
            values = values + [_weights(weights, nv)]
        rn = _row_names(values, data, nv)
        if picked:
            values, rn = _select(values, rn, subset)
            nv = len(rn.data)
        return _fit(sess, call, args, terms, values, exprs, labels, attrs, rn, nv, p, values[-1] if weighted else None)


def _fit(sess, call, args, terms, values, exprs, labels, attrs, rn, nv, p, weights):
    """The fit.  With weights w it minimises sum(w e^2) (R's help page of lm), which is the least squares fit of the
    rows times sqrt(w); a row of weight 0 is left out of it, but has its fitted value and residual."""
    ally, allX, xnames, assign, kept_rn, rows, dropped, frame = _build(values, exprs, labels, attrs, rn, nv, p, weights)
    y, X, qrows = ally, allX, rows
    if weights is not None:
        weights = frame[-1][1]
        used = [i for i, w in enumerate(weights.data) if w]
        root = [math.sqrt(weights.data[i]) for i in used]
        y = [ally[i] * r for i, r in zip(used, root)]
        X = [[c[i] * r for i, r in zip(used, root)] for c in allX]
        qrows = [rows[i] for i in used]
    n = len(y)
    q = decompose(X, n)
    eff = qty(q, y)
    b = coef(q, eff)
    # (coefficients back in the columns' order; an aliased column's is NA)
    coefs = [None] * p
    for pos, col in enumerate(q.pivot):
        coefs[col - 1] = b[pos]
    resid = residuals(q, eff)
    # (the fit as R's lm.fit makes it: the response minus the residuals, not Q times the effects)
    if weights is None:
        fit = [a - r for a, r in zip(y, resid)]
    else:
        # (the residuals are the response's own, not those of the scaled rows)
        fit = [math.fsum(b * c[i] for b, c in zip(coefs, allX) if b is not None) if not w else None
               for i, w in enumerate(weights.data)] if n < len(ally) else [None] * n
        out = [a - f if f is not None else None for a, f in zip(ally, fit)]
        for i, r, e in zip(used, root, resid):
            out[i] = e / r
            fit[i] = ally[i] - out[i]
        resid = out
    rn, qr_rn = RVector("character", rows), RVector("character", qrows)
    effnames = [xnames[c - 1] for c in q.pivot[:q.rank]] + [""] * (n - q.rank)
    qr_list = _named_list([
        ("qr", RVector("double", [e for c in q.cols for e in c],
                       {"dim": RVector("integer", [n, p]),
                        "dimnames": RList([qr_rn, RVector("character", [xnames[c - 1] for c in q.pivot])])})),
        ("qraux", RVector("double", q.qraux)), ("pivot", RVector("integer", q.pivot)),
        # (lm()'s documented default tol, in R's help page of lm.fit)
        ("tol", RVector("double", [1e-7])), ("rank", RVector("integer", [q.rank]))], ("qr",))
    # (the call as match.call stores it: every argument named, in the formals' order)
    given = {name: e for (name, _), (_, e) in zip(args, call.args)}
    matched = Lang(sym("lm"), [(f, given[f]) for f in LM_FORMALS if f in given])
    # (R's lm.fit and lm.wfit order their components differently: lm12-weights)
    fitted = [("fitted.values", RVector("double", fit, {"names": rn}))]
    return _named_list([
        ("coefficients", RVector("double", coefs, {"names": RVector("character", xnames)})),
        ("residuals", RVector("double", resid, {"names": rn})),
        *fitted[:0 if weights is None else 1],
        ("effects", RVector("double", eff, {"names": RVector("character", effnames)})),
        *([("weights", weights)] if weights is not None else []),
        ("rank", RVector("integer", [q.rank])),
        *fitted[0 if weights is None else 1:],
        ("assign", RVector("integer", assign)),
        ("qr", qr_list),
        ("df.residual", RVector("integer", [n - q.rank]))] + ([
        # (the rows na.omit dropped, as R's lm keeps them)
        ("na.action", RVector("integer", [i for i, _ in dropped], {"names": RVector("character", [r for _, r in dropped]),
                                                                   "class": _chr("omit")}))] if dropped else []) + [
        ("xlevels", RList([], {"names": RVector("character", [])})),
        ("call", matched),
        ("terms", terms),
        ("model", _model_frame(frame, kept_rn, terms))], ("lm",))


# ---------------------------------------------------------------- printing

def _print_gap2(strs, names, write, width):
    """A named vector printed with print.gap = 2: every column the widest name or value, right-justified, each
    followed by two spaces."""
    w = max([fmt.width(s) for s in strs] + [fmt.width(s) for s in names] + [0])
    per = max(1, width // (w + 2))
    for i in range(0, len(strs), per):
        write("".join(" " * (w - fmt.width(s)) + s + "  " for s in names[i:i + per]) + "\n")
        write("".join(" " * (w - fmt.width(s)) + s + "  " for s in strs[i:i + per]) + "\n")


def print_lm(sess, v, digits=None):
    """print.lm: the call, then the coefficients formatted to digits (max(3, digits - 3) by default),
    print.gap = 2."""
    write = sess.write_out
    coefs = _get(v, "coefficients")
    d = max(3, sess.options["digits"] - 3) if digits is None else digits
    with mem.reserve(0, "character", (2 * len(coefs.data), "character")):
        write("\nCall:\n" + fmt.deparse(_get(v, "call")) + "\n\n")
        if not coefs.data:
            write("No coefficients\n")
        else:
            write("Coefficients:\n")
            _print_gap2(fmt.format_real(coefs.data, d, sess.options["scipen"]), coefs.attrs["names"].data, write,
                        sess.options["width"])
        write("\n")


# ---------------------------------------------------------------- summary.lm

def _tail(sess, name, x, *df):
    """The upper tail of the t (2-sided |t|) or F distribution, from dist.py."""
    from . import dist
    f = dist.ENTRIES[{"t": "pt", "F": "pf"}[name]]
    q = RVector("double", [abs(x) if name == "t" else x])
    args = [("q", q)] + [(k, RVector("double", [float(d)])) for k, d in zip(("df",) if name == "t" else ("df1", "df2"), df)]
    args.append(("lower.tail", RVector("logical", [False])))
    v = f(sess, Lang(sym("p" + name.lower()), []), args).data[0]
    return 2 * v if name == "t" else v


def _ld_sum(values):
    """sum(x) as R sums doubles, in extended precision."""
    from .summary import _LD
    s = _LD()
    for x in values:
        s = s.add(_LD.of(x))
    return s.to_double()


def _div(a, b):
    """a / b as R divides doubles: by zero, an infinity of a's sign, or NaN for 0/0 (and NaN stays NaN)."""
    if b == 0:
        if a != a or a == 0:
            return math.nan
        return math.copysign(math.inf, a) * (1 if math.copysign(1, b) > 0 else -1)
    return a / b


# (summary() warns of a perfect fit when the residual variance is below this share of mean(f)^2 + var(f), f the fitted
# values: R 4.5.3's switch is between shares of 9.9999999999999991e-31 and 1.0000000000000001e-30, whatever the scale and
# mean of f and the rank, with an intercept, without one and with weights: rill-tests/lm/test_3.R and test_4.R, perfect-*)
PERFECT_FIT = 1e-30


def _exact_squares(v, centered, weights=None):
    """The sum of the squares of v's finite values, about their mean if centered, as integers (numerator, denominator).
    With D the largest of their denominators and a = D v whole numbers, it is (n sum a^2 - (sum a)^2) / (n D^2).
    With weights w, sum w (v - m)^2 for the weighted mean m: E the largest denominator of w and b = E w,
    it is (sum b sum b a^2 - (sum b a)^2) / (sum b E D^2)."""
    if weights is not None:
        scale, unit = (max(a.as_integer_ratio()[1] for a in c) for c in (v, weights))
        total = squares = mass = 0
        for a, w in zip(v, weights):
            (top, bottom), (b, under) = a.as_integer_ratio(), w.as_integer_ratio()
            top, b = top * (scale // bottom), b * (unit // under)
            mass += b
            total += b * top
            squares += b * top * top
        if centered:
            return mass * squares - total * total, mass * unit * scale * scale
        return squares, unit * scale * scale
    scale = max(a.as_integer_ratio()[1] for a in v)
    total = squares = 0
    for a in v:
        top, bottom = a.as_integer_ratio()
        top *= scale // bottom
        total += top
        squares += top * top
    if centered:
        return len(v) * squares - total * total, len(v) * scale * scale
    return squares, scale * scale


def _nearest(a, b):
    """The double nearest a / b, whole numbers, b >= 0; NaN for 0 / 0."""
    if not b:
        return math.inf if a > 0 else -math.inf if a else math.nan
    try:
        return a / b
    except OverflowError:
        return math.inf if a > 0 else -math.inf


def _explained(fitted, resid, rank, df, intercept, weights=None):
    """R^2, the adjusted R^2 and F of a fit, each the double nearest its exact value for these fitted values and
    residuals.

    R's help page of summary.lm, Value: R^2 = 1 - RSS / TSS, RSS the residuals' sum of squares, TSS the response's about
    its mean, about 0 without an intercept.  The residuals of a least squares fit are orthogonal to the fitted values and
    to the intercept's column, so TSS = ESS + RSS, ESS the fitted values' sum of squares about their mean (or 0).
    ESS is taken from the fitted values and not as TSS - RSS: an error e in them changes it by at most 2 |e| sqrt(ESS),
    the difference by up to 2 |e| sqrt(RSS), which for a small R^2 is far more and can turn it negative.

    The adjusted R^2 puts unbiased estimates of the two variances in place of the sums: 1 - (RSS / df) / (TSS / (n - 1)),
    n without an intercept.  F is the ratio of the mean squares ESS / (rank - 1) (rank without an intercept) and
    RSS / df.  With df = 0 there are as many coefficients as observations, so qr.residuals() is exactly 0 and both are
    0 / 0, NaN (explained-saturated in rill-tests/lm/test_10.R).

    With weights every sum of squares is weighted, and the mean too; the rows of weight 0 are left out by the caller."""
    if not all(map(math.isfinite, fitted)) or not all(map(math.isfinite, resid)):
        raise NotSupported("summary() of a fit with values beyond double precision")
    ess, a = _exact_squares(fitted, intercept, weights)
    rss, b = _exact_squares(resid, False, weights)
    ess, rss = ess * b, rss * a  # over the common denominator a b
    tss = ess + rss
    return (_nearest(ess, tss),
            _nearest(tss * df - rss * (len(resid) - intercept), tss * df),
            _nearest(ess * df, rss * (rank - intercept)))


def summary_lm(sess, obj, call=None):
    """summary.lm: the residuals, the coefficient table, sigma, R-squared and the F statistic, as a list of class
    "summary.lm"."""
    qrl = _get(obj, "qr")
    n, p = (_get(qrl, "qr").attrs["dim"].data)
    rank = _get(obj, "rank").data[0]
    pivot = _get(qrl, "pivot").data
    qd = _get(qrl, "qr").data
    R = lambda i, j: qd[j * n + i]
    coefs = _get(obj, "coefficients")
    names = coefs.attrs["names"].data
    resid = _get(obj, "residuals")
    fit = _get(obj, "fitted.values")
    terms = _get(obj, "terms")
    intercept = terms.attrs["intercept"].data[0]
    rdf = n - rank
    weights = _get(obj, "weights")
    weighted = weights is not NULL
    shown = resid
    # (the rows are more than the decomposition's n where some have weight 0)
    with mem.reserve(0, "double", (rank * rank + 6 * p + 2 * n + 6 * len(resid.data), "double")):
        if weighted:
            # (R's help page of summary.lm: the residuals are the weighted ones, times the square roots of the weights)
            if not all(map(math.isfinite, resid.data)):
                raise NotSupported("summary() of a weighted fit with values beyond double precision")
            shown = RVector("double", [math.sqrt(w) * e for w, e in zip(weights.data, resid.data)], resid.attrs)
            rss = _ld_sum(w * (e * e) for w, e in zip(weights.data, resid.data))
        else:
            rss = _ld_sum(e * e for e in resid.data)
        resvar = rss / rdf if rdf else math.nan
        # ((R'R)^-1 from R's inverse, in the pivoted order)
        Rinv = [[0.0] * rank for _ in range(rank)]
        for j in range(rank):
            Rinv[j][j] = 1.0 / R(j, j)
            for i in range(j - 1, -1, -1):
                s = 0.0
                for k in range(i + 1, j + 1):
                    s += R(i, k) * Rinv[k][j]
                Rinv[i][j] = -s / R(i, i)
        cov = [[sum(Rinv[i][k] * Rinv[j][k] for k in range(max(i, j), rank)) for j in range(rank)] for i in range(rank)]
        rows, est, se, tv, pv = [], [], [], [], []
        for pos in range(rank):
            col = pivot[pos] - 1
            b = coefs.data[col]
            s = math.sqrt(cov[pos][pos] * resvar) if rdf else math.nan
            t = _div(b, s) if s == s else math.nan
            rows.append(names[col]); est.append(b); se.append(s); tv.append(t)
            pv.append(_tail(sess, "t", t, rdf) if rdf and t == t else math.nan)
        f = fit.data
        numdf = rank - (1 if intercept else 0)
        # (without predictors both R squared are 0 and there is no F: lm/test_4.R, alone-r2)
        if not numdf:
            r2, adj, fstat = 0.0, 0.0, None
        elif weighted:
            used = [i for i, w in enumerate(weights.data) if w]
            r2, adj, fstat = _explained([f[i] for i in used], [resid.data[i] for i in used], rank, rdf,
                                        1 if intercept else 0, [weights.data[i] for i in used])
        else:
            r2, adj, fstat = _explained(f, resid.data, rank, rdf, 1 if intercept else 0)
        if rdf:
            from .stats import _var
            from .summary import _mean
            # (no weights, rank or intercept in it, and no warning when both sides are 0 or Inf, or for a single value, whose
            # variance is NA: rill-tests/lm/test_5.R)
            centre, spread = _mean(lambda: iter(f), len(f)), _var(f, False)
            if spread is not None and resvar < PERFECT_FIT * (centre * centre + spread):
                sess.warn("essentially perfect fit: summary may be unreliable", method_call(call, "summary.lm"))
    k = len(rows)
    table = RVector("double", est + se + tv + pv, {
        "dim": RVector("integer", [k, 4]),
        "dimnames": RList([RVector("character", rows),
                           RVector("character", ["Estimate", "Std. Error", "t value", "Pr(>|t|)"])])})
    aliased = RVector("logical", [c is None for c in coefs.data], {"names": RVector("character", names)})
    pairs = [("call", _get(obj, "call")), ("terms", terms)] + ([("weights", weights)] if weighted else []) + [
             ("residuals", shown), ("coefficients", table), ("aliased", aliased),
             ("sigma", RVector("double", [math.sqrt(resvar)])),
             ("df", RVector("integer", [rank, rdf, p])),
             ("r.squared", RVector("double", [r2])), ("adj.r.squared", RVector("double", [adj]))]
    if fstat is not None:
        pairs.append(("fstatistic", RVector("double", [fstat, float(numdf), float(rdf)],
                                            {"names": RVector("character", ["value", "numdf", "dendf"])})))
    kept_names = RVector("character", rows)
    pairs.append(("cov.unscaled", RVector("double", [cov[i][j] for j in range(rank) for i in range(rank)],
                                          {"dim": RVector("integer", [rank, rank]),
                                           "dimnames": RList([kept_names, kept_names])})))
    na = _get(obj, "na.action")
    if na is not NULL:
        pairs.append(("na.action", na))
    return _named_list(pairs, ("summary.lm",))


def _formatC(x, d):
    """formatC(x, digits = d): "%.{d}g", right-justified to at least d + 1 characters (R 4.5.3: " 1110")."""
    if x != x or x in (math.inf, -math.inf):
        return ("NaN" if x != x else "Inf" if x > 0 else "-Inf").rjust(d + 1)
    return ("%.*g" % (d, x)).rjust(d + 1)


def print_args(args, marks):
    """print()'s arguments x and digits for a summary.lm, and its signif.stars = and signif.legend =, checked; concise =,
    which R's help page doesn't have, changes nothing (lm/test_13.R).  Any other value or argument is refused."""
    x = next(a for name, a in args if name == "x")
    if not isinstance(x, RList) or list(_class_of(x)) != ["summary.lm"]:
        raise NotSupported("print(%s =) of this kind of value" % next(iter(marks)))
    left = [(name, a) for name, a in args if name not in marks]
    for name, _ in left:
        if name not in ("x", "digits"):
            raise NotSupported("print(%s =) of a summary of lm()" % name)
    for name, a in marks.items():
        if name != "concise" and not (isinstance(a, RVector) and a.type == "logical" and not a.attrs
                                      and len(a.data) == 1 and a.data[0] is not None):
            raise NotSupported("print(%s =) that isn't TRUE or FALSE" % name)
    return left, marks


def print_marked(sess, v, digits, marks):
    """print() of a summary.lm with print_args()'s marks."""
    from .s3 import refuse_basic
    if sess.has_shown("print") or sess.has_shown("format"):
        refuse_basic(sess, "print", v)
    print_summary_lm(sess, v, digits, *(marks[k].data[0] if k in marks else None for k in ("signif.stars", "signif.legend")))


def print_summary_lm(sess, v, digits=None, stars=None, legend=None):
    """print.summary.lm, digits = max(3, digits - 3) by default, the stars as options(show.signif.stars) unless given and
    their legend unless legend is False."""
    from . import coefmat
    from .stats import _quantiles, signif_digits, zapsmall
    write = sess.write_out
    d = max(3, sess.options["digits"] - 3) if digits is None else digits
    scipen = sess.options["scipen"]
    opts = fmt.Options(d, scipen, sess.options["width"])
    write("\nCall:\n" + fmt.deparse(_get(v, "call")) + "\n\n")
    resid = _get(v, "residuals")
    rank, rdf, p = _get(v, "df").data
    # (equal weights are not named: lm/test_12.R, lm12-equal-weights)
    weights = _get(v, "weights")
    write("Residuals:\n" if weights is NULL or min(weights.data) == max(weights.data) else "Weighted Residuals:\n")
    # (5 or fewer residual degrees of freedom show every residual, 6 their quartiles: rill-tests/lm/test_3.R, lm-rdf-*)
    if rdf > 5:
        q = _quantiles(sess, list(resid.data), [0.0, 0.25, 0.5, 0.75, 1.0], False, 7, None)
        q = zapsmall(q, d + 1)
        fmt._print_named(fmt.format_real(q, d, scipen), ["Min", "1Q", "Median", "3Q", "Max"], write, opts)
    elif rdf > 0:
        fmt._print_named(fmt.format_real(resid.data, d, scipen), resid.attrs["names"].data, write, opts)
    else:
        write("ALL %d residuals are 0: no residual degrees of freedom!\n" % p)
    aliased = _get(v, "aliased").data
    nsing = sum(1 for a in aliased if a)
    table = _get(v, "coefficients")
    if nsing:
        write("\nCoefficients: (%d not defined because of singularities)\n" % nsing)
        # (the full table, an aliased coefficient's row NA, in the coefficients' order)
        k = table.attrs["dim"].data[0]
        rows = table.attrs["dimnames"].data[0].data
        allnames = _get(v, "aliased").attrs["names"].data
        cols = [table.data[j * k:(j + 1) * k] for j in range(4)]
        full = [[None] * len(allnames) for _ in range(4)]
        for i, nm in enumerate(allnames):
            if nm in rows:
                r = rows.index(nm)
                for j in range(4):
                    full[j][i] = cols[j][r]
        table = RVector("double", [e for c in full for e in c], {
            "dim": RVector("integer", [len(allnames), 4]),
            "dimnames": RList([RVector("character", allnames), table.attrs["dimnames"].data[1]])})
    else:
        write("\nCoefficients:\n")
    coefmat.print_coefmat(sess, Lang(sym("printCoefmat"), []), [
        ("x", table), ("digits", RVector("double", [float(d)])),
        ("signif.stars", RVector("logical", [bool(sess.options["show.signif.stars"]) if stars is None else stars])),
        ("signif.legend", RVector("logical", [legend is not False])), ("na.print", RVector("character", ["NA"]))])
    sigma = _get(v, "sigma").data[0]
    # (rounded to the summary's digits, then shown with options(digits): rill-tests/lm/test_3.R, lm-sigma-digits)
    write("\nResidual standard error: %s on %d degrees of freedom\n"
          % (fmt.format_real([signif_digits(sigma, d)], sess.options["digits"], scipen)[0], rdf))
    na = _get(v, "na.action")
    deleted = 0 if na is NULL else len(na.data)
    if deleted:
        write("  (%d observation%s deleted due to missingness)\n" % (deleted, "" if deleted == 1 else "s"))
    fs = _get(v, "fstatistic")
    if fs is not NULL:
        r2, adj = _get(v, "r.squared").data[0], _get(v, "adj.r.squared").data[0]
        # (the F test's p-value, computed for the print as R does, not kept in the summary)
        fv, numdf, dendf = fs.data
        pf = _tail(sess, "F", fv, numdf, dendf) if fv == fv else math.nan
        write("Multiple R-squared:  %s,\tAdjusted R-squared:  %s \nF-statistic: %s on %d and %d DF,  p-value: %s\n"
              % (_formatC(r2, d), _formatC(adj, d), _formatC(fs.data[0], d), fs.data[1], fs.data[2],
                 "NA" if pf != pf else coefmat._p_strings(sess, [pf], d, coefmat.DOUBLE_EPS, "", scipen, ".")[0].strip()))
    write("\n")


ENTRIES = {"lm": lm}
