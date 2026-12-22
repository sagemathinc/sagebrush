"""Rill's values (design/rill.md §4): R's vectors, NULL, symbols and calls.

A1.1 holds what the parser and the first evaluator need: atomic vectors
(logical, integer, double, complex, character) with attributes, NULL,
symbols, calls and the empty argument.  A1.2 adds coercion and the rest of
R's vector semantics here, and §8.3's ownership rule lives in this module
only, so every transition can be audited in one place.

NA is None in a vector's data, in every type; a double's NaN is a float
NaN, distinct from NA, as in R.  A complex element with one part missing (R
4.5.3: complex(real = NA, imaginary = 1), as.complex(NA) whose imaginary part
is 0) is a PartNA, a complex whose missing part is NaN and named in .na (not a
NaN payload, which the runtime doesn't keep in every state); with both parts
missing it is None, R's NA_complex_.  cplx_parts() gives the parts with None
for a missing one, cplx_of() builds an element back.
"""

TYPES = ("logical", "integer", "double", "complex", "character")


class RNull:
    """R's NULL (one object)."""
    __slots__ = ()

    def __repr__(self):
        return "NULL"


NULL = RNull()


class RVector:
    """An atomic vector: its type, its elements (None is NA) and its attributes."""
    __slots__ = ("type", "data", "attrs")

    def __init__(self, type, data, attrs=None):
        self.type = type
        self.data = data
        self.attrs = attrs

    def __len__(self):
        return len(self.data)

    def __repr__(self):
        return "RVector(%s, %r)" % (self.type, self.data)


def has_class(v, name):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and name in cls.data


class RList:
    """A list (R's generic vector): its elements, each a value (an RVector, an RList or NULL), and its attributes
    (A3's lists: names only).  A class of its own, not an RVector type, so every builtin written for atomic
    vectors refuses a list instead of reading it as one."""
    __slots__ = ("data", "attrs")
    type = "list"

    def __init__(self, data, attrs=None):
        self.data = data
        self.attrs = attrs

    def __len__(self):
        return len(self.data)

    def __repr__(self):
        return "RList(%r)" % (self.data,)


def lgl(data, attrs=None):
    return RVector("logical", data, attrs)


def int_(data, attrs=None):
    return RVector("integer", data, attrs)


def dbl(data, attrs=None):
    return RVector("double", data, attrs)


def cplx(data, attrs=None):
    return RVector("complex", data, attrs)


def chr_(data, attrs=None):
    return RVector("character", data, attrs)


class Sym:
    """A symbol (R's "name"); one object per name."""
    __slots__ = ("name",)
    _table = {}

    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return "Sym(%s)" % self.name


def sym(name):
    s = Sym._table.get(name)
    if s is None:
        s = Sym._table[name] = Sym(name)
    return s


class Lang:
    """A call: its function (usually a symbol) and its arguments, each a
    (name or None, value) pair; attrs, a formula's or a terms object's attributes (formula.py), or None."""
    __slots__ = ("fn", "args", "attrs")

    def __init__(self, fn, args, attrs=None):
        self.fn = fn
        self.args = args
        self.attrs = attrs

    def __repr__(self):
        return "Lang(%r, %r)" % (self.fn, self.args)


class ShownCall(Lang):
    """A call a builtin makes to a function, evaluated as itself (fn, args) but named as R's own code makes it,
    shown: lapply's call of a function is FUN(X[[i]], ...) in an error's header and its frame FUN on the "Calls:"
    line (R 4.5.3, a black box: "Error in FUN(X[[i]], ...) : x", "Calls: lapply -> FUN")."""
    __slots__ = ("shown",)

    def __init__(self, fn, args, shown):
        Lang.__init__(self, fn, args)
        self.shown = shown


def written_args(call):
    """call's arguments as its caller wrote them, for a method's header: a call made with a closure's forwarded
    `...` keeps the `...` (R 4.5.3: f <- function(...) seq(...); f(1, 3, -1) is "Error in seq.default(...)"), the
    expanded promises never (#16660)."""
    shown = getattr(call, "shown", None) if isinstance(call, ShownCall) else None
    return (shown if shown is not None else call).args


def call(name, *args):
    return Lang(sym(name), [(None, a) for a in args])


class REnv:
    """An R environment value. The global environment has no closure frame."""
    __slots__ = ("frame",)

    def __init__(self, frame=None):
        self.frame = frame

    def __repr__(self):
        return "R_GlobalEnv" if self.frame is None else "REnv"


GLOBAL_ENV = REnv()


