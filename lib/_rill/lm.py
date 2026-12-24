"""Linear models (design/rill.md A3): lm(), its print and summary, as R 4.5.3 prints them for the models its
corpus fits (rill-tests/stats/); imported at the first call (rill-more).

The fit is lib/_rill/qr.py's Householder QR with R's limited pivoting (rank, pivot and the NA coefficients of
aliased columns as R reports them).  The design matrix is built here for the models whose terms are numeric
variables (main effects, an intercept or not); factors, interactions and transformed terms wait for
model.frame and model.matrix, and are refused.  Rows with a missing value in any variable are dropped, as R's
default na.action (na.omit) drops them.

An lm object is a list as R's: coefficients, residuals, effects, rank, fitted.values, assign, qr (a "qr" list:
the decomposition, qraux, pivot, tol, rank), df.residual, call and terms, class "lm".
"""

import itertools
import math

from . import fmt, mem
from .eval import PLAIN, NotSupported, RError, method_call
from .qr import coef, decompose, qty, residuals
from .values import MISSING, NULL, Lang, RList, RVector, Sym, sym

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


def _check_lookup(sess, formula, terms, data):
    """R looks a variable data hasn't up in the formula's environment: refused where that isn't where Rill looks
    (the caller's): a formula made inside a function or with() (make <- function() { x <- 1:4; y ~ x }; lm(make())
    fits make()'s x, not the caller's), or lm() called inside one with a formula made at top level."""
    from .formula import GLOBAL_ENV
    names = set(data.attrs["names"].data) if data is not None else set()
    exprs = [e for _, e in terms.attrs["variables"].args]
    if all(isinstance(e, Sym) and e.name in names for e in exprs):
        return
    if formula.attrs.get(".Environment", GLOBAL_ENV) is not GLOBAL_ENV:
        raise NotSupported("lm() of a formula made in another environment, with variables data doesn't have")
    if sess.frame is not None or sess.scopes:
        raise NotSupported("lm() inside a function or with(), with variables data doesn't have")


def _has_dot(e):
    if isinstance(e, Sym):
        return e.name == "."
    return isinstance(e, Lang) and any(_has_dot(a) for _, a in e.args)


def _design(sess, terms, data, call):
    """The model's variables, checked, and the design's size: (values, exprs, labels, attrs, n, p); _build makes
    (y, the columns of X, their names, assign, the row names) after dropping incomplete rows."""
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


def _build(values, exprs, labels, attrs, data, n, p, call):
    # (row names: the data frame's when the variables have its rows, else the response's names, else 1..n)
    yn = values[0].attrs.get("names") if values[0].attrs else None
    if data is not None and len(data.attrs["row.names"].data) == n:
        rows = [str(r) for r in data.attrs["row.names"].data]
    elif data is None and yn is not None:
        rows = list(yn.data)
    else:
        rows = [str(i + 1) for i in range(n)]
    keep = [i for i in range(n) if all(v.data[i] is not None and v.data[i] == v.data[i] for v in values)]
    if len(keep) < p:
        raise NotSupported("lm() with more coefficients than complete observations")
    cols = [[float(v.data[i]) for i in keep] for v in values]
    names = [fmt.deparse(e) for e in exprs]
    # (R 4.5.3's lm.fit refuses an infinite value, the design's before the response's)
    for which, cs in (("x", [cols[names.index(label)] for label in labels]), ("y", [cols[0]])):
        if any(math.isinf(a) for c in cs for a in c):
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
    return cols[0], X, xnames, assign, [rows[i] for i in keep], [(i + 1, rows[i]) for i in dropped], frame


def _model_frame(frame, rows, terms):
    """The model frame: a data frame of the variables over the rows used, with the terms as an attribute."""
    from .frames import make_df
    auto = all(r == str(k + 1) for k, r in enumerate(rows))
    rn = RVector("integer", list(range(1, len(rows) + 1))) if auto else RVector("character", rows)
    df = make_df([v for _, v in frame], [nm for nm, _ in frame], rn)
    df.attrs["terms"] = terms
    return df


# ---------------------------------------------------------------- lm()

