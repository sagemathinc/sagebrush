#-- ag2-names-dropped
aggregate(c(a = 1, b = 2), list(1:2), c)
#-- ag2-masked-default-method
h <- sum
f <- function(...) { h <- 3; aggregate(1:2, list(c(1, 1)), FUN = h) }
tryCatch(print(f()), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- ag2-fun-not-a-function
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(1:2, list(1:2), TRUE)); f(aggregate(1:2, list(1:2), 2.50)); f(aggregate(1:2, list(1:2), 1e10)); f(aggregate(1:2, list(1:2), 1L)); f(aggregate(1:2, list(1:2), NA))
#-- ag2-fun-from-data
with(list(h = sum), aggregate(data.frame(y = 1:2), list(c(1, 1)), FUN = "h"))
#-- ag2-by-and-fun-missing
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(1:4)); f(aggregate(data.frame(a = 1:4))); f(aggregate(1:4, FUN = 1))
#-- ag2-no-rows-and-lengths
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(numeric(0), list(1:2), sum)); f(aggregate(numeric(0), list(character(0)), 1)); f(aggregate(numeric(0), 3, sum))
#-- ag2-numbers-by-value
aggregate(1:5, list(c(10, 9, 2, 100, -1)), sum)
#-- ag2-extra-arguments-order
aggregate(1:2, list(1:2), max, {cat("a\n"); 1}, {cat("b\n"); 2})
#-- ag2-extra-argument-unused
tryCatch(aggregate(1:2, list(1:2), sd, foo = {cat("forced\n"); 1}), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- ag2-types-differ
str(aggregate(c(1L, 2L, 5L), list(c(1, 1, 2)), median))
str(aggregate(c(1L, 5L, 6L), list(c(1, 2, 2)), median))
#-- ag2-terms-functions-formals
d <- data.frame(y = 1:2, g = 1:2)
n <- function(z, ...) cat(length(z), "columns\n")
n(aggregate(y ~ (if (TRUE) g else function(x) 1) + (if (TRUE) g else function(z) 1), d, sum))
n(aggregate(y ~ (if (TRUE) g else function(x) 1) + (if (TRUE) g else function(x) 1), d, sum))
#-- ag2-terms-nested-calls
d <- data.frame(y = 1:2, g = 1:2, h = 2:1)
names(aggregate(y ~ paste(paste(g), h) + paste(paste(g, h)), d, sum))
#-- ag2-lengths-differ-name
d <- data.frame(y = 1:4)
`value total` <- 1:3
tryCatch(aggregate(y ~ `value total`, d, sum), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- ag2-na-in-group-only
d <- data.frame(y = 1:4, z = c(NA, 1, 1, 1), g = c("a", NA, "a", "b"), h = c(1, 1, NA, 2))
aggregate(y ~ g, d, sum); aggregate(y ~ g + h, d, sum); aggregate(cbind(y, z) ~ g, d, sum); aggregate(cbind(y, z) ~ g, d, length, na.action = na.pass)
#-- ag2-na-action-null-exclude
d <- data.frame(y = c(1, NA, 3), g = c("a", "a", "b"))
aggregate(y ~ g, d, length, na.action = NULL); aggregate(y ~ g, d, length, na.action = na.exclude); aggregate(y ~ g, d, length, na.action = na.pass)
#-- ag2-formula-errors-order
d <- data.frame(y = c(1, 2), g = c("a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(y ~ g, d[0, ])); f(aggregate(nosuch ~ g, d)); f(aggregate(y ~ g, d[0, ], "nosuch"))
#-- ag2-formula-terms-order
y <- 1:2
r <- aggregate({cat("left\n"); y} ~ {cat("right\n"); y}, FUN = sum)
cat(gsub("[{}]", "B", names(r)), sep = "|\n")
cat("\n", r[[1]], r[[2]], "\n")
#-- ag2-formula-drop-simplify
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
aggregate(y ~ g, d, sum, drop = TRUE); aggregate(y ~ g, d, sum, simplify = TRUE); aggregate(y ~ g, d, length, drop = TRUE)
#-- ag2-formula-drop-na
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
tryCatch(aggregate(y ~ g, d, sum, drop = NA), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- ag2-formula-fun-number
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(y ~ g, d, 1)); f(aggregate(y ~ g, d, TRUE)); f(aggregate(d["y"], d["g"], 1))
#-- ag2-by-name-na
aggregate(1:2, setNames(list(1:2), NA), sum)
aggregate(1:2, setNames(list(1:2, 3:4), c("", NA)), sum)
#-- ag2-dot-after-expression
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
aggregate(log(y) ~ ., d, sum); aggregate(y * 2 ~ ., d, sum); aggregate(cbind(p = y * 2) ~ ., d, sum); aggregate((y) ~ ., d, sum)
#-- ag2-formula-group-all-na
tryCatch(aggregate(y ~ g, data.frame(y = 1:2, g = c(NA, NA)), sum), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- ag2-warning-extra-order
r <- aggregate(1:2, list(c(1, 1)), warning, immediate. = {cat("i\n"); FALSE}, {cat("a\n"); "z"}, call. = {cat("c\n"); FALSE})
#-- ag2-formula-variable-before-fun
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(nosuch ~ g, data.frame(g = 1:2))); f(aggregate(nosuch ~ g, data.frame(g = 1:2), "nofun"))
#-- ag2-formula-left-before-right
y <- 1:2
aggregate(c(cat("p "), y) ~ c(cat("q "), y), FUN = sum)
#-- ag2-global-function-same-name
NROW <- sum
aggregate(c(5, 6), list(c(1, 1)), FUN = "NROW")
aggregate(y ~ g, data.frame(y = c(5, 6), g = c(1, 1)), FUN = "NROW")
aggregate(data.frame(y = c(5, 6)), list(c(1, 1)), FUN = "NROW")
#-- own-functions-first
v <- c(5, 6, 9)
b <- list(c(1, 1, 1))
u <- function(n, f, ...) tryCatch(cat(n, aggregate(v, b, FUN = n)$x, "\n"), error = function(e, ...) cat(n, conditionMessage(e), "\n"))
mean <- sum
u("mean")
median <- sum
u("median")
max <- sum
u("max")
min <- sum
u("min")
length <- sum
u("length")
sd <- sum
u("sd")
var <- sum
u("var")
prod <- sum
u("prod")
IQR <- sum
u("IQR")
mad <- sum
u("mad")
NROW <- sum
u("NROW")
sum <- max
u("sum")
#-- another-own-function
sign <- sum
aggregate(5, list(1), FUN = "sign")
#-- dot-and-names-on-the-left
e <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"), log = c(1, 1, 2))
aggregate(log(y) ~ ., e, sum)
aggregate(rev(y) ~ ., e, sum)
aggregate(e[["y"]] ~ ., e, sum)
aggregate(cbind(y, k = log(log)) ~ ., e, sum)
#-- no-rows-before-by
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(numeric(0), FUN = sum)); f(aggregate(numeric(0), nosuch, sum)); f(aggregate(numeric(0), {cat("by\n"); list(1)}, sum)); f(aggregate(numeric(0), list(), sum)); f(aggregate(numeric(0), list(1), sum, drop = NA))
#-- formula-flags-order
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
aggregate(y ~ g, d, {cat("fun\n"); sum}, drop = {cat("drop\n"); TRUE}, {cat("extra\n"); 5})
tryCatch(aggregate(y ~ g, d[0, ], sum, drop = {cat("drop\n"); TRUE}), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- formula-by-refused
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
tryCatch(aggregate(y ~ g, d, sum, by = 3), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- formula-fun-other-values
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(y ~ g, d, NULL)); f(aggregate(y ~ g, d, list(1))); f(aggregate(y ~ g, d, c("sum", "mean"))); f(aggregate(y ~ g, d, "x y"))
#-- three-vectors-in-order
aggregate(1:8, list(c("b", "a", "b", NA, "a", "b", "a", "b"), c(2, 1, 1, 1, 2, 2, 1, 1), c(TRUE, TRUE, FALSE, TRUE, FALSE, TRUE, TRUE, FALSE)), paste, collapse = "-")
#-- a28-missing-in-second
aggregate(1:6, list(c(2, 1, 2, 1, 2, 1), c("b", NA, "a", "b", "b", "b")), paste, collapse = "-")
#-- a28-missing-in-last-of-three
aggregate(1:6, list(c(2, 1, 2, 1, 2, 1), c("b", "a", "a", "b", "b", "b"), c(TRUE, NA, FALSE, TRUE, TRUE, NA)), paste, collapse = "-")
#-- own-functions-first-more
v <- c(5, 6, 9)
b <- list(c(1, 1, 1))
`NCOL` <- sum
`NROW` <- sum
`IQR` <- sum
`mad` <- sum
`sd` <- sum
`var` <- sum
`prod` <- sum
`max` <- sum
`min` <- sum
`mean` <- sum
`median` <- sum
`length` <- sum
`which.max` <- sum
`which.min` <- sum
`anyDuplicated` <- sum
`anyNA` <- sum
`class` <- sum
`mode` <- sum
`typeof` <- sum
`storage.mode` <- sum
`is.array` <- sum
`is.call` <- sum
`is.character` <- sum
`is.data.frame` <- sum
`is.double` <- sum
`is.factor` <- sum
`is.function` <- sum
`is.integer` <- sum
`is.list` <- sum
`is.logical` <- sum
`is.matrix` <- sum
`is.null` <- sum
`is.numeric` <- sum
`is.object` <- sum
`is.vector` <- sum
`isFALSE` <- sum
`isTRUE` <- sum
`nlevels` <- sum
`deparse` <- sum
for (n in c("NCOL", "NROW", "IQR", "mad", "sd", "var", "prod", "max", "min", "mean", "median", "length", "which.max", "which.min", "anyDuplicated", "anyNA", "class", "mode", "typeof", "storage.mode", "is.array", "is.call", "is.character", "is.data.frame", "is.double", "is.factor", "is.function", "is.integer", "is.list", "is.logical", "is.matrix", "is.null", "is.numeric", "is.object", "is.vector", "isFALSE", "isTRUE", "nlevels", "deparse"))
  cat(n, aggregate(v, b, FUN = n)$x, aggregate(v ~ b[[1]], FUN = n)[[2]], "\n")
#-- global-functions-first
v <- c(5, 6, 9)
b <- list(c(1, 1, 1))
`combn` <- sum
`data` <- sum
`demo` <- sum
`dev.off` <- sum
`example` <- sum
`find` <- sum
`graphics.off` <- sum
`help` <- sum
`help.search` <- sum
`help.start` <- sum
`nclass.Sturges` <- sum
`read.csv` <- sum
`stack` <- sum
`unstack` <- sum
`?` <- sum
for (n in c("combn", "data", "demo", "dev.off", "example", "find", "graphics.off", "help", "help.search", "help.start", "nclass.Sturges", "read.csv", "stack", "unstack", "?"))
  cat(n, aggregate(v, b, FUN = n)$x, aggregate(v ~ b[[1]], FUN = n)[[2]], "\n")
#-- fun-as-a-symbol
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(y ~ g, d, quote(sum))); f(aggregate(d["y"], d["g"], as.name("sum"))); f(aggregate(d$y, d["g"], quote(sum)))
s <- quote(max)
f(aggregate(y ~ g, d, s)); f(aggregate(y ~ g, d, quote(nofun))); f(aggregate(d$y, d["g"], quote(nofun)))
max <- sum
aggregate(y ~ g, d, s)$y; aggregate(d["y"], d["g"], s)$y; aggregate(d$y, d["g"], s)$x
#-- fun-is-a-global-FUN
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
FUN <- sum
f(aggregate(y ~ g, d, 1)); f(aggregate(y ~ g, d, NULL)); f(aggregate(y ~ g, d, quote(sum(1)))); f(aggregate(d["y"], d["g"], 1)); f(aggregate(d$y, d["g"], 1))
FUN <- 3
f(aggregate(y ~ g, d, 1)); f(aggregate(y ~ g, d, FUN))
#-- fun-missing-or-empty-string
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(y ~ g, d, NA_character_)); f(aggregate(d["y"], d["g"], NA_character_)); f(aggregate(d$y, d["g"], NA_character_))
f(aggregate(y ~ g, d, "")); f(aggregate(d["y"], d["g"], ""))
tryCatch(aggregate(y ~ g, d, NA_character_), error = function(e, ...) 0)
#-- flags-order
d <- data.frame(y = 1:2, g = c(1, 1))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
v <- 1; aggregate(y ~ g, d, max, v, simplify = {v <- 10; TRUE})$y
v <- 1; aggregate(d["y"], d["g"], max, v, simplify = {v <- 10; TRUE})$y
aggregate(d$y, d["g"], sum, simplify = {cat("simplify\n"); TRUE}, drop = {cat("drop\n"); TRUE}, {cat("extra\n"); 5})
f(aggregate(y ~ g, d, sum, drop = stop("D"), simplify = stop("S"))); f(aggregate(y ~ g, d, sum, stop("X"), simplify = stop("S")))
f(aggregate(data.frame(p = 1:2, q = c("a", "b")), d["g"], sum, simplify = {cat("simplify\n"); TRUE}))
#-- flags-of-other-values
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
for (s in list(1, 2L, -1, "TRUE", NA, c(TRUE, TRUE), logical(0), NULL)) {
  f(aggregate(y ~ g, d, max, simplify = s)$y); f(aggregate(d["y"], d["g"], max, drop = s)$y)
}
#-- drop-false-without-an-empty-group
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
aggregate(y ~ g, d, sum, drop = FALSE); aggregate(d["y"], d["g"], sum, drop = 0)
aggregate(1:4, list(c(2, 1, 2, 1), c("b", "a", "a", "b")), sum, drop = FALSE)
aggregate(1:3, list(factor(c("v", "u", "v")), c(1, 1, 1)), sum, drop = FALSE)
aggregate(1:3, list(c("a", NA, "b"), c(1, 2, 1)), sum, drop = FALSE)
#-- drop-false-with-an-empty-group
aggregate(1:3, list(c("a", "a", "b"), c(1, 2, 1)), sum, drop = FALSE)
#-- drop-false-with-an-empty-level
aggregate(1:2, list(factor(c("a", "b"), levels = c("a", "b", "c"))), sum, drop = FALSE)
#-- by-a-formula-in-a-variable
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
w <- y ~ g
aggregate(d, w, sum); aggregate(d, by = w, FUN = "max"); f(aggregate(d, w, 1)); f(aggregate(d, w))
y <- 1:2; g <- c(1, 1)
aggregate(data.frame(a = integer()), w, sum)
k <- function(z, ...) w
aggregate(d, {cat("by\n"); k(1)}, {cat("fun\n"); sum}, {cat("extra\n"); 1})
#-- by-a-formula-flags-not-read
d <- data.frame(y = c(1, 2, 4), g = c("a", "a", "b"))
aggregate(d, y ~ g, sum, drop = {cat("drop\n"); FALSE}, simplify = {cat("simplify\n"); "x"})
#-- dot-and-repeated-names
a <- data.frame(y = 1:2, g = c(1, 1), g = 1:2, check.names = FALSE)
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(aggregate(log(y) ~ ., a, sum)); f(aggregate(y ~ ., a, sum)); f(aggregate(y ~ g, a, sum)); f(aggregate(. ~ y, a, sum)); f(aggregate(. ~ g, a, sum))
#-- dot-and-a-repeated-name-on-the-left
a <- data.frame(y = 1:2, g = c(1, 1), g = 1:2, check.names = FALSE)
aggregate(log(g) ~ ., a, sum)
#-- long-terms-as-names
d <- data.frame(y = 1:2, g = c(1, 1))
n <- function(z, ...) cat(paste0("[", names(z), "]"), sep = "\n")
n(aggregate(y ~ {g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g}, d, sum))
n(aggregate(y ~ abs({g; g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g}), d, sum))
n(aggregate(y ~ abs(g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g), d, sum))
n(aggregate(y ~ abs(g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g + g), d, sum))
n(aggregate(y ~ c("a  b", "c\nd", "    ")[g], d, length))
#-- fun-identity
aggregate(c(5, 6), list(c(1, 1)), identity)
#-- lapply-without-its-function
aggregate(c(5, 6), list(c(1, 1)), lapply)
