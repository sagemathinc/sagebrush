#-- days-1
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(D(1), D(1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-2
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(D(1.5), D(1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-3
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(intersect(D(1.5), D(1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-4
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(setdiff(D(1.5, 2), D(1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-5
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(D(1, 1.5), D(3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-6
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(intersect(D(1, 1.5), D(1.2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-7
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(setdiff(D(1, 1.5), D(3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-8
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(D(3), D(1, 1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-9
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(D(NA, Inf, NaN), D(NA, -Inf)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-10
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(Inf), D(-Inf))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-11
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(NA), D(Inf))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-12
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(-0.5), D(-1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-13
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(-0.5), D(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-14
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1), 1.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-15
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1.5), 1.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-16
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-17
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(1, D(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-18
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1), "1970-01-02")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-19
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element("1970-01-02", D(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-20
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(union(D(1), 1.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-21
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(union(D(1), "1970-01-02")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-22
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(intersect(D(1), "1970-01-02")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-23
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(intersect(D(1), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-24
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(setdiff(D(1), 1.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-25
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(setdiff(D(1), "1970-01-02")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-26
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(setdiff(D(1), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-27
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(setdiff(1, D(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-28
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(NaN), D(NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-29
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1e7), D(1e7 + .5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-30
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(-1e7), D(-1e7 + .5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-31
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(T(.3), T(.1 + .2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-32
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(T(.3, .1 + .2), T(5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-33
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(union(T(5), T(.3, .1 + .2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-34
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(.3), T(.1 + .2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-35
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(setdiff(T(.3), T(.1 + .2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-36
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(intersect(T(.3, .1 + .2), T(.3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-37
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(.3), .1 + .2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-38
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(.3), .3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-39
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(.3), "0.3")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-40
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(union(T(.3), .1 + .2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-41
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(1), D(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-42
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(union(T(1), D(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-43
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(1), T(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-44
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(1e15 + .5), T(1e15))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-45
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(1e5), T(100000))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-46
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(NA), T(NaN))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-47
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(NA), T(NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-48
tryCatch({ print(union(c(.3, .1 + .2), "0.3")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-49
tryCatch({ print(intersect(c(.3, .1 + .2), "0.3")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-50
tryCatch({ print(intersect("0.3", c(.3, .1 + .2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-51
tryCatch({ print(union("0.3", c(.3, .1 + .2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-52
tryCatch({ print(union(c("0.3", "0.3"), c(.3, .1 + .2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-53
tryCatch({ print(setdiff(c(.3, .1 + .2), "0.3")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-54
tryCatch({ print(union(c(.3, .3), c("a", "a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-55
tryCatch({ print(union(c(TRUE, FALSE, TRUE), c(1, 0, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-56
tryCatch({ print(union(TRUE, "TRUE")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-57
tryCatch({ print(union(1, "TRUE")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-58
tryCatch({ print(union(c(TRUE, NA), c(NA, "NA"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-59
tryCatch({ print(union(c(NA, 1), c("NA", NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-60
tryCatch({ print(union(1i, "0+1i")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-61
tryCatch({ print(union(c(1, 1 + 1e-16, 1 + 1e-15), 1 + 0i)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-62
tryCatch({ print(union(c(.1 + .2, .3), .3 + 0i)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-63
tryCatch({ print(union(NaN, "NaN")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-64
tryCatch({ print(union(c(NA, NaN), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-65
tryCatch({ print(union(c(NaN, NA), "NA")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-66
tryCatch({ print(intersect(c(NaN, NA), "NaN")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-67
tryCatch({ print(union(1e5, "1e+05")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-68
tryCatch({ print(union(100000L, "1e+05")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-69
tryCatch({ print(union(1e5, "100000")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-70
tryCatch({ print(intersect(100000L, "100000")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-71
tryCatch({ print(union(1e15, "1e+15")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-72
s <- function(n, v) { cat(n, ""); v }
tryCatch({ union(s("x", 1), s("y", 2)); setdiff(s("x", 1), s("y", 2)); intersect(s("x", 1), s("y", 2)); is.element(s("el", 1), s("set", 2)); cat("\n") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-73
s <- function(n, v) { cat(n, ""); v }
tryCatch({ union(y = s("y", 1), x = s("x", 2)); setdiff(y = s("y", 1), x = s("x", 2)); intersect(y = s("y", 1), x = s("x", 2)); is.element(set = s("set", 1), el = s("el", 2)); cat("\n") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-74
s <- function(n, v) { cat(n, ""); v }
tryCatch({ print(union(NULL, s("y", 1))); print(is.element(NULL, s("set", 1))); print(setdiff(NULL)); print(intersect(NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-75
tryCatch({ union(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-76
tryCatch({ union(NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-77
tryCatch({ setdiff(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-78
tryCatch({ intersect(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-79
tryCatch({ is.element(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-80
tryCatch({ is.element(NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-81
tryCatch({ union(y = 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-82
tryCatch({ is.element(set = 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-83
tryCatch({ union() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-84
tryCatch({ union(stop("x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-85
tryCatch({ is.element(stop("x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-86
tryCatch({ is.element(set = stop("x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-87
tryCatch({ intersect(1, NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-88
tryCatch({ print(intersect(1, NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-89
tryCatch({ print(intersect("a", NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-90
tryCatch({ print(setdiff(1, NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-91
tryCatch({ print(union(1, NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-92
tryCatch({ print(intersect(character(0), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- days-93
tryCatch({ print(intersect(integer(0), "a")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-1
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ f <- function(x, y) union(x, y); at(f(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-2
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ f <- function(x, y) setdiff(x, y); at(f(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-3
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ f <- function(x, y) is.element(x, y); at(f(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-4
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(union(1, 2, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-5
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(union(z = 1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-6
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(is.element(set = 1:3, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-7
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(tryCatch(union(1), error = function(e) conditionMessage(e))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-8
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(tryCatch(union(y = 1), error = function(e) conditionMessage(e))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- calls-9
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(tryCatch(is.element(1), error = function(e) conditionMessage(e))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-1
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(factor(c(NA, 'b', 'b', 'a', 'b'), levels = c('c', 'b', 'a'), ordered = TRUE), c(2L, -1L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-2
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(T(0.3, 1e5, 0.333333333333333, 0.1 + 0.2, u = "mins"), c(0.3, 0.1 + 0.2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-3
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c('1', '', 'NA', 'NA', 'B'), integer(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-4
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(1e5, 1e-20, 3, 1e5), c(FALSE, FALSE, NA, FALSE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-5
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(s('x', matrix(c(NA, '1970-01-02', 'NaN', '1'), 2)), y = s('y', matrix(c('B', '1', '2', 'b'), 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-6
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c('0.3', 'a', '1970-01-02', 'TRUE'), factor(c('a', NA, '1', '1'), levels = c('c', 'b', 'a'), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-7
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(100000L, -1L, 0L, 0L), table(c('b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-8
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(y = s('y', factor(c(NA, 'b', NA), ordered = TRUE)), x = s('x', c('1e+05', 'TRUE', 'a', '1e+05')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-9
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(intersect, list(c(NA, 2L, NA), c(2L, -1L, 2L, NA, 2L)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-10
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(table(c('a', 'b', 'a')), c(1 + 0i, complex(real = NaN, imaginary = 1), 1 + 0i, 0.3 + 0i, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-11
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(array(c('1', 'b'), 2), T(1, 1, 1e5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-12
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(set = s('y', c('a', '1e+05')), el = s('x', c(FALSE, TRUE, TRUE, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-13
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(union, list(factor(c('c'), ordered = TRUE), c(NA, 'a', ' a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-14
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(noquote(c(NA)), c('1e+05'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-15
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(I(c(1e5, 123456.7, 1.5, -0, 1e15)), c(complex(real = NaN, imaginary = 1), 1 + 0i, complex(real = NaN, imaginary = 1), 0i, 0i))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-16
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(123456.7, 100000, 1e-20, 1 + 1e-15), c(' a'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-17
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(setdiff, list(logical(0), D(1, -1, 0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-18
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(NULL, c(2 + 1i, 1 + 0i, 1i, 1 + 0i, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-19
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(y = s('y', c(a = 1)), x = s('x', T(NaN, 0.1 + 0.2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-20
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(3L), c(1L, 3L, 1L, 1L, 100000L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-21
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(D(2, 19000, 19000.7), c('b', 'NaN'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-22
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(T(1e5, 0.1 + 0.2), c(NA, 'NA', 'NA', 'NaN', NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-23
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c(a = 2, d = -Inf), matrix(c(3, 0.3, 3, 1e5), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-24
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(), c())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-25
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(s('x', c(2 + 1i, NA, 1i)), y = s('y', matrix(c(Inf, 123456.7, 0.333333333333333, 1e-20), 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-26
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c(0.3 + 0i), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-27
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(table(c('a', 'b', 'a')), matrix(c('a', NA, '1e+05', 'a'), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-28
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(D(0, 19000.7, 0, NA_real_), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-29
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(Reduce(union, list(c(2L), c(), factor(c('1', 'c', 'a', 'c'), ordered = TRUE)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-30
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(T(1.5, u = "mins"), table(c('b', 'a', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-31
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(y = s('y', c(c = 0.333333333333333, c = 0.3, b = 2, a = NaN, a = 1/3)), x = s('x', c(FALSE, TRUE, TRUE, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-32
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show((function(p, q) intersect(p, q))(c(c = 'TRUE', a = 'Inf', d = '2', d = 'B'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-33
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(D(19000, -1, 19000.7), noquote(c(b = '', d = 'B')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-34
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(union, list(c('1', 'TRUE', ''), table(c('a', 'b'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-35
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(NULL, table(c('a', 'b', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-36
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(D(0.999, 1.5, 19000), c(c = NA, d = 100000L, c = 0L, c = NA, b = 0L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-37
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(D(1, 19000.7, 1.5, 0), c(123456.7, -0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-38
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show((function(p, q) setdiff(p, q))(D(1.5, -1, 0, 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-39
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(a = Inf), table(c('b', 'a', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-40
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(y = s('y', I(c(1/3))), x = s('x', c(0.1 + 0.2, 0.333333333333333, 1/3, 1e15, -Inf)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-41
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(table(c('a', 'b')), logical(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-42
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(100000L, -1L, 100000L), array(c(NA, 123456.7), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-43
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(setdiff, list(noquote(c(0.3)), D(0, 1, 2, 1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-44
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(I(c(NA, Inf, 1/3)), c())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-45
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(Reduce(setdiff, list(noquote(c(a = 2, b = 1e5)), matrix(c('Inf', 'NaN', 'B', NA), 2), integer(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-46
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(3L), c(NA, 100000L, 3L, 0L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-47
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(T(1.5), c(1 + 1e-15))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-48
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(setdiff, list(c(NA, NA, TRUE, TRUE, TRUE), I(c(NA, 1))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-49
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(table(c('a')), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-50
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c('NA', 'B'), factor(c('b', 'b', 'b', '1', NA), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-51
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c('1', 'Inf'), I(c(2.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-52
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(a = 0.3 + 0i), table(c('b', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-53
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(factor(c('c', '1', 'c', 'c', '1'), levels = c('c', 'b', 'a')), c(3, -Inf, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-54
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(y = s('y', c('TRUE', 'Inf', '1970-01-02', '1970-01-02', 'NA')), x = s('x', c(d = 2L, d = -1L, c = 2L)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-55
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(setdiff, list(I(c(1/3, Inf)), NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-56
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(is.element, list(c(123456.7, -1.5, -Inf), c(d = 1, b = 2.5, c = 2.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-57
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(1.5, 0), table(c('a', 'a', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-58
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(table(c('b')), c())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-59
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(d = 2L, d = 1L), c(100000L, 100000L, 1L, 2L, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-60
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(character(0), c(c = 'B', a = ' a'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-61
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(NA), logical(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-62
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(numeric(0), c(0L, 1L, 100000L, -1L, 2L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-63
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(intersect, list(matrix(c(100000, 0.1 + 0.2, 1.5, 1e-20), 2), c(TRUE, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-64
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(c = complex(real = NaN, imaginary = 1), c = 0.3 + 0i, d = 0i), D(0.999, 2, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-65
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(1L, 0L), c(c = 'b', d = '1e+05', b = 'Inf', b = 'Inf'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-66
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(b = -1L, d = 3L), c(c = 1 + 0i, d = complex(real = NaN, imaginary = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-67
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(y = s('y', c(0.1 + 0.2, 2)), x = s('x', c(complex(real = NaN, imaginary = 1))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-68
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(noquote(c(1L, 1L, 1L, NA, 100000L)), factor(c('1'), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-69
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(s('x', D(-1, 1.2, Inf, -0.5)), y = s('y', c(1e15, NaN)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-70
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(c = 1e15, c = 1.5), T(0.3, 0, 0, u = "mins"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-71
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show((function(p, q) intersect(p, q))(factor(c('a', NA, 'a'), levels = c('c', 'b', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-72
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(), table(c('b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-73
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(c = 2L, d = 0L), c(2L, 0L, 3L, -1L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-74
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(stop('x'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-75
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(table(c('b')), matrix(c('B', ' a', '', '0.3'), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-76
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c(d = 2.5, c = 3, d = 0, c = -0, a = 0.1 + 0.2), c(1e-20, Inf, -1.5, 1.5, 1.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-77
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c('a', '0.3', 'NA', 'a', 'a'), factor(c('1', 'b', 'a', '1'), levels = c('c', 'b', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-78
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(0i, complex(real = NaN, imaginary = 1), 1i), c(1, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-79
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(T(1/3), c(c = 100000L, c = 0L, c = 0L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-80
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(-Inf))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-81
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(numeric(0), integer(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-82
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(is.element, list(c(100000L), T(NaN, 1, NaN, u = "mins")))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-83
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(1.5, NaN, 1.5, 1, -0), array(c(-Inf, -0), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-84
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(NULL, stop('y'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-85
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(sapply(list(c('TRUE', '1', 'Inf', '1', '0.3'), D(Inf, 0.999, -0.5)), is.element, D(1, NA_real_, -1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-86
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(I(c(1 + 1e-15, 1e5)), logical(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-87
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(logical(0), c(d = FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-88
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(sapply(list(c(d = 2 + 1i, c = 2 + 1i), numeric(0)), is.element, matrix(c('1970-01-02', 'Inf', '2', '1970-01-02'), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-89
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(Reduce(setdiff, list(I(c(1/3, 2.5, 1e-20, NaN)), c('B', '1', '0.3', 'B', NA), D(19000.7, NA_real_, 0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-90
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(sapply(list(c(3L), c(NA)), is.element, c(b = '1970-01-02', a = 'NaN'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-91
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(factor(c('a', 'a'), levels = c('c', 'b', 'a')), T(NA_real_, 1, 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-92
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(table(c('b')), c(1i, 1 + 0i, 1 + 0i, complex(real = NaN, imaginary = 1), 0.3 + 0i))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-93
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(factor(c('1', 'a', 'b', '1'), ordered = TRUE), c(3L, 1L, 2L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-94
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c(' a', '0.3'), c(NA, 100000L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-95
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(y = s('y', c('1970-01-02')), x = s('x', T(NA_real_, 1.5, NaN)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-96
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(D(1.5, 2, 19000), factor(c('a', NA, NA), levels = c('c', 'b', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-97
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(T(1/3, NaN, 0.1 + 0.2, 0.3), matrix(c('1970-01-02', '2', 'Inf', 'NaN'), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-98
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(NULL, T(0.1 + 0.2, 1.5, 1e5, 1, u = "mins"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-99
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(sapply(list(factor(c('c', 'a'), ordered = TRUE), c(b = 'Inf', c = '1970-01-02')), is.element, c(1, 1e15, 1, 0.3, 1e15))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-100
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(c = 3L, b = NA, d = 1L, b = 2L), c(c = 123456.7, d = 100000))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-101
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c(1e-20, 1e-20, -Inf, NaN), c(c = 'b', d = '1e+05', b = 'Inf'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-102
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(T(0.3), factor(c('c'), levels = c('c', 'b', 'a'), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-103
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(factor(c('b')), c(100000, 0.3, -1.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-104
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(s('x', NULL), y = s('y', D(19000, 1.2, 1.2, 1.2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-105
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(c(), matrix(c('TRUE', 'NaN', 'Inf', ''), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-106
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(y = s('y', c(1e5, 1.5, Inf, 3, -0)), x = s('x', c('0.3')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-107
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(y = s('y', array(c(0.1 + 0.2, 100000), 2)), x = s('x', c(a = 'TRUE', b = 'NA')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-108
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(setdiff(T(1, 0.1 + 0.2, 1.5, 0), array(c(1e5, -0), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-109
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c('NA', '2', '', ' a'), table(c('b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-110
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(table(c('b', 'a')), c(b = '2', d = 'NA', a = ' a', c = '1e+05'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-111
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(c('NaN'), c(NaN, 1e5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-112
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(c(-1L, -1L, 100000L, 100000L), factor(c('b', 'a', 'c'), levels = c('c', 'b', 'a')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-113
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(set = s('y', I(c(2))), el = s('x', factor(c(NA, 'a', '1'), ordered = TRUE)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-114
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(s('x', c('2', 'NA', NA, 'B', 'NA')), set = s('y', c('NaN', '0.3', 'B', '0.3')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-115
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(T(0.333333333333333, u = "mins"), c(1/3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-116
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(is.element(c(d = 'NA', b = 'a', d = '2', a = 'NA', b = '2'), table(c('b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-117
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(intersect(table(c('a', 'b')), table(c('b', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-118
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(do.call(union, list(T(0.1 + 0.2, 0.333333333333333, u = "mins"), c()))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-119
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(sapply(list(c(NA), NULL), intersect, c(1e-20, NA, 2, 0.1 + 0.2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-120
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(union(T(1/3, 1, 1e5, NA_real_), array(c('', ' a'), 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- text-1
print(is.element(noquote('TRUE'), I(0.3)))
#-- text-2
print(is.element(noquote(TRUE, right = TRUE), noquote('1')))
#-- text-3
print(is.element(noquote(0.333333333333333), noquote('1')))
#-- text-4
print(is.element(noquote(1L), '1'))
#-- text-5
print(is.element(noquote(1 + 0i), 1))
#-- text-6
print(is.element(noquote(TRUE, right = TRUE), noquote(c(NaN, NA, Inf))))
#-- text-7
print(is.element(noquote(c(NaN, NA, Inf)), 0.3))
#-- text-8
print(is.element(noquote(TRUE, right = TRUE), I(TRUE)))
#-- text-9
print(match(noquote(TRUE, right = TRUE), noquote(c(NaN, NA, Inf))))
#-- text-10
print(match(noquote(1), noquote(c(NaN, NA, Inf))))
#-- text-11
print(match(noquote(TRUE, right = TRUE), 1/3))
#-- text-12
print(match(noquote(TRUE), noquote(c(0.1 + 0.2, 0.3))))
#-- text-13
print(match(noquote(1/3), noquote(TRUE)))
#-- text-14
print(match(noquote(0.3), noquote(TRUE, right = TRUE)))
#-- text-15
print(match(noquote(0.333333333333333), '1'))
#-- text-16
print(match(1/3, noquote('TRUE')))
#-- text-17
print(noquote('TRUE') %in% noquote(1L))
#-- text-18
print(noquote(1/3) %in% noquote(TRUE))
#-- text-19
print(noquote(0.333333333333333) %in% noquote(TRUE, right = TRUE))
#-- text-20
print(TRUE %in% noquote(0.333333333333333))
#-- text-21
print(noquote(1/3) %in% noquote('1'))
#-- text-22
print(noquote(c(NA, 1e5, 100000L)) %in% noquote(0.333333333333333))
#-- text-23
print(1 %in% noquote(array(c(0.3, 0.1 + 0.2), 2)))
#-- text-24
print(noquote('1') %in% noquote(0.3))
#-- text-25
print(union(noquote('TRUE'), 1/3))
#-- text-26
print(union(noquote(array(c(0.3, 0.1 + 0.2), 2)), noquote(TRUE)))
#-- text-27
print(union(noquote('1'), noquote(1L)))
#-- text-28
print(union(noquote(1/3), 0.3))
#-- text-29
print(union(noquote(1 + 0i), as.Date(1)))
#-- text-30
print(union(noquote(TRUE), noquote(1 + 0i)))
#-- text-31
print(union(noquote(array(c(0.3, 0.1 + 0.2), 2)), 1/3))
#-- text-32
print(union(noquote(1), noquote(1 + 0i)))
#-- text-33
print(setdiff(noquote('1'), noquote(c(0.1 + 0.2, 0.3))))
#-- text-34
print(setdiff(noquote(TRUE, right = TRUE), noquote(1L)))
#-- text-35
print(setdiff(noquote(TRUE), I(0.3)))
#-- text-36
print(setdiff(noquote(c(0.1 + 0.2, 0.3)), noquote('TRUE')))
#-- text-37
print(setdiff(noquote(TRUE), TRUE))
#-- text-38
print(setdiff(noquote(0.3), noquote(TRUE, right = TRUE)))
#-- text-39
print(setdiff(noquote(c(NaN, NA, Inf)), 0.3))
#-- text-40
print(setdiff(noquote(TRUE, right = TRUE), noquote('TRUE')))
#-- text-41
print(intersect(noquote(1 + 0i), factor(1)))
#-- text-42
print(intersect(noquote(c(NA, 1e5, 100000L)), 1/3))
#-- text-43
print(intersect(noquote(c(NA, 1e5, 100000L)), noquote(1L)))
#-- text-44
print(intersect(noquote(0.333333333333333), I(TRUE)))
#-- text-45
print(intersect(noquote(c(NaN, NA, Inf)), noquote(1L)))
#-- text-46
print(intersect(noquote(1L), 1/3))
#-- text-47
print(intersect(noquote(1 + 0i), noquote(TRUE, right = TRUE)))
#-- text-48
print(intersect(noquote(1), as.Date(1)))
#-- text-49
print(is.element(I(TRUE), table(c(1, 1, 2)) / 3))
#-- text-50
print(is.element(I(1), noquote(1/3)))
#-- text-51
print(is.element(I(0.1 + 0.2), I(TRUE)))
#-- text-52
print(is.element(I(1L), noquote(1/3)))
#-- text-53
print(is.element(I('1'), I('1')))
#-- text-54
print(is.element(I(100000L), I(c(0.3, 0.1 + 0.2))))
#-- text-55
print(is.element(I(1 + 0i), I(0.1 + 0.2)))
#-- text-56
print(is.element(I(0.333333333333333), table(c('a', 'b', 'b'))))
#-- text-57
print(is.element(table(1) * 0.333333333333333, 0.333333333333333))
#-- text-58
print(is.element(table(c('a', 'b', 'b')), 0.333333333333333))
#-- text-59
print(is.element(table(1), prop.table(table(c('a', 'b', 'c')))))
#-- text-60
print(is.element(table(1) * 0.333333333333333, I(1)))
#-- text-61
print(is.element(table(1), I(c(NaN, NA, 1e5))))
#-- text-62
print(is.element(table(1) * 0.333333333333333, table(c('a', 'b', 'b'))))
#-- text-63
print(is.element(table(1), I(1L)))
#-- text-64
print(is.element(table(1) * 0.333333333333333, I(1 + 0i)))
#-- text-65
print(union(I(c(NaN, NA, 1e5)), I(1L)))
#-- text-66
print(union(I(c(0.3, 0.1 + 0.2)), table(1:3, 1:3) / 3))
#-- text-67
print(union(I(1L), 0.333333333333333))
#-- text-68
print(union(I(c(0.3, 0.1 + 0.2)), I(1L)))
#-- text-69
print(union(I(100000L), I(0.1 + 0.2)))
#-- text-70
print(union(I(TRUE), I(c(NaN, NA, 1e5))))
#-- text-71
print(union(I('1'), I(100000L)))
#-- text-72
print(union(I(c(NaN, NA, 1e5)), I(100000L)))
#-- text-73
print(setdiff(I(100000L), I('1')))
#-- text-74
print(setdiff(I(100000L), table(c('a', 'b', 'b'))))
#-- text-75
print(setdiff(I(1), table(1:3, 1:3) / 3))
#-- text-76
print(setdiff(I('1'), table(1:3, 1:3) / 3))
#-- text-77
print(setdiff(I(0.1 + 0.2), table(1)))
#-- text-78
print(setdiff(I(0.1 + 0.2), table(1:3, 1:3) / 3))
#-- text-79
print(setdiff(I(0.1 + 0.2), table(1) * 0.333333333333333))
#-- text-80
print(setdiff(I(1), I(1 + 0i)))
#-- text-81
print(intersect(table(1:3, 1:3) / 3, I(c(NaN, NA, 1e5))))
#-- text-82
print(intersect(table(1) * 0.333333333333333, table(1:3, 1:3) / 3))
#-- text-83
print(intersect(table(c('a', 'b', 'b')), I(0.1 + 0.2)))
#-- text-84
print(intersect(table(1) * 0.333333333333333, I(0.333333333333333)))
#-- text-85
print(intersect(table(1) * 0.333333333333333, table(c('a', 'b', 'b'))))
#-- text-86
print(intersect(table(c('a', 'b', 'b')), noquote(1/3)))
#-- text-87
print(intersect(table(c('a', 'b', 'b')), 1))
#-- text-88
print(intersect(table(c(1, 1, 2)) / 3, 1))