def lm(sess, call, args):
    formula = data = None
    for name, v in args:
        if name == "formula":
            formula = v
        elif name == "data":
            data = v
        else:
            raise NotSupported("lm(%s =)" % name if name else "lm() with more arguments")
    from .formula import is_formula, terms_formula
    if not is_formula(formula):
        raise NotSupported("lm() of something other than a formula")
    if _has_dot(formula):
        raise NotSupported("lm() with '.' in the formula")
    if data is not None and not (isinstance(data, RList) and "data.frame" in _class_of(data)):
        raise NotSupported("lm(data =) other than a data frame")
    from .stats import refuse_own
    # (R asks for the names of the variables' frame: "r9-own-lm")
    refuse_own(sess, ["names.default", "names.data.frame"], "lm()")
    terms = terms_formula(formula, False, call)
    _check_lookup(sess, formula, terms, data)
    values, exprs, labels, attrs, nv, p = _design(sess, terms, data, call)
    # (the whole peak, reserved before the design is built: the variables' complete-case copies, the design, the
    # QR's working copy and its reflections, and the fit's vectors)
    with mem.reserve(0, "double", ((len(values) + 4 * (p + 2)) * nv, "double")):
        return _fit(sess, call, args, terms, data, values, exprs, labels, attrs, nv, p)


def _fit(sess, call, args, terms, data, values, exprs, labels, attrs, nv, p):
    y, X, xnames, assign, rows, dropped, frame = _build(values, exprs, labels, attrs, data, nv, p, call)
    n = len(y)
    if n == 0:
        raise RError("0 (non-NA) cases", PLAIN)
    q = decompose(X, n)
    eff = qty(q, y)
    b = coef(q, eff)
    # (coefficients back in the columns' order; an aliased column's is NA)
    coefs = [None] * p
    for pos, col in enumerate(q.pivot):
        coefs[col - 1] = b[pos]
    resid = residuals(q, eff)
    # (the fit as R's lm.fit makes it: the response minus the residuals, not Q times the effects)
    fit = [a - r for a, r in zip(y, resid)]
    rn = RVector("character", rows)
    effnames = [xnames[c - 1] for c in q.pivot[:q.rank]] + [""] * (n - q.rank)
    qr_list = _named_list([
        ("qr", RVector("double", [e for c in q.cols for e in c],
                       {"dim": RVector("integer", [n, p]),
                        "dimnames": RList([rn, RVector("character", [xnames[c - 1] for c in q.pivot])])})),
        ("qraux", RVector("double", q.qraux)), ("pivot", RVector("integer", q.pivot)),
        # (lm()'s documented default tol, in R's help page of lm.fit)
        ("tol", RVector("double", [1e-7])), ("rank", RVector("integer", [q.rank]))], ("qr",))
    # (the call as match.call stores it: every argument named, in the formals' order)
    given = {name: e for (name, _), (_, e) in zip(args, call.args)}
    matched = Lang(sym("lm"), [(f, given[f]) for f in LM_FORMALS if f in given])
    return _named_list([
        ("coefficients", RVector("double", coefs, {"names": RVector("character", xnames)})),
        ("residuals", RVector("double", resid, {"names": rn})),
        ("effects", RVector("double", eff, {"names": RVector("character", effnames)})),
        ("rank", RVector("integer", [q.rank])),
        ("fitted.values", RVector("double", fit, {"names": rn})),
        ("assign", RVector("integer", assign)),
        ("qr", qr_list),
        ("df.residual", RVector("integer", [n - q.rank]))] + ([
        # (the rows na.omit dropped, as R's lm keeps them)
        ("na.action", RVector("integer", [i for i, _ in dropped], {"names": RVector("character", [r for _, r in dropped]),
                                                                   "class": _chr("omit")}))] if dropped else []) + [
        ("xlevels", RList([], {"names": RVector("character", [])})),
        ("call", matched),
        ("terms", terms),
        ("model", _model_frame(frame, rows, terms))], ("lm",))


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
# below this a double has fewer than 35 bits, too few for the digits that are printed of a quotient
FEW_BITS = 2.0 ** -1040


def _exact_squares(v, centered):
    """The sum of the squares of v's finite values, about their mean if centered, as integers (numerator, denominator).
    With D the largest of their denominators and a = D v whole numbers, it is (n sum a^2 - (sum a)^2) / (n D^2)."""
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


