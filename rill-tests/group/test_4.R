# tapply(): the order of its cells, default, lists, data frames, dates; prop.table() by margins; data() into an
# environment; diff() of a one-way table.
# Each case runs in a fresh R session; its recorded output is the .out.json beside this file (run.py --regen).
#-- tapply-new-order
s <- function(t, v) { cat(t, ""); v }
f <- function(v, ...) { cat("call "); v }
g <- function(v, ...) { cat("call "); c(v, v) }
tapply(s("X", 1:2), s("I", 1:2), s("F", f), simplify = s("s", TRUE), default = s("d", 0))
tapply(s("X", 1:2), s("I", 1:2), s("F", f), simplify = s("s", FALSE), default = s("d", 0))
tapply(s("X", 1:2), s("I", 1:2), s("F", g), simplify = s("s", TRUE), default = s("d", 0))
tapply(s("X", 1:2), s("I", 1:2), s("F", NULL), simplify = s("s", TRUE), default = s("d", 0))
tryCatch(tapply(s("X", 1:2), s("I", list()), s("F", f)), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- tapply-default-missing
f3 <- factor(1:2, levels = 1:3)
tapply(1:2, f3, mean, default = NaN)
typeof(tapply(1:2, f3, sum, default = NA_character_))
typeof(tapply(1:2, f3, sum, default = TRUE))
typeof(tapply(1:2, f3, sum, default = 0))
tapply(1:3, factor(c(NA, NA, NA), levels = "a"), sum, default = NaN)
typeof(tapply(1:3, c(NA, NA, NA), sum))
tapply(1:2, f3, function(v, ...) list(v), default = 0)
#-- tapply-lists-and-factors
tapply(1:2, 1:2, function(v, ...) list(k = 1:3))
tapply(1:2, 1:2, function(v, ...) list(1, 2))
tapply(factor(c("u", "v", "u")), c("a", "b", "a"), function(v, ...) v[1])
tapply(factor(c("u", "v", "u")), c("a", "b", "a"), function(v, ...) v[1], simplify = FALSE)
#-- tapply-frame-cells
d <- data.frame(x = 1:4, y = 5:8)
tapply(d, factor(c(1, 1, 2, 2), levels = 1:3), nrow)
tapply(d, factor(c(1, 1, 2, 2), levels = 1:3), nrow, default = -1)
tapply(d[0, 0], 1:2, nrow)
tapply(d, c("a", "b", NA, "a"), nrow)
tapply(d, 1:5, nrow)
#-- tapply-formula
tapply(warpbreaks, ~ wool + tension, function(e, ...) mean(e$breaks))
#-- tapply-by-dates
dt <- as.Date("2024-03-01") + c(2, 0, 2, 1)
tapply(1:4, dt, sum)
tapply(1:4, as.Date(c("2024-01-01", NA, "1999-01-01", NA)), sum)
tapply(1:2, as.Date("2024-01-01") + c(0.25, 0.5), sum)
#-- tapply-arrays
m <- matrix(1:4, 2, dimnames = list(c("r", "s"), c("p", "q")))
tapply(m, row(m), sum)
tapply(m, c(1, 1, 2, 2), function(v, ...) v)
tapply(tapply(1:3, c("a", "b", "c"), sum), c("p", "q", "p"), function(v, ...) v)
#-- tapply-no-levels
dim(tapply(1:3, c(NA, NA, NA), sum))
dimnames(tapply(1:3, list(k = c(NA, NA, NA)), sum))
tapply(1:3, list(c(NA, NA, NA), 1:3), sum)
#-- prop-margins
t2 <- table(x = c("b", "a", "b", "c", "b"), y = c("u", "v", "u", "v", "v"))
prop.table(t2, c("y", "x"))
prop.table(t2, integer(0))
names(attributes(prop.table(t2 / 2, 1)))
names(attributes(prop.table(t2 / 2)))
names(attributes(prop.table(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), 1)))
prop.table(tapply(1:4, list(k = c("a", "b", "a", "c")), sum))
#-- data-into-environment
f <- function() { data(women, envir = environment()); exists("women", inherits = FALSE) }
f()
L <- function(...) { v <- new.env(); r <- data(..., envir = v); cat("ret:", r, "| loaded:", sort(ls(v)), "\n") }
L(cars, "cars")
L(state)
L(1e5)
L(NULL)
L(NA)
L(state.name)
#-- tablediff-one-factor
t <- table(x = c("b", "a", "b", "c", "b", "c"))
p <- function(v, ...) { cat(typeof(v), class(v), length(v), "\n"); str(attributes(v)) }
diff(t)
p(diff(t))
p(diff(t, lag = 2))
p(diff(t, differences = 2))
p(diff(t, lag = 3))
p(diff(table(factor(character(0)))))
p(diff(t / 2))
#-- fixed-null-x
tryCatch(tapply(NULL, NULL, sum), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- fixed-call-order
tapply(1:4, factor(c("c", "a", "c", "b")), function(v, ...) { cat("<", v, ">"); sum(v) })
#-- fixed-diff-attributes
names(attributes(diff(factor("a"))))
#-- fixed-prop-sum
prop.table(c(1e16, 1, 1, 1, -1e16, 2))
#-- fixed-data-na-string
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(data(NA_character_))
m(data("iris", NA_character_))
exists("iris", globalenv(), inherits = FALSE)
m(data(NA))
m(data(NA_integer_))