class SpecialFrame:
    """The frame of base's environment or the empty environment (envs.py): no bindings of its own that Rill keeps,
    and never one code is evaluated in."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


BASE_ENV = REnv(SpecialFrame("base"))
EMPTY_ENV = REnv(SpecialFrame("R_EmptyEnv"))


class RClosure:
    """A user function and the lexical frame in which it was defined."""
    __slots__ = ("definition", "signature", "enclosing")
    type = "closure"

    def __init__(self, definition, signature, enclosing):
        self.definition = definition
        self.signature = signature
        self.enclosing = enclosing


class RBuiltin:
    """A reference to an implemented builtin, for use as a callback."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


class Missing:
    """The empty argument, as in x[, 1] or f(a = )."""
    __slots__ = ()

    def __repr__(self):
        return "MISSING"


MISSING = Missing()


class Formals:
    """A function's formal arguments: (name, default or MISSING) pairs.  The
    parser puts it first in a `function` call, as R's pairlist of formals."""
    __slots__ = ("items",)

    def __init__(self, items):
        self.items = items

    def __repr__(self):
        return "Formals(%r)" % (self.items,)


class Placeholder:
    """The pipe placeholder `_` (R 4.2), legal only as a named argument in a
    pipe's right-hand side; R shows it as "_" in its errors."""
    __slots__ = ("line", "col")

    def __init__(self, line, col):
        self.line = line
        self.col = col

    def __repr__(self):
        return "Placeholder"


# ---------------------------------------------------------------- a complex element's missing parts

class PartNA(complex):
    """A complex element one of whose parts R holds as NA: that part NaN here, and named in na ("r" or "i")."""
    __slots__ = ("na",)


def cplx_parts(z):
    """A complex element's two parts, None for a missing one (NA_complex_: both)."""
    if z is None:
        return None, None
    if type(z) is PartNA:
        return (None if z.na == "r" else z.real), (None if z.na == "i" else z.imag)
    return z.real, z.imag


def cplx_of(x, y):
    """The complex element of parts x and y, None for a missing one: None, R's NA_complex_, when both are."""
    if x is None or y is None:
        if x is None and y is None:
            return None
        z = PartNA(float("nan") if x is None else x, float("nan") if y is None else y)
        z.na = "r" if x is None else "i"
        return z
    return complex(x, y)


def cplx_na(z):
    """A complex element R prints, formats and coerces as NA: NA_complex_ or a part that is NA."""
    return z is None or type(z) is PartNA


# (plan80 family 4: attrs.py, which these let the evaluator check without loading it)
# the attributes Rill's own code reads or makes (names, dim and dimnames have their own replacement functions)
INTERNAL_ATTRS = frozenset((
    "names", "class", "dim", "dimnames", "row.names", "levels", ".Environment", "variables", "intercept", "units",
    "term.labels", "response", "groups", "factors", "terms", "order", "predvars", "origin", "offset", "na.action",
    "dataClasses", "contrasts", "tzone", "tsp", "assign", "qr", "comment", "label", "rank", "call", "specials",
    "srcref", "contrasts.arg", "xlevels", "scaled:center", "scaled:scale",
    # (the datasets' own: Puromycin's reference, ...; datasets.py)
    "reference", "automatic",
    # (try()'s value's condition, tries.py; warnings()'s dots, warnings.py)
    "condition", "dots"))
# the classes Rill's own code makes or treats as its own, and the implicit ones
INTERNAL_CLASSES = frozenset((
    "Date", "POSIXct", "POSIXlt", "POSIXt", "data.frame", "exclude", "omit", "fail", "factor", "ordered", "formula",
    "terms", "lm", "glm", "summary.lm", "summaryDefault", "table", "AsIs", "difftime", "noquote", "htest", "integer",
    "numeric", "double", "character", "logical", "complex", "list", "function", "matrix", "array", "NULL",
    "environment", "call", "name", "raw", "simple.list", "tbl_df", "tbl", "grouped_df", "rlang_data_pronoun",
    "ts", "mts", "dist", "hclust", "density", "ecdf", "stepfun", "anova", "aov", "nls", "qr", "rle", "by",
    "packageVersion", "numeric_version", "Rcpp", "S4", "expression", "dataframe", "listof", "warning", "error",
    "condition", "simpleError", "simpleWarning", "simpleCondition", "simpleMessage", "message", "try-error",
    # (connections, conns.py: each is c(kind, "connection"); the kinds R's ?connections documents)
    "connection", "terminal", "file", "url", "gzfile", "bzfile", "xzfile", "unz", "pipe", "fifo", "gzcon",
    "textConnection", "rawConnection",
    # (hist()'s value)
    "histogram"))