def _explained(fitted, resid, rank, df, intercept):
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
    0 / 0, NaN (explained-saturated in rill-tests/lm/test_10.R)."""
    if not all(map(math.isfinite, fitted)) or not all(map(math.isfinite, resid)):
        raise NotSupported("summary() of a fit with values beyond double precision")
    ess, a = _exact_squares(fitted, intercept)
    rss, b = _exact_squares(resid, False)
    ess, rss = ess * b, rss * a  # over the common denominator a b
    tss = ess + rss
    return (_nearest(ess, tss),
            _nearest(tss * df - rss * (len(resid) - intercept), tss * df),
            _nearest(ess * df, rss * (rank - intercept)))


def _correlations(cov, resvar, inverse):
    """The correlations of cov, by columns: each covariance over the product of the two deviations.  Where these lie
    beyond the doubles' range the residuals' variance counts too: the plain formula, each covariance times that variance
    over the product of the two standard errors, gives R's zeros, -Inf and NaN ("r8-lm-scales"); a number so small that
    it has lost digits is refused, as its last bits show in the quotient, and so is a covariance that rounding alone
    makes 0 or not, over a product of 0.  inverse: R's inverse, cov's root."""
    n = range(len(cov))
    dev = [math.sqrt(cov[i][i]) for i in n]
    scaled = [[c * resvar for c in row] for row in cov]
    se = [math.sqrt(scaled[i][i]) for i in n]

    def parts():
        return (abs(e) for i in n for j in n for e in (cov[i][j], scaled[i][j], se[i] * se[j]))
    if resvar and all(e == 0 or FEW_BITS <= e < math.inf for e in parts()) and all(dev) and all(se):
        return [1.0 if i == j else cov[i][j] / (dev[i] * dev[j]) for j in n for i in n]
    if not resvar:
        # (a perfect fit's: rounding alone leaves its residuals 0)
        if all(e == 0 or FEW_BITS <= abs(e) < math.inf for row in cov for e in row) and all(dev):
            return [1.0 if i == j else cov[i][j] / (dev[i] * dev[j]) for j in n for i in n]
        raise NotSupported("the correlations of a perfect fit with predictors of this size")
    # (with one variance past the range and another below it, the inverse's own steps decide between 0 and NaN)
    ends = [scaled[i][i] for i in n]
    if any(0 < e < FEW_BITS for e in itertools.chain((resvar,), parts())) or 0 in ends and math.inf in ends:
        raise NotSupported("the correlations of coefficients at the limit of the numbers' range")
    # (the roots' rows, each to its own scale)
    sizes = [max(map(abs, row)) for row in inverse]
    units = [[e / size if size else 0.0 for e in row] for row, size in zip(inverse, sizes)]
    out = []
    for j in n:
        for i in n:
            c, p = scaled[i][j], se[i] * se[j]
            if not p and abs(sum(map(float.__mul__, units[i], units[j]))) < 1e-10:
                raise NotSupported("the correlation of these coefficients, 0 but for rounding")
            whole = c == c and p == p and abs(c) < math.inf and 0 < p < math.inf
            out.append(1.0 if i == j and whole else c / p if p else math.nan if c == 0 or c != c else
                       math.copysign(math.inf, c))
    return out


def summary_lm(sess, obj, call=None, symbolic=None):
    """summary.lm: the residuals, the coefficient table, sigma, R-squared and the F statistic, as a list of class
    "summary.lm".  symbolic: symbolic.cor's value where correlation = TRUE asks for the coefficients' correlations."""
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
    with mem.reserve(0, "double", (rank * rank * (2 if symbolic is None else 3) + 6 * p + 2 * n, "double")):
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
        r2, adj, fstat = _explained(f, resid.data, rank, rdf, 1 if intercept else 0) if numdf else (0.0, 0.0, None)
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
    pairs = [("call", _get(obj, "call")), ("terms", terms), ("residuals", resid), ("coefficients", table),
             ("aliased", aliased), ("sigma", RVector("double", [math.sqrt(resvar)])),
             ("df", RVector("integer", [rank, rdf, p])),
             ("r.squared", RVector("double", [r2])), ("adj.r.squared", RVector("double", [adj]))]
    if fstat is None:
        # (the two in the other order for a model without predictors: "cx1-lm-names")
        pairs[-2:] = reversed(pairs[-2:])
    else:
        pairs.append(("fstatistic", RVector("double", [fstat, float(numdf), float(rdf)],
                                            {"names": RVector("character", ["value", "numdf", "dendf"])})))
    kept_names = RVector("character", rows)
    pairs.append(("cov.unscaled", RVector("double", [cov[i][j] for j in range(rank) for i in range(rank)],
                                          {"dim": RVector("integer", [rank, rank]),
                                           "dimnames": RList([kept_names, kept_names])})))
    if symbolic is not None:
        # (help(summary.lm): the correlations that belong to cov.unscaled, each covariance over the product of the two
        # deviations: they are there for a perfect fit too, "s-lm-perfect-correlation".  NaN where there is no such
        # variance, "s2-lm-correlation-no-df", or it is 0 in any arithmetic: a response that is all 0,
        # "s2-lm-correlation-zero-response", or residuals whose squares are too small for a double,
        # "s6-lm-correlation-underflow".  Of another response, residuals of 0 are an accident of rounding, which R's
        # needn't share: "s2-lm-correlation-constant-response")
        none = not rdf or resvar == 0 and (any(resid.data) or not any(fit.data))
        # (R's inverse and the covariances, held still, then those times the variance, the roots' rows and the result)
        with mem.reserve(rank * rank, "double", (3 * rank * rank, "double")):
            cor = [math.nan] * (rank * rank) if none else _correlations(cov, resvar, Rinv)
        pairs.append(("correlation", RVector("double", cor, {"dim": RVector("integer", [rank, rank]),
                                                             "dimnames": RList([kept_names, kept_names])})))
        if symbolic is not NULL:
            # (NULL leaves no component: "r8-lm-symbolic")
            pairs.append(("symbolic.cor", symbolic))
    na = _get(obj, "na.action")
    if na is not NULL:
        pairs.append(("na.action", na))
    return _named_list(pairs, ("summary.lm",))


def _formatC(x, d):
    """formatC(x, digits = d): "%.{d}g", right-justified to at least d + 1 characters (R 4.5.3: " 1110")."""
    if x != x or x in (math.inf, -math.inf):
        return ("NaN" if x != x else "Inf" if x > 0 else "-Inf").rjust(d + 1)
    return ("%.*g" % (d, x)).rjust(d + 1)


def _digits_given(sess, a, stage):
    """digits = of print() for a linear model's summary as a number, read where the residuals' quartiles ("quartiles"),
    all of the residuals ("residuals") or, without any, the coefficients ("coefficients") are printed first: what isn't
    1 to 22 is an error there, after the output before it ("s5-lm-digits-errors", "s5-lm-digits-few")."""
    from .base import _digits_integer, _print_error
    from .stats import _is_data_frame, _own_arithmetic
    kind = a.type if isinstance(a, RVector) else "function" if a is not NULL else None
    empty = a is NULL or isinstance(a, (RVector, RList)) and not a.data
    if a is NULL and stage != "quartiles" or _is_factor(a) or _is_data_frame(a) and not empty or \
            isinstance(a, RVector) and _own_arithmetic(sess, a):
        raise NotSupported("print(digits =) of the summary() of a linear model, this value")
    if isinstance(a, RVector) and len(a.data) > 1 and kind not in ("character", "complex") and \
            1 <= (_digits_integer(a)[0] or 0) <= 22:
        # (R shows some of the numbers with one and some with the other, then ends in an error:
        # "s5-lm-digits-several-refused")
        raise NotSupported("print(digits =) of the summary() of a linear model, several numbers")
    if stage != "residuals":
        if empty and stage == "quartiles" and kind != "character" and (not isinstance(a, RList) or _is_data_frame(a)):
            raise RError("invalid 'digits'", PLAIN)
        if kind in ("character", "function"):
            raise RError("non-numeric argument to binary operator" if not _is_data_frame(a) else
                         "invalid 'type' (list) of argument", PLAIN)
        if kind == "complex":
            raise RError("invalid 'type' (complex) of argument", PLAIN)
    k, warning = _digits_integer(a)
    if warning:
        sess.warn(warning, PLAIN)
    if k is None or not 1 <= k <= 22:
        k = -2 ** 31 if k is None else k
        if stage == "coefficients":
            raise RError("invalid value %d for 'digits' argument" % k, PLAIN)
        raise _print_error("invalid printing digits %d" % k, PLAIN)
    return k if kind in ("character", "complex") else float(a.data[0])


def print_summary_lm(sess, v, digits=None):
    """print.summary.lm, digits = max(3, digits - 3) by default, with the stars as options(show.signif.stars).  digits:
    the value given, not checked yet.  A fraction of a digit counts where numbers are rounded, to the nearest as in
    signif(), and is cut off where they are shown ("s-lm-digits", "s5-lm-digits-fraction"); a class counts for nothing
    ("s5-lm-digits-class")."""
    from . import coefmat
    from .stats import _quantiles, _whole_places, refuse_own, signif_digits, zapsmall
    write = sess.write_out
    cor = _get(v, "correlation")
    related = cor is not NULL and len(cor.data) > 1
    symbolic = _get(v, "symbolic.cor")
    # (only a logical value asks for symbols, the others print the numbers: "r8-lm-symbolic")
    logical = isinstance(symbolic, RVector) and symbolic.type == "logical"
    if related and logical and symbolic.data == [True]:
        raise NotSupported("printing the summary() of a linear model with symbolic.cor = TRUE")
    scipen = sess.options["scipen"]
    resid = _get(v, "residuals")
    rank, rdf, p = _get(v, "df").data
    # (the quartiles of more than 5 residual degrees of freedom are quantile()'s, which sorts: "r8-own-lm-quartiles")
    refuse_own(sess, [*("%s.%s" % (g, k) for g in ("quantile", "sort") for k in ("numeric", "double") if rdf > 5),
                      "as.matrix.matrix", *(["print.noquote"] if cor is not NULL else [])],
               "print() of the summary() of a linear model")
    # (read before anything is written: what is refused here writes nothing)
    failed, exact = None, max(3, sess.options["digits"] - 3)
    if digits is not None:
        try:
            exact = _digits_given(sess, digits, "quartiles" if rdf > 5 else "residuals" if rdf > 0 else "coefficients")
        except RError as error:
            failed = error
    d = int(exact)
    opts = fmt.Options(d, scipen, sess.options["width"])
    write("\nCall:\n" + fmt.deparse(_get(v, "call")) + "\n\n")
    write("Residuals:\n")
    if failed and rdf > 0:
        raise failed
    # (5 or fewer residual degrees of freedom show every residual, 6 their quartiles: rill-tests/lm/test_3.R, lm-rdf-*)
    if rdf > 5:
        with mem.reserve(5, "double", (len(resid.data), "double")):
            q = _quantiles(sess, list(resid.data), [0.0, 0.25, 0.5, 0.75, 1.0], False, 7, None)
        q = zapsmall(q, _whole_places(q, exact) + 1)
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
    if failed:
        raise failed
    if digits is not None and isinstance(digits, RVector) and digits.type in ("character", "complex"):
        # (few residuals are printed with these, the coefficients aren't: "s5-lm-digits-few")
        raise RError("non-numeric argument to binary operator" if digits.type == "character" else
                     "invalid 'type' (complex) of argument", PLAIN)
    coefmat.print_coefmat(sess, Lang(sym("printCoefmat"), []), [
        ("x", table), ("digits", RVector("double", [float(exact)])),
        ("signif.stars", RVector("logical", [bool(sess.options["show.signif.stars"])])),
        ("na.print", RVector("character", ["NA"]))])
    sigma = _get(v, "sigma").data[0]
    # (rounded to the summary's digits, then shown with options(digits): rill-tests/lm/test_3.R, lm-sigma-digits)
    write("\nResidual standard error: %s on %d degrees of freedom\n"
          % (fmt.format_real([signif_digits(sigma, math.floor(exact + 0.5))], sess.options["digits"], scipen)[0], rdf))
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
        shown = "NA"
        if pf == pf:
            shown = coefmat._p_strings(sess, [pf], exact, coefmat.DOUBLE_EPS, "", scipen, ".")[0].strip()
        write("Multiple R-squared:  %s,\tAdjusted R-squared:  %s \nF-statistic: %s on %d and %d DF,  p-value: %s\n"
              % (_formatC(r2, d), _formatC(adj, d), _formatC(fs.data[0], d), fs.data[1], fs.data[2],
                 shown))
    write("\n")
    if related:
        if logical and symbolic.data != [False]:
            # (an error after the heading: "r8-lm-symbolic-errors")
            write("Correlation of Coefficients:\n")
            raise RError("missing value where TRUE/FALSE needed" if len(symbolic.data) < 2 else
                         "'length = %d' in coercion to 'logical(1)'" % len(symbolic.data), PLAIN)
        _print_correlation(sess, cor)


def _print_correlation(sess, cor):
    """The coefficients' correlations below the diagonal, with two decimals whatever the digits ("cx1-lm-correlation"),
    without the first row and the last column, which have none."""
    from .stats import round_digits
    n = cor.attrs["dim"].data[0]
    with mem.reserve(n * n, "character", (n * n, "character")):
        # (0.00 for -0.0025: the sign goes with the rounding, "cx1-lm-correlation-zero")
        strs = ["NaN" if e != e else "Inf" if e == math.inf else "-Inf" if e == -math.inf else
                "%.2f" % (round_digits(e, 2) + 0.0) for e in cor.data]
        # (one format for the matrix: a minus sign anywhere is a column in every number)
        w = max(map(len, strs))
        cells = [strs[j * n + i].rjust(w) if i > j else "" for j in range(n - 1) for i in range(1, n)]
        rows, cols = (d.data for d in cor.attrs["dimnames"].data)
        sess.write_out("Correlation of Coefficients:\n")
        from .base import print_value
        print_value(sess, RVector("character", cells, {
            "dim": RVector("integer", [n - 1, n - 1]),
            "dimnames": RList([RVector("character", list(rows[1:])), RVector("character", list(cols[:-1]))]),
            "class": RVector("character", ["noquote"])}))
    sess.write_out("\n")


ENTRIES = {"lm": lm}
