# Rill corpus: deparse() of operators written as functions, of expression vectors' elements and of odd calls.  Recorded on R 4.5.3.
#-- operators-in-lists
D <- function(x) cat(deparse(x), sep = "\n"); u <- quote(`+`(x1, 2, 3)); D(u); D(list(u)); D(list(list(u), a = quote(g(`-`(x1, 2, 3)))))
D(list(quote(`~`()), quote(`%o%`(x1)), quote(`a b`(x1)), quote(`?`(x1, 2, 3)), quote(`+`(x1, 2, 3)$k), quote(-`*`(x1, 2, 3))))
for (n in c("%%", "%a b%", "::", "<", "@", "%", "**", ":=", "->", "in")) print(substr(deparse(list(call(n, 1, 2, 3))), 1, 9))
D(expression(`+`(x1, 2, 3))); print(list(u)); as.character(list(u)); paste(list(u)); str(list(u))
#-- percent-name
D <- function(x) cat(deparse(x), sep = "\n"); D(call("%", 1, 2)); D(call("%", k = 1, 2)); D(call("-", call("%", 1, 2))); D(call("%%", 1, 2))
D(call("%o%", call("%", 1, 2), 3)); as.character(list(call("%", 1.5, "s"))); str(call("%", 1, 2)); print(call("%", quote(a), quote(b)))
#-- assignment-argument
D <- function(x) cat(deparse(x), sep = "\n"); D(call("f", call("="))); D(call("f", call("=", 1))); D(call("f", k = call("=", 1, 2, 3)))
D(call("f", call("=", quote(a), 2))); D(call("=", 1, 2)); D(list(call("=", 1, 2, 3))); D(call("%in%", call("="), k = 1)); D(call("(", call("=")))
#-- percent-operand
D <- function(x) cat(deparse(x), sep = "\n"); p <- call("%in%", k = 2L, quote(a)); D(call("^", 2L, p)); D(call("-", p)); D(call("-", p, 1)); D(call("+", 1, p))
D(call("%/%", 1, call("%o%"))); D(call("^", call("%o%"), 2)); D(call("%o%", 1, p)); D(call("+", 1, call("%o%", 1, 2, 3))); D(call("^", 1, call("%%", 1, 2, 3)))
D(call("[", p, 1)); D(call("f", p)); D(call("*", 1, call("%in%", 1, 2)))
#-- expression-elements-deparsed
D <- function(x) cat(deparse(x), sep = "\n"); st <- structure(1, k = 2); e <- expression(a, 1); e[[2]] <- st; D(e); D(list(e, st)); print(e)
D(as.expression(list(k = st, factor("u"), as.Date("2020-01-01")))); D(as.expression(list(1, list(1, k = st)))); D(as.expression(list(1, matrix(1:2, 1))))
nv <- 1:2; names(nv) <- c(NA, "b"); D(as.expression(list(1, nv))); D(list(1, nv)); D(as.expression(list(1, c(a = 1L, b = 2L), c(a = 1, b = 2))))
e <- expression(a, 1); e[[2]] <- st; names(e) <- c(NA, "b"); D(e); identical(e[[2]], st)
#-- expression-names-kept
names(as.expression(list(1, a = 2)[1])); names(as.expression(list(1, 2))); names(as.expression(list(1, a = 2)))
#-- reduce-from-empty-symbol
M <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); z <- as.list(formals(function(x, y = 2) NULL))
M(Reduce(function(a, b) 1, z)); M(Reduce(function(a, b) call("+", a, b), rev(z), right = TRUE)); M(Reduce(function(a, b) 1, z[1]))
length(Reduce(function(a, b) call("+", a, b), z, 3)); length(Reduce(function(a, b) call("+", a, b), z, right = TRUE))