# the classes with a method, in R 4.5.3's default namespaces, for a generic a user-marked value may reach (print,
# format, toString, length, names, $, [[, is.numeric, summary): the class names the oracle lists (getNamespaceInfo's
# S3methods and the generic.class functions of base, stats, utils, graphics, grDevices, methods, datasets and
# tools).  A value of one is R's (Sys.getenv()'s Dlist), and setting one is refused (hexmode prints as R's method
# would, which Rill doesn't yet)
R_METHOD_CLASSES = frozenset((
    "acf", "activeConcordance", "anova", "aov", "aovlist", "ar", "Arima", "arima0", "AsIs", "aspell",
    "aspell_inspect_context", "bibentry", "Bibtex", "browseVignettes", "by", "changedFiles", "check_bogus_return",
    "check_code_usage_in_package", "check_compiled_code", "check_demo_index", "check_depdef", "check_details",
    "check_details_changes", "check_doi_db", "check_dotInternal", "check_make_vars", "check_nonAPI_calls",
    "check_package_code_assign_to_globalenv", "check_package_code_attach", "check_package_code_data_into_globalenv",
    "check_package_code_startup_functions", "check_package_code_syntax", "check_package_code_unload_functions",
    "check_package_compact_datasets", "check_package_CRAN_incoming", "check_package_datalist",
    "check_package_datasets", "check_package_depends", "check_package_description",
    "check_package_description_encoding", "check_package_description2", "check_package_license",
    "check_packages_in_dir", "check_packages_used", "check_po_files", "check_pragmas", "check_Rd_line_widths",
    "check_Rd_metadata", "check_Rd_xrefs", "check_RegSym_calls", "check_S3_methods_needing_delayed_registration",
    "check_so_symbols", "check_T_and_F", "check_url_db", "check_vignette_index", "checkDocFiles", "checkDocStyle",
    "checkFF", "checkRd", "checkRdContents", "checkReplaceFuns", "checkS3methods", "checkTnF", "checkVignettes",
    "citation", "codoc", "codocClasses", "codocData", "colorConverter", "compactPDF", "condition", "connection",
    "CRAN_package_reverse_dependencies_and_views", "data.frame", "Date", "default", "dendrogram", "density",
    "difftime", "dist", "Dlist", "DLLInfo", "DLLInfoList", "DLLRegisteredRoutines", "dummy_coef", "dummy_coef_list",
    "ecdf", "eigen", "factanal", "factor", "family", "fileSnapshot", "findLineNumResult", "formula", "ftable",
    "function", "getAnywhere", "glm", "hashtab", "hclust", "help_files_with_topic", "hexmode", "HoltWinters",
    "hsearch", "hsearch_db", "htest", "infl", "info", "integrate", "isoreg", "kmeans", "Latex", "LaTeX", "libraryIQR",
    "listof", "lm", "loadings", "loess", "logLik", "ls_str", "manova", "matrix", "medpolish", "MethodsFunction",
    "mlm", "mtable", "NativeRoutineList", "news_db", "news_db_from_md", "nls", "noquote", "numeric_version",
    "object_size", "octmode", "package_version", "packageDescription", "packageInfo", "packageIQR", "packageStatus",
    "pairwise.htest", "person", "POSIXct", "POSIXlt", "POSIXt", "power.htest", "ppr", "prcomp", "princomp",
    "proc_time", "pval", "raster", "Rconcordance", "Rd", "recordedplot", "restart", "RGBcolorConverter", "RGlyphFont",
    "rle", "roman", "sessionInfo", "simple.list", "smooth.spline", "srcfile", "srcref", "stepfun", "stl",
    "StructTS", "subdir_tests", "summarize_CRAN_check_status", "summary.aov", "summary.aovlist", "summary.ecdf",
    "summary.glm", "summary.lm", "summary.loess", "summary.manova", "summary.nls", "summary.packageStatus",
    "summary.ppr", "summary.prcomp", "summary.princomp", "summary.table", "summary.warnings", "summaryDefault",
    "table", "tables_aov", "terms", "ts", "tskernel", "TukeyHSD", "tukeyline", "tukeysmooth", "undoc", "vignette",
    "warnings", "xgettext", "xngettext", "xtabs",
))


def user_marked(v):
    """Whether v carries an attribute or a class only the user can have made."""
    attrs = getattr(v, "attrs", None)
    if not attrs or not isinstance(v, (RVector, RList)):
        return False
    if any(k not in INTERNAL_ATTRS for k in attrs):
        return True
    cls = attrs.get("class")
    return cls is not None and any(c not in INTERNAL_CLASSES and c not in R_METHOD_CLASSES for c in cls.data)
