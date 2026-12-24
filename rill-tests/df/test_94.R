#-- dates-first-and-last
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(when ~ g, d, max); aggregate(when ~ g, data = d, FUN = min); x <- aggregate(when ~ g, d, max); class(x$when); x$when - 1; str(x)
#-- dates-by-r-functions
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
for (f in list(mean, median, length, range, unique, sd, var, summary, sort, rev, format, as.character, as.numeric, months, weekdays, class, is.na, anyNA, diff, c, list, identity)) print(aggregate(when ~ g, d, f))
aggregate(when ~ g, d, head, 1); aggregate(when ~ g, d, tail, 1); aggregate(when ~ g, d, format, "%d %B %Y"); aggregate(when ~ g, d, paste, collapse = "/"); aggregate(when ~ g, d, max, simplify = FALSE)
#-- dates-of-a-vector
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(d$when, list(g = d$g), max); aggregate(d$when, list(g = d$g), max, na.rm = TRUE); aggregate(d$when, d["g"], min, na.rm = TRUE)$x; aggregate(d["when"], d["g"], min, na.rm = TRUE); aggregate(d[c("when", "v")], by = list(g = d$g), max); aggregate(when ~ g, d, max, na.action = na.pass)
#-- dates-with-names
aggregate(setNames(as.Date(c("2024-01-05", "2024-02-01")), c("p", "q")), list(1:2), max)
#-- dates-in-a-matrix
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(cbind(when, v) ~ g, d, max); aggregate(. ~ g, d, max); aggregate(cbind(v, l) ~ g, d, sum)
#-- dates-as-groups
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(v ~ when, d, sum); aggregate(d$v, list(day = d$when), sum); str(aggregate(d$v, list(day = d$when, g = d$g), sum)); aggregate(v ~ when, d, sum, subset = when > as.Date("2024-01-01")); aggregate(v ~ l, d, sum); str(aggregate(d$v, list(l = d$l), sum)); aggregate(v ~ format(when, "%Y-%m"), d, sum)
#-- days-that-print-alike
x <- aggregate(1:5, list(day = as.Date(c(19000.7, 19000.2, 19001, 18999.9, NA))), sum); x; as.numeric(x$day); aggregate(1:4, list(as.Date(c(5L, 1L, 5L, NA))), sum)
#-- day-without-end-as-a-group-refused
aggregate(1:2, list(as.Date(c(Inf, 1))), sum)
#-- time-differences
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
for (f in list(max, min, sum, mean, median, range, length, unique, format, as.numeric, sd, diff)) print(aggregate(l ~ g, d, f)); str(aggregate(l ~ g, d, max)); aggregate(d$l, list(d$g), sum)
#-- dates-errors
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
m(aggregate(when ~ g, d, sum)); m(aggregate(d$when, list(g = d$g[1:3]), max)); m(aggregate(d$when[0], list(d$g[0]), max)); m(aggregate(d$when, list(g = d$g), nosuch)); m(aggregate(d$when, list(g = d$g), function(x) stop("no")))
#-- dates-by-another-function-refused
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(when ~ g, d, which.max)
#-- no-date-left-refused
aggregate(as.Date(NA), list(1), max, na.rm = TRUE)
#-- a-list-as-x
d <- data.frame(g = c("a", "b", "a", "b"), v = 1:4, when = as.Date(c("2024-01-05", "2024-02-01", "2023-12-31", NA)), l = as.difftime(c(1, 2, 3, 4), units = "hours"))
aggregate(x = list(mpg = mtcars$mpg, hp = mtcars$hp), by = list(cyl = mtcars$cyl), FUN = mean); aggregate(list(v = d$v, when = d$when), list(g = d$g), max); aggregate(list(`my v` = d$v), d["g"], sum); aggregate(list(v = d$v, v = d$v * 2), d["g"], range); aggregate(list(v = d$v, k = 1), d["g"], sum); aggregate(list(v = c("x", "y", "z", "x")), d["g"], paste, collapse = ""); aggregate(list(v = c(a = 1, b = 2)), list(1:2), function(x) x[1])
#-- a-list-as-x-errors
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(aggregate(list(v = 1:4), 1:4, sum)); m(aggregate(list(v = 1:4), list(1:3), sum)); m(aggregate(list(v = 1:4), list(1:4))); m(aggregate(list(v = 1:4))); m(aggregate(list(v = c("x", "y")), list(1:2), sum))
#-- a-list-as-x-without-names-refused
aggregate(list(1:4), list(c(1, 1, 2, 2)), sum)
#-- a-list-as-x-of-uneven-vectors-refused
tryCatch(aggregate(list(v = 1:4, k = 1:3), list(1:4), sum), error = function(e) cat("error\n"))
#-- cbind-of-uneven-variables-refused
aggregate(cbind(mpg, 1) ~ cyl, mtcars, mean)
#-- a-method-of-its-own-for-fun-refused
max.Date <- function(x, ...) "own"; aggregate(when ~ g, data.frame(when = as.Date(1:4), g = c(1, 1, 2, 2)), max)
#-- a-length-method-of-its-own-refused
length.Date <- function(x) 99L; aggregate(when ~ g, data.frame(when = as.Date(1:4), g = c(1, 1, 2, 2)), sum)
#-- a-method-of-its-own-for-time-differences-refused
sort.difftime <- function(x, ...) "own"; aggregate(l ~ g, data.frame(l = as.difftime(4:1, units = "hours"), g = c(1, 1, 2, 2)), median)
#-- a-method-of-its-own-for-the-groups-refused
unique.Date <- function(x, ...) { cat("uniq\n"); NextMethod() }; aggregate(v ~ when, data.frame(v = 1:4, when = as.Date(c(9, 7, 9, 7))), sum)
#-- methods-of-its-own-behind-those-of-r
d <- data.frame(v = 1:4, g = c(1, 1, 2, 2)); d$when <- as.Date(c(9, 7, 9, 7)); d$l <- as.difftime(c(3, 1, 3, 1), units = "hours")
f <- function() { max.Date <- function(x, ...) "own"; aggregate(when ~ g, d, max) }; f(); mean.Date <- function(x, ...) "own"; aggregate(when ~ g, d, mean); format.Date <- function(x, ...) "own"; as.character.Date <- function(x, ...) "own"; `[.Date` <- function(x, i) "own"; `==.Date` <- function(e1, e2) "own"; xtfrm.Date <- function(x) 4:1; Summary.Date <- function(..., na.rm) "own"; r <- aggregate(v ~ when, d, sum); r$v; as.numeric(r$when); r <- aggregate(when ~ g, d, max); as.numeric(r$when); Ops.difftime <- function(e1, e2) "own"; `[.difftime` <- function(x, i) "own"; aggregate(l ~ g, d, max); aggregate(v ~ l, d, sum)
#-- a-method-of-its-own-that-is-not-called
sort.Date <- function(x, ...) "own"; d <- data.frame(v = 1:4, when = as.Date(c(9, 7, 9, 7)), g = c(1, 1, 2, 2)); aggregate(when ~ g, d, max); aggregate(v ~ when, d, sum)
