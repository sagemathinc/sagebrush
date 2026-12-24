# More of kronecker(), arrayInd(), rapply() and round(digits = NULL): order of evaluation, infinite extents, empty results.
#-- more-1
tryCatch({print(arrayInd(1:3, c(2, Inf)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-2
tryCatch({print(arrayInd(c(1,2), c(Inf,2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-4
tryCatch({print(arrayInd(1, c(1,Inf,2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-5
tryCatch({print(arrayInd(1:7, c(2, Inf, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-6
tryCatch({print(arrayInd(Inf, c(2,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-7
tryCatch({print(arrayInd(3.7, c(2,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-8
tryCatch({print(arrayInd(-3.7, c(2,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-9
tryCatch({print(arrayInd(1:3, c(2.5,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-10
tryCatch({print(arrayInd(1:3, c(0L,3L)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-11
tryCatch({print(arrayInd(1:3, c(0,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-12
tryCatch({print(arrayInd(1:3, c(-2,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-13
tryCatch({print(arrayInd(1:3, c(-2L,3L)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-14
tryCatch({print(arrayInd(1, 5e-324))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-15
tryCatch({print(arrayInd(TRUE, c(2L,2L)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-16
tryCatch({print(arrayInd(integer(0), c(2,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-17
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames="TRUE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-18
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames="T"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-19
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames="FALSE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-20
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames="no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-21
tryCatch({print(kronecker(1, 1:2, make.dimnames="TRUE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-22
tryCatch({print(kronecker(1, 1:2, make.dimnames="no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-23
tryCatch({print(kronecker(1, 1:2, make.dimnames=NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-24
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames=NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-25
tryCatch({print(kronecker(1, c(a=1,b=2), make.dimnames="TRUE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-26
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames=1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-27
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames=NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-28
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames=c(TRUE,FALSE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-29
tryCatch({print(kronecker(c(a=1), 1:2, make.dimnames=list(TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-30
tryCatch({print(kronecker(1, 1:2, make.dimnames=list(TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-31
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(kronecker(g("X",1), g("Y",1:2), g("F","+"), g("m",FALSE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-32
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(kronecker(g("X",1), g("Y",1:2), stop("F"), stop("m")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-33
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(kronecker(g("X",1), stop("Y"), stop("F"), stop("m")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-34
tryCatch({print(kronecker(1:2, 1:2, FUN=5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-35
tryCatch({print(kronecker(1:2, 1:2, FUN=TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-36
tryCatch({print(kronecker(1:2, 1:2, FUN=list(sum)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-37
tryCatch({print(kronecker(1:2, 1:2, FUN=c("+","-")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-38
tryCatch({print(kronecker(1:2, 1:2, FUN="nosuch"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-39
tryCatch({print(kronecker(1:2, 1:2, FUN=NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-40
tryCatch({print(kronecker(1:2, 1:2, FUN=quote(a)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-41
tryCatch({kronecker(array(1:2, 2, list(c("a","b"))), 1:2, FUN=function(x, y, ...) {print(names(x)); print(names(y)); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-42
tryCatch({kronecker(1:2, array(1:2, 2, list(c("a","b"))), FUN=function(x, y, ...) {print(names(x)); print(names(y)); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-43
tryCatch({kronecker(array(1:2, 2), 1:2, FUN=function(x, y, ...) {print(attributes(x)); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-44
tryCatch({kronecker(array(1:2, 2, list(z=c("a","b"))), 1:2, FUN=function(x, y, ...) {print(attributes(x)); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-45
tryCatch({kronecker(array(1:2, c(2,1), list(c("a","b"),"c")), 1:2, FUN=function(x, y, ...) {print(attributes(x)); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-46
tryCatch({print(kronecker(array(1:2, 2, list(c("a","b"))), 1:2, FUN=function(x, y, ...) {x*y}, make.dimnames=TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-47
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",1), g("f",sum), g("c","ANY"), g("d",NULL), g("h","list")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-48
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",list(1)), g("f",function(x, ...) x), g("c","ANY"), g("d",NULL), g("h","list")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-49
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",list(1)), g("f",function(x, ...) x), g("c","ANY"), g("d",NULL), g("h","unlist")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-50
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",list(1)), g("f",function(x, ...) x), g("c","ANY"), g("d",NULL), g("h","replace")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-51
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",list(1)), g("f",5), g("c","ANY"), g("d",NULL), g("h","replace")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-52
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",1), g("f",5), g("c",3), g("d",NULL), g("h","replace")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-53
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",list(1)), g("f",sum), g("c",3), g("d",NULL), g("h","replace")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-54
tryCatch({g <- function(n, v) {cat(n, ""); v}; print(rapply(g("o",1), g("f",sum), g("c",3), g("d",NULL), g("h","zz")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-55
tryCatch({print(rapply(1, how="zz"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-56
tryCatch({print(rapply(1, stop("f"), how="zz"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-57
tryCatch({print(rapply(1, stop("f")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-58
tryCatch({print(rapply(1, sum, stop("c")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-59
tryCatch({print(rapply(1, sum, deflt=stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-60
tryCatch({print(rapply(1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-61
tryCatch({print(rapply(list(1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-62
tryCatch({print(kronecker(c(a=1), 1:2, stop("F"), "TRUE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-63
tryCatch({kronecker(c(a=1), 1:2, make.dimnames="TRUE", FUN=function(x,y,...) {cat("called\n"); x*y})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-64
tryCatch({print(kronecker(1:2, 1:2, FUN=quote(a+b)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-65
tryCatch({print(kronecker(1:2, 1:2, FUN=NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-66
tryCatch({print(attributes(kronecker(matrix(0,0,2,dimnames=list(NULL,c("a","b"))), 1:2, make.dimnames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-67
tryCatch({print(attributes(kronecker(matrix(0,2,0,dimnames=list(c("a","b"),NULL)), 1:2, make.dimnames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-68
tryCatch({print(attributes(kronecker(matrix(0,0,0), c(a=1), make.dimnames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-69
tryCatch({print(attributes(kronecker(matrix(0,0,1,dimnames=list(NULL,"a")), matrix(0,1,0,dimnames=list("b",NULL)), make.dimnames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-70
tryCatch({print(dim(kronecker(matrix(0,0,1000), matrix(0,0,1000))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-71
tryCatch({print(dim(kronecker(matrix(0,0,3), matrix(0,2,3))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-72
tryCatch({print(dim(kronecker(matrix(0,0,40000), matrix(0,0,50000))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-73
tryCatch({print(kronecker(c(a=1)[0], 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-74
tryCatch({print(attributes(arrayInd(integer(0), c(2,3), useNames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-75
tryCatch({print(attributes(arrayInd(integer(0), c(2,3), list(c("a","b"), NULL), useNames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-76
tryCatch({print(attributes(arrayInd(integer(0), c(2,3,4), list(c("a","b"), NULL, NULL), useNames=TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-77
tryCatch({print(arrayInd(5, c(Inf,Inf,Inf)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-78
tryCatch({print(arrayInd(1.5, c(Inf,3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-79
tryCatch({print(arrayInd(1:3, c(2.5,Inf)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-80
tryCatch({print(round(NA, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-81
tryCatch({print(round(1.5, integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-82
tryCatch({print(round(numeric(0), integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-83
tryCatch({print(round(numeric(0), numeric(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-84
tryCatch({print(round(1.5, NULL, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-85
tryCatch({print(round(1:3, character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-86
tryCatch({print(round("a", list()))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-87
tryCatch({print(signif(1.5, integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-88
tryCatch({print(signif("a", character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-89
tryCatch({print(round(matrix(1:4,2), NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-90
tryCatch({f <- function(d) round(1.5, d); print(f(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- more-91
tryCatch({print(sapply(1:2, round, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
