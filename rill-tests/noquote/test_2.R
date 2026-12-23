#-- order-1
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(m3[]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-2
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(c(r1, 'z')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-3
tryCatch({ print(sort(noquote(c(1 + 0i, 2 + 0i)), decreasing = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-4
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(m3[1, ]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-5
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(head(nc, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-6
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substr(nc, 1, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-7
tryCatch({ print(sort(noquote(c(TRUE, FALSE, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-8
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(substr(mc, 1, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-9
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(sub('a', 'b', nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-10
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(substring(r1, 1, 1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-11
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(m2[, 1, drop = FALSE]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-12
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(unlist(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-13
tryCatch({ print(noquote(c("a", NA)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-14
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(mc[, 1, drop = FALSE]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-15
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(cn, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-16
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(rev(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-17
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(nc, 1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-18
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(t(md)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-19
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(md[, 1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-20
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(trimws(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-21
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(rep(cn, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-22
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(nc, 1, 1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-23
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(gsub('a', 'b', mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-24
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(md[1, 1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-25
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(toupper(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-26
tryCatch({ print(sort(noquote(c(b = 2, a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-27
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(sort(mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-28
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at({ x <- nc; names(x) <- c('u', 'v'); x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-29
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(cn, 1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-30
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(gsub('a', 'b', m2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-31
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(sub('a', 'b', m2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-32
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(typeof(union(as.Date(1L), D(1.9)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-33
tryCatch({ print(noquote(c("a", NA)), FALSE, FALSE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-34
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(m2[, 1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-35
tryCatch({ print(noquote("a"), quote = "false") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-36
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at({ x <- r1; names(x) <- c('u', 'v'); x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-37
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(Inf), T(Inf, -Inf))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-38
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(cn, 1:2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-39
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(sort(nc, decreasing = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-40
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at({ x <- mc; x[[1]] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-41
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at({ x <- nc; x['n'] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-42
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(r1[c(TRUE, NA)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-43
tryCatch({ format(noquote("a"), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-44
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(cn[1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-45
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(substring(mc, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-46
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at({ x <- nc; x[3] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-47
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(m2[1, ]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-48
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(c(r1, r1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-49
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at({ x <- mc; dim(x) <- NULL; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-50
tryCatch({ print(sort(noquote(c(2i, 2i, NA)), na.last = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-51
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(toupper(m3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-52
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(sort(cn, decreasing = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-53
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(rep(nc, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-54
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(m2[1, 1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-55
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(D(9e11), D(9.5e11))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-56
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at({ x <- m2; dim(x) <- NULL; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-57
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(tail(cn, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-58
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(gsub('a', 'b', r1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-59
tryCatch({ print(typeof(union(as.Date(1L), as.Date(2L)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-60
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(sub('a', 'b', mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-61
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at({ x <- m3; x[[1]] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-62
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(tolower(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-63
tryCatch({ print(noquote(c(1.5, 2)), TRUE, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-64
tryCatch({ print(noquote("a"), quote = "T") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-65
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(substring(m2, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-66
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(trimws(cn)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-67
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(mc[, 1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-68
tryCatch({ print(sort(noquote(c(1i, NA)), na.last = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-69
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(trimws(mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-70
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(md[, 1, drop = FALSE]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-71
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(sort(r1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-72
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(substring(md, 1:5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-73
tryCatch({ print(noquote("a"), quote = character(0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-74
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(trimws(md)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-75
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(substring(r1, 1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-76
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(c(r1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-77
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at({ x <- cn; x[1] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-78
tryCatch({ print(sort(noquote(c(1 + 0i, NaN)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-79
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(substring(m3, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-80
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(unique(cn)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-81
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(nc, 1, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-82
tryCatch({ print(noquote("a"), quote = "TRUE") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-83
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ at(substr(noquote("abc"), 1:2, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-84
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(toupper(mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-85
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(mc[1, ]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-86
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(trimws(r1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-87
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
md <- noquote(matrix(c("a", "b", "c", "d"), 2, dimnames = list(c("r", "s"), NULL)))
tryCatch({ at(toupper(md)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-88
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(r1['b']) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-89
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(tolower(m2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-90
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(1/3), T(0.333333333333333))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-91
tryCatch({ print(sort(noquote(c("b", NA, "a")), na.last = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-92
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(t(mc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-93
tryCatch({ print(sort(noquote(character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-94
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(c(cn, 'z')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-95
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(rev(m3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-96
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(cn['b']) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-97
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(mc[]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-98
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(union(T(1L), T(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-99
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(sort(nc)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-100
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
nc <- noquote(c(b = "a", d = "c")); cn <- noquote(c("a", "c")); names(cn) <- c("b", "d")
tryCatch({ at(substring(nc, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-101
tryCatch({ print(noquote("a"), right = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-102
tryCatch({ print(sort(noquote(c(1i, 1i, 2i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-103
tryCatch({ print(substring(noquote(c(a = "abc", b = "xyz")), 1:2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-104
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(is.element(T(123456.7, u = "secs"), T(123456.7 + 1e-10, u = "secs"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-105
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
r1 <- noquote(c(b = "a", d = "c"), right = TRUE)
tryCatch({ at(substring(r1, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-106
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
mc <- noquote(matrix(c("a", "b", "c", "d"), 2)); m2 <- structure(c("a", "b", "c", "d"), class = "noquote"); dim(m2) <- c(2, 2)
tryCatch({ at(rev(m2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-107
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ at(substring(noquote(character(0)), 1:2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-108
tryCatch({ print(sort(noquote(c(1i, 1i, 1i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-109
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
m3 <- noquote(c("a", "b", "c", "d")); dim(m3) <- c(2, 2); attr(m3, "dimnames") <- list(c("r", "s"), NULL)
tryCatch({ at(sort(m3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- order-110
tryCatch({ x <- noquote("a"); print(x = x, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-1
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ print(as.numeric(unique(D(1, 1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-2
s <- function(n, v) { cat(n, ""); v }
tryCatch({ x <- 0; print(noquote(right = {x <- 1; TRUE}, obj = x)); noquote(s("obj", 1), s("right", TRUE)); noquote(right = s("right", TRUE), obj = s("obj", 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-3
tryCatch({ print(noquote(noquote("x"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-4
tryCatch({ print(noquote(noquote("x"), stop("bad"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-5
tryCatch({ print(noquote(noquote("x"), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-6
tryCatch({ print(noquote(noquote("x", TRUE), FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-7
at <- function(v) cat(names(attributes(v)), "\n")
tryCatch({ at(noquote(noquote(c(a = "x")))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-8
tryCatch({ noquote() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-9
tryCatch({ noquote(right = stop("r")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-10
tryCatch({ noquote("a", stop("r")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-11
tryCatch({ print(noquote("a"), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-12
tryCatch({ print(noquote("a"), FALSE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-13
tryCatch({ print(noquote(c("a", "bbb")), FALSE, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-14
tryCatch({ print(noquote(c("a", "bbb")), TRUE, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-15
tryCatch({ print(noquote(c(x = "a", y = "bbb")), right = TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-16
tryCatch({ print(noquote("a"), 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-17
tryCatch({ print(noquote("a"), 0) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-18
tryCatch({ print(noquote(c(1.23456, 2)), 3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-19
tryCatch({ print(noquote(c(1.23456, 2)), digits = 3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-20
tryCatch({ print(digits = 3, noquote(1.23456), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-21
tryCatch({ print(noquote("a"), NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-22
tryCatch({ print(noquote("a"), "yes") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-23
tryCatch({ print(noquote("a"), NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-24
tryCatch({ print(noquote("a"), quote = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-25
tryCatch({ print(noquote("a"), c(TRUE, FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-26
tryCatch({ print(noquote(c("a", "bb")), q = TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-27
tryCatch({ print(TRUE, x = noquote("a")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-28
tryCatch({ print(sort(noquote(c(2i, 1 + 0i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-29
tryCatch({ print(sort(noquote(c(1+0i, 2i, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-30
tryCatch({ print(sort(noquote(1i))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-31
tryCatch({ print(sort(noquote(complex(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-32
tryCatch({ print(sort(noquote(c(NA, 1i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-33
tryCatch({ print(sort(noquote(c(1i, 1i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-34
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); x[['b']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-35
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); x['b'] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-36
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(c(a = 'a')); x[['b']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-37
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(c(a = 'a')); x['b'] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-38
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(c(a = 'a')); x[['a']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-39
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(c(a = 'a')); x[[3]] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-40
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(c(a = 'a')); x[3] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-41
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); x[[3]] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-42
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- structure(c(a = 'a'), class = 'noquote'); x[['b']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-43
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); names(x) <- 'a'; at(x); x[['b']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-44
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); names(x) <- 'a'; at(x); x['b'] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-45
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote('a'); names(x) <- 'a'; at(x); x[[3]] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-46
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(matrix(c('a','b'), 1)); x[['b']] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-47
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(matrix(c('a','b'), 1)); x[[5]] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-48
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(matrix(c('a','b'), 1)); x[5] <- 'q'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-49
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(array(1:2, 2, list(c('a','b')))); at(sort(x)); print(sort(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-50
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(array(2:1, 2)); y <- rev(x); at(y); print(dim(y)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-51
at <- function(v) cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n")
tryCatch({ x <- noquote(matrix(4:1, 2)); y <- sort(x); at(y); print(dim(y)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-52
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0)), 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-53
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0)), times = 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-54
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0)), each = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-55
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0)), length.out = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-56
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0)), length.out = 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-57
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(character(0), right = TRUE), 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-58
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(numeric(0)), 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-59
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(integer(0)), length.out = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-60
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote('a'), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-61
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(c(a = 'a')), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-62
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(c(a = 'a')), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-63
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(structure(integer(0), class = 'noquote'), 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-64
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(noquote(array(c('a','b'),2,list(c('r','s'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-65
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(noquote(c(a = 'a'))[0], 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-66
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(rep(times = 2, x = noquote(character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-67
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ x <- noquote(c(1 + 0i, NaN)); at(sort(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-68
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ x <- noquote(c(1 + 0i, NA, 1 + 0i)); at(order(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-69
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(order(noquote(c(1i, 1i)), c(2, 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-70
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(order(c(2, 1), noquote(c(1i, 2i)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-71
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(substring(noquote(character(0)), 1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-72
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(substring(noquote(character(0)), 1:3, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-73
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(do.call(noquote, list('a', TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-74
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(do.call('noquote', list(right = TRUE, obj = 'a'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-75
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(do.call(noquote, list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-76
tryCatch({ lapply(c('a', 'b'), noquote) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-77
tryCatch({ Map(noquote, c('a', 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-78
tryCatch({ mapply(union, list(1, 2), list(2, 2:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-79
tryCatch({ Map(setdiff, list(1:3, 2), list(2, 2:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-80
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ f <- function(x) noquote(x); at(f()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-81
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(noquote('a', TRUE, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-82
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(noquote(obj = 'a', obj = 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-83
at <- function(v) { cat(names(attributes(v)), "|", class(v), "|", typeof(v), "\n"); print(v) }
tryCatch({ at(tryCatch(noquote(), error = function(e) conditionMessage(e))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-1
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q'); x <- noquote(x); x[-1] <- 'k'; dim(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-2
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); class(x) <- 'noquote'; x <- unique(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-3
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); names(x) <- c('p','q'); class(x) <- 'noquote'; x <- unlist(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-4
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; x <- noquote(x, right = TRUE); dim(x) <- c(2,2); x <- rev(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-5
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; attr(x,'names') <- c('u','v','w','z'); x <- noquote(x); names(x) <- letters[1:4]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-6
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); x <- noquote(x); names(x) <- c('p','q'); dim(x) <- c(1,4); class(x) <- 'noquote'; x <- trimws(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-7
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); names(x) <- c('p','q'); x <- noquote(x, right = TRUE); x <- x[c(TRUE, NA)]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-8
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); names(x) <- c('p','q','r','s'); x <- noquote(x); x[c(1, 6)] <- 'k'; x <- union(x, 'a'); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-9
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); names(x) <- c('p','q','r','s'); dim(x) <- c(1,4); class(x) <- 'noquote'; x <- noquote(x); x[-1] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-10
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); attr(x,'names') <- c('u','v','w','z'); dim(x) <- c(1,4); x <- noquote(x, right = TRUE); x[[2]] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-11
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); dim(x) <- c(1,4); class(x) <- 'noquote'; x <- substring(x, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-12
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; class(x) <- 'noquote'; dim(x) <- c(4, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-13
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); attr(x,'names') <- c('u','v','w','z'); x <- noquote(x, right = TRUE); x <- noquote(x, right = TRUE); x <- unique(x); x[['n']] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-14
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); attr(x,'names') <- c('u','v','w','z'); x <- noquote(x, right = TRUE); class(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-15
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); x <- noquote(x); x <- unlist(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-16
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; dim(x) <- c(1,4); x[-1] <- 'k'; x <- sort(x, decreasing = TRUE); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-17
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); class(x) <- 'noquote'; attr(x,'names') <- c('u','v','w','z'); x <- x[-1]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-18
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q'); class(x) <- 'noquote'; x <- substring(x, 1); class(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-19
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); dim(x) <- c(2,2); names(x) <- c('p','q'); x <- noquote(x); x <- sort(x); x <- rep(x, 2); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-20
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); x <- noquote(x, right = TRUE); x <- x[2:1]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-21
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; attr(x,'names') <- c('u','v','w','z'); dim(x) <- c(1,4); x <- noquote(x, right = TRUE); x <- noquote(x); x[-1] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-22
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); attr(x,'names') <- c('u','v','w','z'); class(x) <- 'noquote'; x <- unique(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-23
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); dim(x) <- c(1,4); class(x) <- 'noquote'; x <- sort(x, decreasing = TRUE); x[5] <- 9; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-24
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; x <- x[c(TRUE, NA)]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-25
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; class(x) <- 'noquote'; attr(x,'names') <- c('u','v','w','z'); dim(x) <- c(1,4); x['n'] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-26
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; x <- tail(x, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-27
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; x <- noquote(x, right = TRUE); dim(x) <- c(2,2); x <- sort(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-28
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); x <- noquote(x); x <- noquote(x); names(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-29
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); attr(x,'names') <- c('u','v','w','z'); x <- noquote(x, right = TRUE); class(x) <- NULL; x[c(1, 6)] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-30
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; x <- x[-1]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-31
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); x <- noquote(x, right = TRUE); class(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-32
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); x <- noquote(x); x <- noquote(x); x <- intersect(x, x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-33
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); dim(x) <- c(1,4); x <- noquote(x); x[c(1, 6)] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-34
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); dim(x) <- c(1,4); x <- noquote(x); x[5] <- 9; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-35
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); dim(x) <- c(1,4); x <- noquote(x); names(x) <- c('p','q','r','s'); x <- unique(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-36
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); names(x) <- c('p','q','r','s'); x <- noquote(x, right = TRUE); x <- x[c(TRUE, NA)]; x[2] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-37
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); attr(x,'names') <- c('u','v','w','z'); dim(x) <- c(2,2); x <- noquote(x, right = TRUE); x <- trimws(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-38
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); names(x) <- c('p','q','r','s'); x <- noquote(x, right = TRUE); dim(x) <- c(1,4); dim(x) <- c(4, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-39
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q'); x <- noquote(x); class(x) <- 'noquote'; x <- unlist(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-40
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; names(x) <- c('p','q'); class(x) <- 'noquote'; x[c(1, 6)] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-41
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); dim(x) <- 4; x <- noquote(x); class(x) <- 'noquote'; x <- unique(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-42
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; x <- noquote(x, right = TRUE); dim(x) <- c(1,4); names(x) <- c('p','q','r','s'); x <- t(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-43
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); names(x) <- c('p','q'); dim(x) <- c(1,4); x <- noquote(x); x <- t(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-44
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); dim(x) <- c(2,2); x <- noquote(x); x <- rep(x, 2); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-45
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); dim(x) <- c(1,4); class(x) <- 'noquote'; attr(x,'names') <- c('u','v','w','z'); x <- substr(x, 1, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-46
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); names(x) <- c('p','q'); x <- noquote(x, right = TRUE); x <- sort(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-47
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); x <- noquote(x, right = TRUE); dim(x) <- c(1,4); x[['n']] <- 'k'; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-48
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b','a','d','c'); x <- noquote(x, right = TRUE); dim(x) <- c(2,2); names(x) <- c('p','q','r','s'); dim(x) <- NULL; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-49
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); class(x) <- 'noquote'; dim(x) <- c(1,4); x <- cbind(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-50
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); names(x) <- c('p','q','r','s'); class(x) <- 'noquote'; x <- x[2:1]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-51
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(TRUE,FALSE,NA,TRUE); dim(x) <- 4; names(x) <- c('p','q'); x <- noquote(x); x <- toupper(x); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-52
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c('b',NA,'a','aa'); x <- noquote(x, right = TRUE); dim(x) <- c(2,2); x <- substring(x, 1); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-53
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- c(1.5,NA,-1,3); dim(x) <- c(2,2); x <- noquote(x, right = TRUE); x <- sub('a','b',x); x <- x[2:1]; at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- attributes-54
at <- function(v) { cat(names(attributes(v)), '|', class(v), '|', typeof(v), '\n'); print(v) }
tryCatch({ x <- 4:1; class(x) <- 'noquote'; x <- union(x, 'a'); at(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-1
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(matrix(1:4, 2, dimnames = list(c('r', 's'), NULL)), right = TRUE)); show(sort(x, decreasing = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-2
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote('abc', right = TRUE)); show(c(x, 'z')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-3
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(b = 2, a = 1), TRUE); show(sprintf('%s', x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-4
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(b = 2, a = 1)); show(unlist(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-5
tryCatch({ x <- noquote(c(b = 2, a = 1)); print(x, FALSE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-6
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(a = 'x'), right = TRUE)); show(trimws(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-7
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(array(1:2, 2, list(c('a', 'b')))); show(order(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-8
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = c(b = 2, a = 1)); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(as.character(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-9
tryCatch({ x <- noquote(noquote(c(TRUE, NA)), TRUE); print(NA, x = x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-10
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = c('b', NA, 'a')); show({ x[1] <- 9; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-11
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(b = 'a', d = 'c'), right = TRUE)); show({ x[5] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-12
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(a = 'x')); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(max(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-13
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c('a"b', 'x\ny')), TRUE); show(sort(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-14
tryCatch({ x <- noquote(c(b = 'a', d = 'c')); print(x, right = 3, dig = 2L) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-15
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(1.5, NA, 0.123456789)), TRUE); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(is.character(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-16
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(character(0), TRUE); show({ dim(x) <- c(1, length(x)); x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-17
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(1.5, NA, 0.123456789), right = TRUE)); show(unique(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-18
tryCatch({ x <- noquote(noquote(c(b = 2, a = 1), right = TRUE)); print(x, NULL, 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-19
tryCatch({ x <- noquote(noquote(character(0), right = TRUE)); print(x, max = 0, 2L, NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-20
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(array(c('u', 'v'), 2), TRUE); show(as.vector(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-21
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c('a"b', 'x\ny'), TRUE); show(sort(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-22
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(b = 2, a = 1)); show(grepl('a', x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-23
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- structure(c('a"b', 'x\ny'), class = 'noquote'); show(rep(x, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-25
tryCatch({ x <- structure('abc', class = 'noquote'); print(x, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-26
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(matrix(c('a', 'bb', NA, 'd'), 2)); show(sprintf('%s', x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-27
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(1i, 2 + 1i), TRUE); show(substr(x, 1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-28
tryCatch({ x <- noquote(noquote(c('b', NA, 'a')), TRUE); print(x, 'T', qu = 3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-29
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(matrix(c('a', 'bb', NA, 'd'), 2)), TRUE); show(sort(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-30
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(1.5, NA, 0.123456789), right = TRUE)); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(substr(x, 1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-31
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(a = 'x'), TRUE); show(substring(x, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-32
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- structure(c('b', NA, 'a'), class = 'noquote'); show(inherits(x, 'noquote')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-33
tryCatch({ x <- noquote(right = TRUE, obj = c(a = 'x')); print(x, quote = FALSE, c(FALSE, TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-34
tryCatch({ x <- noquote(noquote('abc', right = TRUE)); print(x, right = 0) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-35
tryCatch({ x <- structure(character(0), class = 'noquote'); print(x, 'a') }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-36
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = matrix(1:4, 2, dimnames = list(c('r', 's'), NULL))); show(substring(x, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-37
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(TRUE, NA), right = TRUE)); show({ dim(x) <- c(1, length(x)); x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-38
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(character(0), TRUE); show(rev(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-39
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(1i, 2 + 1i)), TRUE); show({ dim(x) <- c(1, length(x)); x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-40
tryCatch({ x <- noquote(array(1:2, 2, list(c('a', 'b')))); print(x, right = 2L, NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-41
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- structure(c(TRUE, NA), class = 'noquote'); show(x[1]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-42
tryCatch({ x <- noquote(right = TRUE, obj = c(' p ', 'Q')); print(x, 0, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-43
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote('abc'); show(substring(x, 2, 2:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-44
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(noquote(c(b = 'a', d = 'c'), right = TRUE)); show(sprintf('%s', x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-45
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(1i, 2 + 1i), TRUE); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(class(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-46
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = c(1i, 2 + 1i)); show(max(x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-47
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c(TRUE, NA)); names(x) <- rep(c('u', 'v'), length.out = length(x)); show(identical(x, noquote(x))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-48
tryCatch({ x <- noquote(noquote(character(0), right = TRUE)); print(x, NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-49
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = c(b = 'a', d = 'c')); show(x == 'a') }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-50
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = 3L); names(x) <- rep(c('u', 'v'), length.out = length(x)); show({ dim(x) <- NULL; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-51
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(c('a"b', 'x\ny'), TRUE); names(x) <- rep(c('u', 'v'), length.out = length(x)); show({ x[['b']] <- 'q'; x }) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-52
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ x <- noquote(right = TRUE, obj = array(1:2, 2, list(c('a', 'b')))); show(rep(x, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-53
tryCatch({ x <- noquote(noquote(3L, right = TRUE)); print(max = c(FALSE, TRUE), 0, x = x, max = 'a') }, error = function(e) cat(conditionMessage(e), "\n"))
#-- print-54
tryCatch({ x <- noquote('abc'); print(x, 0) }, error = function(e) cat(conditionMessage(e), "\n"))
