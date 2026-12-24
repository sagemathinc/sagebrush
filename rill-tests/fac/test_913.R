#-- r4-raw-names-in-text
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
L <- list(setNames(1, "a\tb"), setNames(1:2, c("a\\b", "c")), setNames(1, "a`b"), setNames(list(1), "a\nb"), setNames("u\tv", "a\"b"), setNames(c("u\tv", "w"), c("a\tb", "c d")), setNames(1, "ok"))
r(as.character(L))
r(nchar(names(setNames(1, L[1]))))
r(nchar(levels(gl(1, 1, labels = L[1]))))
r(as.integer(factor("c(`a\tb` = 1)", levels = L[1])))
r(as.integer(factor("c(`a\\tb` = 1)", levels = L[1])))
r(nchar(casefold(list(setNames(data.frame(A = 1), "a\tb")))))
r(strtrim(L[1], 5))
r(paste(L[3], "x"))
#-- r4-raw-names-deparse
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
r(nchar(deparse(setNames(c(1, 3), c("a\tb", "c")))))
r(deparse(setNames(list(1), "a\\b")))
r(deparse(list(`a"b` = 1, `c d` = 2, `if` = 3)))
r(nchar(deparse(setNames(1, "a\u0085b"))))
r(nchar(deparse(setNames(c("u\tv", "w"), c("a\"b", "c")))))
q <- as.call(list(as.name("f"), 1)); names(q) <- c("", "a\tb")
r(deparse(q))
r(as.character(list(q)))
#-- r4-raw-names-frame
n <- function(v, ...) names(data.frame(list(v), check.names = FALSE))
n(setNames(c(1, 3), c("a\tb", "c")))
n(setNames(c(1L, 3L), c("a\tb", "c")))
n(setNames(c("u", "v"), c("a\\b", "c d")))
n(setNames(c(1L, NA), c("a\\b", "c")))
n(setNames(c(TRUE, NA), c("a b", "c")))
n(setNames(2.5, "a b"))
#-- r4-gl-several-k
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
for (k in list(factor("a"), ordered("a"), as.Date(1), as.difftime(1, units = "secs"), factor(c("a", "b")), factor(c("a", "b", "c")), factor(character(0)), as.Date(1:2), 2, "a", NA, 1:2, 0:1, -1, NaN, I(2), table("a"), 1i, list(2), expression(2), integer(0))) print(r(gl(1:2, k, 3)))
r(gl(1:2, NULL, 3))
r(gl(1:2, factor("a")))
r(gl(1:2, factor("a"), stop("not read")))
r(gl(1:4, factor(c("a", "b")), 3))
r(gl(1:2, data.frame(x = 1), 3))
#-- r4-gl-several-n
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
for (n in list(c(-1, 2), c(-0.5, 2), c(NA, 2), c("a", "b"), c("2", "b"), c(TRUE, FALSE), c(NaN, 1), c(0, 1), c(0.5, 2), factor(c("a", "b")), as.Date(1:2), as.Date(c(NA, 1)), table(c("a", "b")), I(1:2), list(1, 2), list("a", 2), expression(1, 2), data.frame(a = 1, b = 2))) print(c(r(gl(n, 2, 3)), r(gl(n, factor("a"), 3))))
#-- r4-gl-several-repeated
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
d <- as.Date(1:2); f <- factor(c("a", "b"))
for (n in list(c(1, -1), c(1, NA), c(1, Inf), c("1", "b"), c(2, 1), c(1, 1), c("2", "1"), factor(c("a", "b")), as.Date(1:2))) print(c(r(gl(n, d, 3)), r(gl(n, f, 3)), r(gl(n, 1:2, 3)), r(gl(n, factor("a"), 3)), r(gl(n, factor(character(0)), 3))))
r(gl(c(3, 1, 0), as.Date(1:3), 5))
r(gl(c(TRUE, FALSE), factor("a"), 3))
r(gl(c(TRUE, FALSE), 2, 3))
#-- r4-gl-several-answered
d <- as.Date(1:2)
tryCatch(as.integer(suppressWarnings(gl(c(2, 0), d, 3))), error = function(e, ...) conditionMessage(e))
tryCatch(as.integer(suppressWarnings(gl(c(1, 0), 1:2, 3))), error = function(e, ...) conditionMessage(e))
#-- r4-gl-times-kinds
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
for (n in list(2, 0, 1:2)) { print(r(gl(n, new.env(), 3))); print(r(gl(n, sum))); print(r(gl(n, function(...) 1, 3))) }
#-- r4-gl-ordered
r <- function(e, ...) tryCatch(suppressWarnings(is.ordered(gl(1, 1, ordered = e))), error = function(e, ...) conditionMessage(e))
for (z in list(factor("a"), factor("FALSE"), factor(NA), 0i, 1i, 2+0i, NA_complex_, as.Date(1))) print(r(z))
r(new.env())
#-- r4-environment-condition
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
e0 <- new.env(); e1 <- new.env(); assign("a", 1, e1); e2 <- new.env(); assign("a", 1, e2); assign(".b", 1, e2)
s <- function(e, ...) { print(r(factor(1, ordered = e))); print(r(factor("a")[1, drop = e])); print(r(if (e) 1)); print(r(while (e) 1)) }
s(e0)
s(e1)
s(e2)
#-- r4-label-list-numbered
f <- factor(c(1, 3, 2), labels = list("part"))
f
long <- paste(rep("p", 200), collapse = "")
nchar(levels(factor(1:3, labels = list(long))))
identical(factor(1:3, labels = list(long)), factor(1:3, labels = long))
#-- r4-table-levels
see <- function(f, ...) { cat(as.integer(f), "|", levels(f), "\n") }
t1 <- table("x"); t2 <- table(c("a", "b", "b")); t3 <- table(c("a", "b", "b", "c", "c", "c"))
see(factor(TRUE, levels = t1))
see(ordered(c(TRUE, NA, FALSE), levels = t1))
see(factor(TRUE, levels = t1, exclude = NULL))
see(factor(TRUE, levels = t2))
see(factor(TRUE, levels = t2, exclude = 2))
see(ordered(TRUE, levels = t2, exclude = 2))
see(factor(TRUE, levels = t2, exclude = 1))
see(factor(TRUE, levels = t3, exclude = 2))
see(factor(TRUE, levels = t3, exclude = 2:3))
see(factor(TRUE, levels = t1, labels = "z"))
see(factor(FALSE, levels = t1 - 1L))
see(factor(100000L, levels = t1 * 1e5))
see(factor(I(TRUE), levels = t1))
see(factor(t1, levels = TRUE))
#-- r4-table-levels-dims
see <- function(f, ...) { cat(as.integer(f), "|", levels(f), "\n") }
m <- table(c("a", "b", "b"), c("u", "v", "v"))
tryCatch(see(factor(TRUE, levels = m)), error = function(e, ...) conditionMessage(e))
see(factor(TRUE, levels = table("x", "y")))
see(factor(c(TRUE, FALSE), levels = table(c("a", "b", "b", "a", "a"), c("u", "v", "v", "v", "v")), exclude = 2))
see(factor(TRUE, levels = m, exclude = 0))
see(factor(m, levels = TRUE))
see(factor(TRUE, levels = table(c("a", "b", "b"), c("a", "b", "b"), c("a", "b", "b")), exclude = 0))
#-- r4-nmax-list
r <- function(e, ...) tryCatch(as.integer(e), error = function(e, ...) conditionMessage(e))
r(factor(list(1, 2), nmax = 2))
for (m in list(0, -1, 1, 2, 2.9, 3, NA, "2")) print(r(factor(list(1, 2, 3, 4), nmax = m)))
r(factor(list(1, 1), nmax = 2))
r(factor(list(1, 1), nmax = 0))
r(factor(list(1, 2, 1, 2, 1, 2), nmax = 2))
r(factor(list(1, 1L, TRUE, "1"), nmax = 2))
r(factor(list(1:2, 1:2, 3, 4), nmax = 2))
r(factor(list(NA, NaN, NA_character_, NULL), nmax = 2))
r(factor(expression(a, b, c, d), nmax = 2))
r(factor(expression(a, b, c), nmax = 2))
r(factor(expression(a, a, a, a), nmax = 2))
#-- r4-nmax-frame
r <- function(e, ...) tryCatch(as.integer(e), error = function(e, ...) conditionMessage(e))
d1 <- data.frame(x = c(3, 1, 4, 2)); d2 <- data.frame(a = c(3, 1, 4, 2), b = 1)
for (m in list(0, 1, 2, 3, NA)) print(c(r(factor(d1, nmax = m)), r(factor(d2, nmax = m))))
r(factor(data.frame(x = factor(c("a", "b", "c", "d"))), nmax = 0))
r(factor(data.frame(x = numeric(0)), nmax = 0))
r(factor(data.frame(x = as.Date(c(3, 1, 4, 2))), nmax = 2))
#-- r4-nmax-dims
r <- function(e, ...) tryCatch(as.integer(e), error = function(e, ...) conditionMessage(e))
for (m in list(0, 1, 2, NA)) { print(r(factor(matrix(c(4, 2, 1, 3), 2), nmax = m))); print(r(factor(matrix(c("d", "b", "a", "c"), 2), nmax = m))) }
r(factor(array(1:4, c(1, 2, 2)), nmax = 2))
r(factor(table(c(1, 2, 2, 3, 3, 3, 4, 4, 4, 4)), nmax = 2))
r(factor(I(matrix(1:4, 2)), nmax = 2))
#-- r4-factor-of-doubles
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
f <- suppressWarnings(factor("a") / ordered("a"))
r(f[c(-1, 2)])
r(f[-1:1])
r(f[list(1)])
r(f[1i])
r(f[quote(a)])
r(f[expression(a)])
r(f[sum])
r(f[1, 2])
r(f[c(-1, 2), drop = NA])
r(f[1])
r(f["a"])
r(f[])
r(f[0, drop = TRUE])
r(factor("a")[sum])
r(factor("a")[expression(a)])
#-- r4-setnames-names-first
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
s <- function(nm, ...) { print(r(setNames(NULL, nm))); print(r(setNames(as.name("a"), nm))); print(r(setNames(sum, nm))); print(r(setNames(quote(f(x)), nm))); print(r(setNames(nm = nm))) }
s(function(x, ...) x)
s(sum)
s(new.env())
r(setNames(NULL, "a"))
r(setNames(NULL, list(1)))
#-- r4-setnames-empty-nm
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
r(setNames(stop("obj"), ))
r(setNames({cat("ran\n"); 1}, ))
r(setNames(nm = , object = stop("obj")))
r(setNames({cat("ran\n"); 1}, {cat("nm\n"); "a"}))
#-- r4-setnames-function-kinds
r <- function(e, ...) tryCatch({ e; "value" }, error = function(e, ...) conditionMessage(e))
print(r(setNames(1:2, mean)))
print(r(setNames(1:2, sum)))
print(r(setNames(1:2, c)))
print(r(setNames(1:2, paste)))
print(r(setNames(1:2, length)))
print(r(setNames(1:2, function(x, ...) x)))
print(r(setNames(1:2, seq_len)))
print(r(setNames(1:2, nchar)))
print(r(setNames(1:2, rep)))
print(r(setNames(1:2, max)))
print(r(setNames(1:2, new.env())))
#-- t4-gl-several-empty-factor
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
for (n in list(c(0, 1), c(0, 0), c(0.5, 1), c(-0.5, 1), c(FALSE, TRUE), as.Date(0:1), c(0, 1, 2), c(1, 1))) for (k in list(factor(character(0)), as.Date(character(0)), as.difftime(numeric(0), units = "secs"), integer(0), character(0), list())) print(r(as.integer(gl(n, k, 3))))
r(levels(gl(c(0, 1), factor(character(0)), 3, labels = c("x", "y"))))
#-- t4-gl-several-empty-other
r <- function(e, ...) tryCatch(suppressWarnings(e), error = function(e, ...) conditionMessage(e))
for (n in list(c(0, 1), c(0, 0), c(0.5, 1), c(-0.5, 1), c(FALSE, TRUE), as.Date(0:1), c(0, 1, 2), c(1, 1))) for (k in list(integer(0), character(0), list())) print(r(as.integer(gl(n, k, 3))))
#-- t4-table-levels-more
see <- function(f, ...) { cat(as.integer(f), "|", levels(f), "\n") }
see(factor(c(TRUE, NA, FALSE), levels = table(c("a", "b", "b")), exclude = c(2, NA)))
see(factor(1L, levels = table("x"), exclude = "2"))
see(ordered(TRUE, levels = table("x"), labels = "z"))
#-- t4-gl-function-kinds
r <- function(e, ...) tryCatch({ e; "value" }, error = function(e, ...) conditionMessage(e))
print(r(gl(2, mean))); print(r(gl(2, sum))); print(r(gl(2, rep))); print(r(gl(1:2, mean))); print(r(gl(1:2, sum)))
#-- t4-header-in-sapply
f <- factor(c("a", "b"))
sapply(list(f), "[", 1, 2)
#-- t4-header-in-lapply
f <- factor(c("a", "b"))
lapply(list(f), function(x, ...) x[1, 2])
#-- af-factor-own-unique-refused
f <- factor(c("b", "a")); unique.factor <- function(x, ...) x[1]; z <- factor(f); print(levels(z)); print(as.integer(z))
#-- af-factor-own-levels-refused
f <- factor(c("b", "a")); levels.factor <- function(x) c("x", "y"); z <- factor(f); rm(levels.factor); print(z)
#-- af-factor-own-names-refused
f <- factor(c(p = "b", q = "a")); names.factor <- function(x) c("m", "n"); z <- factor(f); rm(names.factor); print(names(z))
#-- af-factor-own-date-refused
x <- as.Date(c("2020-01-01", "2020-01-02")); unique.Date <- function(x, ...) x[1]; print(as.integer(factor(x)))
#-- af-factor-own-passed-over
f <- factor(c("b", "a")); order <- function(...) stop("mine"); sort.factor <- format.factor <- as.character.other <- function(x, ...) stop("mine")
print(factor(f)); unique.other <- function(x, ...) stop("mine"); print(factor(c(2, 1, 2))); print(factor(f, levels = "a"))
#-- af-condition-environment
e <- function(v, ...) tryCatch(v, error = function(e, ...) conditionMessage(e)); print(e(if (baseenv()) 1 else 2)); print(e(if (emptyenv()) 1)); print(e(if (parent.env(globalenv())) 1)); print(e(if (globalenv()) 1))
rm(e); cat(tryCatch(if (globalenv()) 1, error = function(e) conditionMessage(e)), "\n"); .a <- 1; cat(tryCatch(if (globalenv()) 1, error = function(e) conditionMessage(e)), "\n")
b <- 1; cat(tryCatch(while (globalenv()) 1, error = function(e) conditionMessage(e)), "\n")
