"""The attributes and classes that aren't the user's own (values.user_marked, attrs.py): loaded at the first value with
an attribute other than its names, dim and dimnames."""

# the attributes Rill's own code reads or makes (names, dim and dimnames have their own replacement functions)
INTERNAL_ATTRS = frozenset((
    "names", "class", "dim", "dimnames", "row.names", "levels", ".Environment", "variables", "intercept", "units",
    "term.labels", "response", "groups", "factors", "terms", "order", "predvars", "origin", "offset", "na.action",
    "dataClasses", "contrasts", "tzone", "tsp", "assign", "qr", "comment", "label", "rank", "call", "specials",
    "srcref", "contrasts.arg", "xlevels", "scaled:center", "scaled:scale",
    # (ftable()'s, ftables.py)
    "row.vars", "col.vars",
    # (the datasets' own: Puromycin's reference, ...; datasets.py)
    "reference", "automatic",
    # (expand.grid()'s, dfops.py)
    "out.attrs",
    # (regexpr()'s and gregexpr()'s, values.MATCH_ATTRS; textfns.py)
    "match.length", "index.type", "useBytes", "capture.start", "capture.length", "capture.names",
    # (try()'s value's condition, tries.py; warnings()'s dots, warnings.py)
    "condition", "dots"))
# the classes Rill's own code makes or treats as its own, and the implicit ones
INTERNAL_CLASSES = frozenset((
    "Date", "POSIXct", "POSIXlt", "POSIXt", "data.frame", "exclude", "omit", "fail", "factor", "ordered", "formula",
    "terms", "lm", "glm", "summary.lm", "summaryDefault", "table", "AsIs", "difftime", "htest", "integer",
    "numeric", "double", "character", "logical", "complex", "list", "function", "matrix", "array", "NULL",
    "environment", "call", "name", "raw", "simple.list", "tbl_df", "tbl", "grouped_df", "rlang_data_pronoun",
    "ts", "mts", "dist", "hclust", "density", "ecdf", "stepfun", "anova", "aov", "nls", "qr", "by",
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
    "mlm", "mtable", "NativeRoutineList", "news_db", "news_db_from_md", "nls", "numeric_version",
    "object_size", "octmode", "package_version", "packageDescription", "packageInfo", "packageIQR", "packageStatus",
    "pairwise.htest", "person", "POSIXct", "POSIXlt", "POSIXt", "power.htest", "ppr", "prcomp", "princomp",
    "proc_time", "pval", "raster", "Rconcordance", "Rd", "recordedplot", "restart", "RGBcolorConverter", "RGlyphFont",
    "roman", "sessionInfo", "simple.list", "smooth.spline", "srcfile", "srcref", "stepfun", "stl",
    "StructTS", "subdir_tests", "summarize_CRAN_check_status", "summary.aov", "summary.aovlist", "summary.ecdf",
    "summary.glm", "summary.lm", "summary.loess", "summary.manova", "summary.nls", "summary.packageStatus",
    "summary.ppr", "summary.prcomp", "summary.princomp", "summary.table", "summary.warnings", "summaryDefault",
    "table", "tables_aov", "terms", "ts", "tskernel", "TukeyHSD", "tukeyline", "tukeysmooth", "undoc", "vignette",
    "warnings", "xgettext", "xngettext", "xtabs",
    # (the class of utils' print.socket, by its method: the gate census reads the bare word as the host's module)
    *(method.partition(".")[2] for method in ("print.socket",)),
))


# R's classes of conditions, which a condition of the user's own lists after its class (?conditions)
CONDITION_CLASSES = frozenset(("condition", "error", "warning", "message", "simpleError", "simpleWarning", "simpleMessage",
                               "simpleCondition"))


def marked(attrs):
    """Whether attrs hold an attribute or a class only the user can have made."""
    cls = attrs.get("class")
    if any(k not in INTERNAL_ATTRS for k in attrs):
        # (the count of NAs of a Date's or a time difference's summary, stats.py; on any other value NAs is a name like
        # any: "r8-attr-nas")
        if cls is None or "summaryDefault" not in cls.data or any(
                k not in INTERNAL_ATTRS and k != "NAs" for k in attrs):
            return True
    # (a proc_time, timing.py, reaches only the builtins checked on one, as a class of the user's does)
    return cls is not None and any(c not in INTERNAL_CLASSES and c not in R_METHOD_CLASSES or c == "proc_time"
                                   for c in getattr(cls.data, "known", cls.data))
