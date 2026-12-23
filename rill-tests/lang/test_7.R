# Rill corpus: deparse() of operators called with one operand and of if in a brace block, and the errors of parse(text =).
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- deparse-lone-operator-on-the-left
z <- function(v) cat(as.integer(v), "\n"); for (p in c("^", "$", "%%", "*", "+", "<", "&", "[", ":", "-", "[[", "~", "<-", "==", "%in%", "||", "@", "=")) z(vapply(c("*", "<", "==", "&", "|", "/", "^", "&&", "||", "%%", "~", ":", "%in%", ">", "-", "+", "!", "!=", "<=", "::", "=", "<-", "%/%", "@", "$"), function(o) substr(deparse(call(p, call(o, quote(b)), 2)), 1, 1) == "(", NA))
#-- deparse-lone-operator-on-the-right
z <- function(v) cat(as.integer(v), "\n"); for (p in c("^", "%%", "*", "+", "<", "&", ":", "-", "~", "%in%", "/", "[")) z(vapply(c("%in%", "/", "^", "%%", ":", "%/%", "%o%"), function(o) { s <- deparse(call(p, 2, call(o, quote(b)))); substr(s, nchar(s) - 1, nchar(s)) == "))" }, NA))
#-- deparse-lone-operator-negated
z <- function(v) cat(as.integer(v), "\n"); for (p in c("-", "+", "!", "~", "*", "<")) z(vapply(c("%in%", "/", "^", "%%", ":", "%/%", "%o%"), function(o) { s <- deparse(call(p, call(o, quote(b)))); substr(s, nchar(s) - 1, nchar(s)) == "))" }, NA))
#-- deparse-lone-operator-inside-a-left-operand
z <- function(v) cat(as.integer(v), "\n"); for (p in c("^", "%%", "*", "+", "<", "&")) for (u in c("^", "*", "+")) z(vapply(c("*", "<", "&", "/", "^", "%%", ":", "|"), function(o) nchar(deparse(call(p, call(u, 1, call(o, quote(b))), 2))), 1L))
#-- deparse-lone-operator-negated-in-a-left-operand
z <- function(v) cat(as.integer(v), "\n"); for (p in c("^", "%%", "*", "+", "<", "&", "~")) for (u in c("-", "!", "~")) z(vapply(c("*", "<", "&", "/", "^", "%%", ":", "%in%", "|"), function(o) nchar(deparse(call(p, call(u, call(o, quote(b))), 2))), 1L))
#-- deparse-lone-operator-text
identical(deparse(call("^", call("*", quote(b)), 2)), "(*b)^2"); identical(deparse(call("[", call("/", quote(b)), 2)), "(`/`(b))[2]"); identical(deparse(call("$", call("%in%", quote(b)), quote(a))), "(`%in%`(b))$a"); identical(deparse(as.call(list(call("*", quote(b)), 2))), "(*b)(2)"); identical(deparse(call("-", call("%in%", quote(b)))), "-(`%in%`(b))")
#-- parse-error-after-a-namespace
tryCatch(parse(text = "a:::"), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(parse(text = "a::\n"), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(parse(text = "a$"), error = function(e) cat(conditionMessage(e), "\n"))
#-- parse-error-pipe-binding
tryCatch(parse(text = "a => b"), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(parse(text = "x\na => b"), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(parse(text = "f(a => b)"), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(parse(text = "a =>"), error = function(e) cat(conditionMessage(e), "\n"))
#-- parse-error-long-line
for (n in c(100, 185, 188:194, 240)) { m <- tryCatch(parse(text = paste0(strrep("a", n), " b")), error = function(e) conditionMessage(e)); cat(n + 2, nchar(strsplit(m, "\n")[[1]]), "\n") }
#-- deparse-if-in-braces-1
k <- function(f) length(deparse(call("{", call(f, quote(if (a) b else c), 1, 1, 1)))); n <- vapply(c("!=", "$", "%%", "&", "&&", "*", "+", "-", "...elt", "...length", "...names", ".C", ".Call", ".Call.graphics", ".External", ".External.graphics", ".External2", ".Fortran", ".Primitive", ".cache_class", ".class2", ".isMethodsDispatchOn", ".primTrace", ".primUntrace", ".subset", ".subset2", "/", ":", "::", ":::", "<", "<=", "==", ">", ">=", "@", "Arg", "Conj", "Exec", "Im", "Mod", "Re", "Tailcall", "UseMethod", "^", "abs", "acos", "acosh", "all", "any", "anyNA", "as.call", "as.character", "as.complex", "as.double", "as.environment", "as.integer", "as.logical", "as.numeric", "as.raw", "asin", "asinh", "atan", "atanh", "attr", "attr<-", "attributes", "attributes<-", "baseenv", "break", "browser", "c", "call", "ceiling", "class", "class<-", "cos", "cosh", "cospi", "crossprod", "cummax", "cummin", "cumprod", "cumsum", "declare", "digamma", "dim", "dim<-", "dimnames", "dimnames<-", "emptyenv", "enc2native", "enc2utf8", "environment<-", "exp"), function(f) tryCatch(k(f), error = function(e) 0L), 1L); table(n); cat(seq_along(n)[n != 3], "\n")
#-- deparse-if-in-braces-2
k <- function(f) length(deparse(call("{", call(f, quote(if (a) b else c), 1, 1, 1)))); n <- vapply(c("expm1", "expression", "floor", "forceAndCall", "gamma", "gc.time", "globalenv", "interactive", "invisible", "is.array", "is.atomic", "is.call", "is.character", "is.complex", "is.double", "is.environment", "is.expression", "is.finite", "is.function", "is.infinite", "is.integer", "is.language", "is.list", "is.logical", "is.matrix", "is.na", "is.name", "is.nan", "is.null", "is.numeric", "is.object", "is.pairlist", "is.raw", "is.recursive", "is.single", "is.symbol", "isS4", "lazyLoadDBfetch", "length", "length<-", "levels<-", "lgamma", "list", "log", "log10", "log1p", "log2", "max", "min", "missing", "names", "names<-", "nargs", "next", "nzchar", "oldClass", "oldClass<-", "on.exit", "pos.to.env", "proc.time", "prod", "quote", "range", "rep", "retracemem", "return", "round", "seq.int", "seq_along", "seq_len", "sign", "signif", "sin", "sinh", "sinpi", "sqrt", "standardGeneric", "storage.mode<-", "substitute", "sum", "switch", "tan", "tanh", "tanpi", "tcrossprod", "tracemem", "trigamma", "trunc", "unCfillPOSIXlt", "unclass", "untracemem", "xtfrm", "|", "||", "~"), function(f) tryCatch(k(f), error = function(e) 0L), 1L); table(n); cat(seq_along(n)[n != 3], "\n")
#-- deparse-if-in-braces-others
k <- function(f) length(deparse(call("{", call(f, quote(if (a) b else c), 1, 1, 1)))); n <- vapply(c("%*%", "%o%", "%in%", "%/%", "%x%", "%foo%", "%||%", "g", "paste", "identical", "lapply", "mean", "cat", "stop"), k, 1L); cat(n, length(deparse(call("{", call("%*%", quote(if (a) b else c))))), "\n")

#-- pairlist-in-list-code
x <- formals(function(a = 1, b = 2) 1)
print(identical(x, as.list(x)))
print(identical(x, x))
print(identical(as.list(x), list(a = 1, b = 2)))
print(tryCatch(split(as.list(x), 1:2)[["2"]]$b, error = function(e) "error"))
l <- list()
l$k <- x
l[["m"]] <- x
print(length(l))
print(is.pairlist(l$k))
print(sapply(x, function(v) v + 1))

#-- pairlist-refused-head
x <- formals(function(a = 1, b = 2) 1)
y <- head(x, 1)
print(y$a)

#-- pairlist-refused-match
x <- formals(function(a = 1, b = 2) 1)
r <- tryCatch(1 %in% x, error = function(e) "an error")
print(r)

#-- pairlist-refused-ifelse
x <- formals(function(a = 1, b = 2) 1)
r <- tryCatch(ifelse(TRUE, x, 1), error = function(e) "an error")
print(r)

#-- pairlist-refused-split
x <- formals(function(a = 1, b = 2) 1)
r <- tryCatch(split(x, 1:2), error = function(e) "an error")
print(r)
#-- as-expression-null-and-names
print(as.expression(NULL)); length(as.expression(NULL)); as.expression(c(a = 1, b = 2)); names(as.expression(c(a = "x"))); as.expression(list(a = 1, quote(b))); as.expression(character(0)); as.expression(list()); as.expression(data.frame(a = 1:2))
#-- as-expression-of-a-condition
x <- as.expression(simpleError("bad")); class(x); typeof(x)
#-- cat-empty-expression
cat("a", expression(), "b\n"); cat(expression(), "z\n"); cat(expression(), expression(), "z\n"); cat("a", expression(), "b\n", sep = "-")
#-- function-call-without-formals
x <- quote(function(u) u); x[[2]] <- 10; length(x); deparse(x)
