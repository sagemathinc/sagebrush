#-- arrayind-1
tryCatch({print(arrayInd(5, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-2
tryCatch({print(arrayInd(1:6, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-3
tryCatch({print(arrayInd(c(1, 24), c(2, 3, 4)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-4
tryCatch({print(arrayInd(5, 6))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-5
tryCatch({print(arrayInd(7, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-6
tryCatch({print(arrayInd(0, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-7
tryCatch({print(arrayInd(-1, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-8
tryCatch({print(arrayInd(NA, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-9
tryCatch({print(arrayInd(c(1L, NA), c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-10
tryCatch({print(arrayInd(integer(0), c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-11
tryCatch({print(arrayInd(5, c(2, 3), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-12
tryCatch({print(arrayInd(5, c(2, 3), list(c("a", "b"), c("x", "y", "z"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-13
tryCatch({print(arrayInd(5, c(2, 3), list(c("a", "b"), c("x", "y", "z")), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-14
tryCatch({print(arrayInd(c(1, 5), c(2, 3), list(c("a", "b"), NULL), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-15
tryCatch({print(arrayInd(c(1, 5), c(2, 3), list(r = c("a", "b"), k = c("x", "y", "z")), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-16
tryCatch({print(arrayInd(c(1, 5), c(2, 3), list(NULL, c("x", "y", "z")), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-17
tryCatch({print(arrayInd(c(1, 5), c(2, 3), NULL, useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-18
tryCatch({print(arrayInd(c(a = 1, b = 5), c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-19
tryCatch({print(arrayInd(c(1, 5, 7), c(2, 2, 2), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-20
tryCatch({print(typeof(arrayInd(5, c(2, 3))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-21
tryCatch({print(arrayInd(which.max(matrix(c(1, 9, 3, 4), 2)), c(2, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-22
tryCatch({m <- matrix(c(3, 8, 1, 9, 2, 7), 2); print(arrayInd(which.max(m), dim(m)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-23
tryCatch({print(arrayInd(5.9, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-24
tryCatch({print(arrayInd("5", c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-25
tryCatch({print(arrayInd(TRUE, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-26
tryCatch({print(arrayInd(5, integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-27
tryCatch({print(arrayInd(5, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-28
tryCatch({print(arrayInd(5, c(0, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-29
tryCatch({print(arrayInd(5, c(2.7, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-30
tryCatch({print(arrayInd(5, c(NA, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-31
tryCatch({print(arrayInd())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-32
tryCatch({print(arrayInd(5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-33
tryCatch({print(arrayInd(matrix(1:4, 2), c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-34
tryCatch({print(arrayInd(5, c(2, 3), 1, 2, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-35
tryCatch({print(arrayInd(1:2, c(1, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-1
tryCatch({print(kronecker(1:2, 1:3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-2
tryCatch({print(kronecker(matrix(1:4, 2), matrix(1, 2, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-3
tryCatch({print(matrix(1:4, 2) %x% diag(2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-4
tryCatch({print(diag(2) %x% matrix(1:4, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-5
tryCatch({print(kronecker(diag(2), matrix(1:2, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-6
tryCatch({print(kronecker(matrix(1:4, 2), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-7
tryCatch({print(kronecker(2, matrix(1:4, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-8
tryCatch({print(kronecker(1:2, 1:2, "+"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-9
tryCatch({print(kronecker(1:2, 1:2, FUN = "-"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-10
tryCatch({print(kronecker(1:2, 1:2, function(x, y) x * 10 + y))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-11
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(a, a))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-12
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(a, a, make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-13
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(a, diag(2), make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-14
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)); print(kronecker(a, a, make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-15
tryCatch({print(kronecker(c(a = 1, b = 2), c(x = 1, y = 2), make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-16
tryCatch({print(kronecker(array(1:8, c(2, 2, 2)), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-17
tryCatch({print(kronecker(array(1:4, c(2, 1, 2)), matrix(1:2, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-18
tryCatch({print(dim(kronecker(array(1:8, c(2, 2, 2)), array(1:8, c(2, 2, 2)))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-19
tryCatch({print(typeof(kronecker(1:2, 1:2))); print(typeof(kronecker(1:2, c(1, 2))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-20
tryCatch({print(kronecker(c(TRUE, FALSE), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-21
tryCatch({print(kronecker(1:2, "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-22
tryCatch({print(kronecker("a", "b", paste))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-23
tryCatch({print(kronecker(c("a", "b"), c("x", "y"), paste0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-24
tryCatch({print(kronecker(1:2, 1:2, paste, sep = "-"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-25
tryCatch({print(kronecker(numeric(0), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-26
tryCatch({print(kronecker(matrix(0, 0, 2), matrix(1, 2, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-27
tryCatch({print(kronecker(NULL, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-28
tryCatch({print(kronecker(1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-29
tryCatch({print(kronecker())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-30
tryCatch({print(kronecker(1:2, c(NA, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-31
tryCatch({print(kronecker(c(1i, 2), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-32
tryCatch({print(kronecker(1:2, 1:2, sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-33
tryCatch({print(kronecker(X = 1:2, Y = 1:2, FUN = "nosuch"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-34
tryCatch({print(1:3 %x% 1:2)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-35
tryCatch({print(c(1, 2) %x% t(c(1, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-36
tryCatch({print(sum(diag(3) %x% diag(3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-37
tryCatch({`%x%` <- function(a, b) "mine"; print(1 %x% 2)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-1
tryCatch({print(rapply(list(1, 2, "a"), function(x, ...) x * 2, classes = "numeric", how = "unlist"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-2
tryCatch({print(rapply(list(1, 2, "a"), function(x, ...) x * 2, classes = "numeric", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-3
tryCatch({print(rapply(list(1, 2, "a"), function(x, ...) x * 2, classes = "numeric", how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-4
tryCatch({print(rapply(list(a = 1, b = list(c = 2, d = "x")), function(x, ...) x + 1, classes = "numeric", deflt = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-5
tryCatch({print(rapply(list(a = 1, b = list(c = 2, d = "x")), function(x, ...) x + 1, classes = "numeric", deflt = NA, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-6
tryCatch({print(rapply(list(a = 1, b = list(c = 2, d = "x")), function(x, ...) x + 1, classes = "numeric", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-7
tryCatch({print(rapply(list(a = 1:3, b = letters[1:2]), length))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-8
tryCatch({print(rapply(list(a = 1:3, b = letters[1:2]), length, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-9
tryCatch({print(rapply(list(1:3, 4:6), sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-10
tryCatch({print(rapply(list(a = 1:3, b = list(4:6)), function(x, k) sum(x) * k, k = 10))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-11
tryCatch({print(rapply(list(1L, 2.5, TRUE), function(x, ...) "hit", classes = c("integer", "logical"), deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-12
tryCatch({print(rapply(list(1L, 2.5), function(x, ...) "hit", classes = "numeric", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-13
tryCatch({print(rapply(list(1L, 2.5), function(x, ...) "hit", classes = "double", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-14
tryCatch({print(rapply(list(1L, 2.5), function(x, ...) "hit", classes = "ANY", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-15
tryCatch({print(rapply(list(matrix(1:4, 2)), function(x, ...) "hit", classes = "matrix", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-16
tryCatch({print(rapply(list(matrix(1:4, 2)), function(x, ...) "hit", classes = "integer", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-17
tryCatch({print(rapply(list(factor("a")), function(x, ...) "hit", classes = "factor", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-18
tryCatch({print(rapply(list(factor("a")), function(x, ...) "hit", classes = "integer", deflt = "no"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-19
tryCatch({print(rapply(list(NULL, 1), function(x, ...) "hit", how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-20
tryCatch({print(rapply(list(NULL, 1), function(x, ...) "hit", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-21
tryCatch({print(rapply(list(NULL, 1), function(x, ...) "hit", classes = "NULL", how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-22
tryCatch({print(rapply(list(), function(x, ...) 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-23
tryCatch({print(rapply(list(), function(x, ...) 1, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-24
tryCatch({print(rapply(list(list()), function(x, ...) 1, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-25
tryCatch({print(rapply(1:3, function(x, ...) x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-26
tryCatch({print(rapply("a", function(x, ...) x, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-27
tryCatch({print(rapply(NULL, function(x, ...) x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-28
tryCatch({print(rapply(list(1), "sqrt"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-29
tryCatch({print(rapply(list(4), sqrt, how = "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-30
tryCatch({print(rapply(list(4), sqrt, how = "rep"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-31
tryCatch({print(rapply(list(4), sqrt, how = c("list", "unlist")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-32
tryCatch({print(rapply(list(1, "a"), nchar, classes = "character", deflt = 0L))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-33
tryCatch({print(rapply(list(1, "a"), nchar, classes = "character", deflt = c(8, 9)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-34
tryCatch({print(rapply(list(1, "a"), nchar, classes = "character", deflt = NULL, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-35
tryCatch({print(rapply(list(1, "a"), nchar, "character"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-36
tryCatch({print(rapply(list(a = 1, a = list(b = 2, b = 3)), function(x, ...) x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-37
tryCatch({print(rapply(data.frame(a = 1:2, b = c("x", "y")), function(x, ...) x * 2, classes = "integer", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-38
tryCatch({print(rapply(data.frame(a = 1:2, b = c(1.5, 2)), mean))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-39
tryCatch({print(rapply(list(sum, 1), function(x, ...) "f", classes = "function", deflt = "n"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-40
tryCatch({print(rapply(list(quote(a), 1), function(x, ...) "s", classes = "name", deflt = "n"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-41
tryCatch({print(rapply(list(1, 2), function(x, ...) NULL, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-42
tryCatch({print(rapply(list(1, 2), function(x, ...) NULL, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-43
tryCatch({print(rapply(list(1, 2), function(x, ...) stop("in f")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-44
tryCatch({print(rapply(list(1, 2), nosuch))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-45
tryCatch({print(rapply(list(1, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-46
tryCatch({print(rapply(list(1, 2), 5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-47
tryCatch({print(rapply())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-48
tryCatch({print(rapply(list(1, 2), function(x, ...) {cat("call", x, "\n"); x}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-49
tryCatch({print(rapply(list(c(a = 1, b = 2), z = c(c = 3)), function(x, ...) x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-50
tryCatch({print(rapply(list(c(a = 1, b = 2), z = c(c = 3)), function(x, ...) x, how = "unlist", classes = "ANY"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-51
tryCatch({x <- structure(list(a = 1), class = "foo"); print(class(rapply(x, function(x, ...) x, how = "replace")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-52
tryCatch({x <- list(a = 1, b = "z"); attr(x, "k") <- 5; print(rapply(x, function(x, ...) x, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-53
tryCatch({x <- list(a = 1, b = "z"); attr(x, "k") <- 5; print(rapply(x, function(x, ...) x, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-54
tryCatch({print(rapply(list(as.Date(0)), function(x, ...) "d", classes = "Date", deflt = "n"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-55
tryCatch({print(rapply(list(1, 2, 3), function(x, ...) x, classes = character(0), deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-56
tryCatch({print(rapply(list(1, 2, 3), function(x, ...) x, classes = NA, deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-57
tryCatch({print(rapply(list(1, 2, 3), function(x, ...) x, classes = 1, deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-58
tryCatch({f <- function(x, ...) rapply(x, function(v, ...) v + 1, how = "list"); print(f(list(1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-59
tryCatch({print(rapply(list(1, list(2, list(3))), function(x, ...) x * 10, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-60
tryCatch({print(rapply(list(1.234, "b", 2.345), round, classes = "numeric", how = "replace", digits = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-1
tryCatch({print(embed(1:5, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-2
tryCatch({print(embed(1:5, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-3
tryCatch({print(embed(1:5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-4
tryCatch({print(embed(1:5, 5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-5
tryCatch({print(embed(1:5, 6))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-6
tryCatch({print(embed(1:5, 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-7
tryCatch({print(embed(1:5, -1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-8
tryCatch({print(embed(1:5, NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-9
tryCatch({print(embed(matrix(1:10, 5), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-10
tryCatch({print(embed(matrix(1:10, 5), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-11
tryCatch({print(embed(matrix(1:10, 5), 5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-12
tryCatch({print(embed(matrix(1:10, 5), 6))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-13
tryCatch({print(embed(matrix(1:10, 5), 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-14
tryCatch({print(embed(matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-15
tryCatch({print(embed(matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-16
tryCatch({print(embed(c(a = 1, b = 2, c = 3), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-17
tryCatch({print(embed(letters[1:4], 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-18
tryCatch({print(embed(c(1.5, NA, 3), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-19
tryCatch({print(embed(1:5, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-20
tryCatch({print(embed(1:5, 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-21
tryCatch({print(embed(factor(c("a", "b", "c")), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-22
tryCatch({print(embed(data.frame(a = 1:3), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-23
tryCatch({print(embed(integer(0), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-24
tryCatch({print(embed(NULL, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-25
tryCatch({print(embed())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-26
tryCatch({print(embed(array(1:8, c(2, 2, 2)), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-27
tryCatch({print(embed(c(TRUE, FALSE, TRUE), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-28
tryCatch({print(embed(1:3, 2, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-29
tryCatch({print(embed(as.Date(0:3), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-30
tryCatch({print(embed(sum, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-31
tryCatch({print(typeof(embed(1:5, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-32
tryCatch({x <- c(2, 4, 6, 8); e <- embed(x, 2); print(e[, 1] - e[, 2])}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-33
tryCatch({print(rowMeans(embed(1:6, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-1
tryCatch({m <- matrix(c(1, 9, 3, 4, 5, 6), 2); print(max.col(m, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-2
tryCatch({m <- matrix(c(1, 9, 3, 4, 5, 6), 2); print(max.col(m, "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-3
tryCatch({m <- matrix(c(1, 1, 1, 0, 1, 0), 2); print(max.col(m, "first")); print(max.col(m, "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-4
tryCatch({m <- matrix(c(1, 1, 1, 0, 1, 0), 2); print(max.col(m, ties.method = "f"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-5
tryCatch({m <- matrix(c(1, 1, 1, 0, 1, 0), 2); print(max.col(m, "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-6
tryCatch({m <- matrix(c(1, 1, 1, 0, 1, 0), 2); print(max.col(m, c("first", "last")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-7
tryCatch({m <- matrix(c(1, NA, 3, 4, 5, 6), 2); print(max.col(m, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-8
tryCatch({m <- matrix(c(1, NaN, 3, 4, 5, 6), 2); print(max.col(m, "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-9
tryCatch({m <- matrix(c(1, Inf, Inf, 4, 5, Inf), 2); print(max.col(m, "first")); print(max.col(m, "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-10
tryCatch({m <- matrix(c(-Inf, -Inf, -Inf, -Inf), 2); print(max.col(m, "first")); print(max.col(m, "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-11
tryCatch({m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL)); print(max.col(m, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-12
tryCatch({print(max.col(1:3, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-13
tryCatch({print(max.col(c(a = 1), "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-14
tryCatch({print(max.col(matrix(c(TRUE, FALSE, TRUE, TRUE), 2), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-15
tryCatch({print(max.col(matrix(0, 2, 0), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-16
tryCatch({print(max.col(matrix(0, 0, 2), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-17
tryCatch({print(max.col(data.frame(a = c(1, 5), b = c(3, 2)), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-18
tryCatch({print(max.col(NULL, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-19
tryCatch({print(max.col(5, "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-20
tryCatch({print(max.col(array(1:8, c(2, 2, 2)), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-21
tryCatch({print(max.col())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-22
tryCatch({print(max.col(matrix(c(1, 5, 9, 2), 2), NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-23
tryCatch({print(max.col(matrix(c(1, 5, 9, 2), 2), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-24
tryCatch({print(max.col(matrix(c(1, 1 + 1e-6, 1, 1), 2), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-25
tryCatch({print(max.col(matrix(c(1, 1 + 1e-6), 1), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-26
tryCatch({print(max.col(matrix(c(1, 1 + 1e-5), 1), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-27
tryCatch({print(max.col(matrix(c(1, 1 + 2e-5), 1), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-28
tryCatch({print(max.col(matrix(c(1, 1 + 1e-6), 1), "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-29
tryCatch({print(max.col(matrix(c(1 + 1e-6, 1), 1), "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-30
tryCatch({print(max.col(matrix(c(1e6, 1e6 + 1), 1), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-31
tryCatch({print(max.col(matrix(c(1e6 + 1, 1e6), 1), "last"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-32
tryCatch({print(max.col(matrix(c(1e-9, 2e-9), 1), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-33
tryCatch({print(max.col(matrix(c(1, 9, 3, 4), 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-34
tryCatch({set.seed(1); x <- max.col(matrix(c(1, 9, 3, 4), 2)); print(runif(1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-35
tryCatch({print(max.col(-matrix(c(1, 9, 3, 4), 2), "first"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-36
tryCatch({print(typeof(max.col(matrix(1:4, 2), "first")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-38
tryCatch({print(attributes(kronecker(matrix(1:2, 1), 1:3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-39
tryCatch({print(attributes(kronecker(diag(2), diag(2), make.dimnames = TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-40
tryCatch({a <- matrix(1:4, 2, dimnames = list(r = c("a", "b"), k = c("c", "d"))); print(attributes(kronecker(a, a, make.dimnames = TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-41
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(a, 1:2, make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-42
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(c(z = 1), a, make.dimnames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-43
tryCatch({print(kronecker(1:2, 1:3, function(x, y) {print(x); print(y); print(attributes(x)); x + y}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-44
tryCatch({print(kronecker(matrix(1:2, 1), 1:3, function(x, y) {print(x); print(y); print(attributes(x)); x + y}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-45
tryCatch({a <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))); print(kronecker(a, a, function(x, y) {print(attributes(x)); x + y}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-46
tryCatch({print(kronecker(1:2, 1:2, "*", FALSE)); print(kronecker(1:2, 1:2, make = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-47
tryCatch({print(kronecker(1:2, 1:2, "*", NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-48
tryCatch({print(kronecker(1:2, 1:2, "*", foo = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-49
tryCatch({print(kronecker(1:2, 1:2, `*`))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-50
tryCatch({print(kronecker(1:2, 1:2, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-51
tryCatch({print(kronecker(1:2, 1:2, function(x, y) NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-52
tryCatch({print(kronecker(1:3, 1:2, ">"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-53
tryCatch({print(kronecker(NULL, NULL)); print(kronecker(1, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-54
tryCatch({print(kronecker(stop("x"), stop("y")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-55
tryCatch({print(kronecker(1, 2, stop("f")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-56
tryCatch({print(kronecker(matrix(1:2, 1), array(1:8, c(2, 2, 2))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-36
tryCatch({print(arrayInd(5, 6, useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-37
tryCatch({print(arrayInd(NULL, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-38
tryCatch({print(arrayInd(5, 6, list(letters[1:6]), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-39
tryCatch({print(arrayInd(c(1, NA), c(2, 3), list(c("a", "b"), NULL), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-40
tryCatch({print(arrayInd(5, c(2, 3), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-41
tryCatch({print(arrayInd(stop("i"), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-42
tryCatch({print(arrayInd(5, c(2, 3), useNames = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-43
tryCatch({print(arrayInd(5, c(2, 3), list(c("a", "b"), c("x", "y", "z")), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-44
tryCatch({print(arrayInd(Inf, c(2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-45
tryCatch({print(arrayInd(5, c(2, 3), list(a = c("p", "q"), NULL), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-46
tryCatch({print(arrayInd(c(1, 24), c(2, 3, 4), list(c("a", "b"), NULL, NULL), useNames = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-47
tryCatch({print(arrayInd(5L, c(2L, 3L)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-48
tryCatch({print(arrayInd(5, "2"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- arrayind-49
tryCatch({print(arrayInd(3e9, c(1e5, 1e5)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-37
tryCatch({print(max.col(stop("m"), stop("t")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-38
tryCatch({print(max.col(matrix(c(1, Inf, 2, 5), 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-39
tryCatch({print(max.col(matrix(c(-Inf, 1, 2, 5), 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-40
tryCatch({print(max.col(matrix(c(NA, 1, 2, 5), 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-41
tryCatch({print(max.col(matrix(1:3, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-42
tryCatch({print(max.col(matrix(c(1L, 5L, 2L, 3L), 2), "random"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- maxcol-43
tryCatch({print(max.col(matrix(c(1, 5, 2, 3), 2), ties.method = c("random", "first", "last")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-34
tryCatch({print(embed(stop("x"), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-35
tryCatch({print(embed(structure(1:3, k = 1), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-36
tryCatch({print(embed(matrix(c("a", "b", "c", "d"), 2), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-37
tryCatch({print(embed(5, 1)); print(attributes(embed(1:3, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- embed-38
tryCatch({print(embed(1:3, TRUE)); print(embed(1:3, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-61
tryCatch({print(rapply(list(4), "sqrt", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-62
tryCatch({print(rapply(list(4), "sqrt", how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-63
tryCatch({print(rapply(list(4), 5, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-64
tryCatch({print(rapply(list(4), function(x, ...) x, classes = NA, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-65
tryCatch({print(rapply(stop("o"), stop("f"), stop("c"), stop("d"), stop("h")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-66
tryCatch({print(rapply(list(4), stop("f"), stop("c"), stop("d"), stop("h")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-67
tryCatch({print(rapply(list(4), stop("f"), stop("c"), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-68
tryCatch({print(rapply(list(4), sqrt, stop("c"), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-69
tryCatch({print(rapply(list(4), sqrt, deflt = stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-70
tryCatch({print(rapply(list(4), sqrt, deflt = stop("d"), how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-71
tryCatch({print(rapply(3, sqrt, how = "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-72
tryCatch({print(rapply(list(a = list(b = NULL, c = list())), function(x, ...) 1, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-73
tryCatch({print(rapply(list(a = list(b = NULL, c = list())), function(x, ...) 1, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-74
tryCatch({print(rapply(list(a = data.frame(u = 1:2)), function(x, ...) x + 1, how = "list"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-75
tryCatch({print(rapply(list(a = data.frame(u = 1:2)), function(x, ...) x + 1, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-76
tryCatch({x <- list(a = 1, b = 2); rapply(x, function(v, ...) {x <<- 5; v}, how = "list"); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-77
tryCatch({print(rapply(list(1, 2), function(x, ...) if (x == 1) "a" else TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-78
tryCatch({print(rapply(list(1, "a"), function(x, ...) x, classes = c("numeric", "ANY")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-79
tryCatch({print(rapply(list(quote(a + b), y ~ x), function(x, ...) "h", classes = c("call", "formula"), deflt = "n"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-80
tryCatch({print(rapply(list(1, 2), function(x, ...) x, how = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-81
tryCatch({print(rapply(list(1, 2), function(x, ...) x, how = 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-82
tryCatch({print(rapply(list(1, 2, "b"), function(x, y, ...) x + y, "numeric", NULL, "list", 100))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-83
tryCatch({print(rapply(list(a = 1:3, b = 4:6), mean, how = "list")); print(rapply(list(a = c(3, 1)), sort, how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-84
tryCatch({f <- function(x, ...) rapply(x, function(v, ...) list(...)[[1]], how = "unlist", ...); print(f(list(1, 2), 9))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-85
tryCatch({print(rapply(list(1, "a", 2L), function(x, ...) x, classes = c("ANY", "integer"), deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-86
tryCatch({print(rapply(list(1, "a", 2L), function(x, ...) x, classes = c("ANY", "ANY"), deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-87
tryCatch({print(rapply(list(1, "a", 2L), function(x, ...) x, classes = c("integer", "ANY"), deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-88
tryCatch({print(rapply(list(1, "a", 2L), function(x, ...) x, classes = c(a = "ANY"), deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-89
tryCatch({print(rapply(list(1, "a", 2L), function(x, ...) x, classes = NA_character_, deflt = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- rapply-90
tryCatch({print(rapply(list(), sqrt, classes = "x", how = "replace"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-57
tryCatch({print(kronecker(nosuch, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-58
tryCatch({print(1 %x% nosuch)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-59
tryCatch({print(stop("a") %x% 1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-60
tryCatch({print(kronecker(1, stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-61
tryCatch({print(kronecker(1:2, 1:2, function(x, y) x[1:3]))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-62
tryCatch({print(kronecker(1:2, 1:2, function(x, y, z) x + y + z, z = 100))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-63
tryCatch({print(kronecker(1:2, 1:2, function(x, y) stop("in f")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-64
tryCatch({print(kronecker(1:2, 1:2, function(x, y) c(a = 1, b = 2, c = 3, d = 4)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-65
tryCatch({print(kronecker(c(a = 1, b = 2), 1:2, function(x, y) {print(x); x}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-66
tryCatch({x <- c(a = 1, b = 2); print(kronecker(x, x, function(x, y) {print(x); print(y); x * 10 + y}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-67
tryCatch({print(kronecker(c(a = 1, b = 2), c(u = 3, v = 4, w = 5), function(x, y) {print(names(x)); print(names(y)); x * 10 + y}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kronecker-68
tryCatch({print(kronecker(1:3, 1:3)); x <- 1:3; print(x %x% x); print(kronecker(x, x, "-"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- direct-1
f <- function(x) embed(x, 9)
f(1:3)
#-- direct-2
rapply(1, sqrt)
#-- direct-3
x <- matrix(c(4, 9, 2, 3, 5, 7, 8, 1, 6), 3)
at <- arrayInd(which.max(x), dim(x))
cat("largest at row", at[1], "column", at[2], "\n")
print(max.col(x, "first"))
#-- direct-4
x <- c(5, 7, 6, 9, 12, 10)
print(rowMeans(embed(x, 3)))
#-- direct-5
cfg <- list(name = "run", opts = list(tol = 0.001, n = 10, tags = c("a", "b")))
str(rapply(cfg, toupper, classes = "character", how = "replace"))
#-- direct-6
kronecker(1:2, 1:2, "nosuch")
#-- direct-7
arrayInd("a", 3)
#-- mended-embed-matrix-type
typeof(embed(matrix(1:6, 3), 2)); embed(matrix(c(TRUE, FALSE, TRUE), 3), 2); typeof(embed(matrix(1:6, 3), 1)); typeof(embed(1:6, 2)); typeof(embed(matrix("a", 3), 2))
#-- mended-embed-matrix-missing
embed(matrix(c(NA, 1L), 2), 2); embed(matrix(c(NA, TRUE, NaN), 3), 1)
#-- mended-kronecker-names-one-matrix
f <- function(x, y) if (is.null(names(x)) && is.null(names(y))) x + y else x * y; kronecker(c(a = 2), matrix(3), f); kronecker(matrix(3), c(a = 2), f); kronecker(c(a = 2), 3, f); kronecker(3, c(a = 2), f)
#-- mended-kronecker-names-one-extent
f <- function(x, y) if (is.null(names(x))) x + y else x * y; a <- array(2, 1, list("a")); kronecker(a, array(3, 1), f); kronecker(a, array(3, c(1, 1, 1)), f); kronecker(a, matrix(3), f)
#-- mended-arrayind-fractional
arrayInd(6, c(2, 2.5, 3)); arrayInd(3, c(-2.5, 3)); arrayInd(1:12, c(2.9, 2.2, 3)); arrayInd(5, c(0.5, 3))
#-- mended-arrayind-fractional-many
set.seed(1); for (i in 1:60) {d <- round(runif(sample(2:4, 1), -3, 6), 1); cat(d, ":", arrayInd(c(1, 2, 5, 7, 13, 40.5, -3), d), "\n")}
#-- mended-arrayind-integer-overflow
suppressWarnings({print(arrayInd(5L, c(100000L, 100000L, 3L))); print(arrayInd(5L, c(100000, 100000, 3))); print(arrayInd(5L, c(46341L, 46341L)))})
#-- mended-arrayind-order
tryCatch(arrayInd("x", stop("dim")), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(arrayInd("x", 3), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(arrayInd("x"), error = function(e) cat(conditionMessage(e), "\n"))
#-- mended-max-col-passed-tie
set.seed(1); max.col(matrix(c(1, 1, 2), 1)); runif(1)
#-- mended-max-col-passed-tie-first
set.seed(1); max.col(matrix(c(1, 1, 2), 1), "first"); max.col(matrix(c(1, 1, 2), 1), "last"); runif(1)
#-- mended-max-col-no-tie
set.seed(1); max.col(matrix(c(1, 5, 2, 7, 3, 9), 2)); max.col(matrix(c(3, 2, 1), 1)); runif(1)
#-- mended-choice-named
tryCatch(max.col(matrix(1), c(a = "random", b = "first", c = "last")), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(rapply(list(4), sqrt, how = c(a = "unlist", b = "replace", c = "list")), error = function(e) cat(conditionMessage(e), "\n")); max.col(matrix(1), c(a = "first"))
#-- mended-max-col-no-rows
max.col(matrix(numeric(), 0, 3), "first"); max.col(matrix(numeric(), 0, 0)); max.col(matrix(numeric(), 2, 0))
#-- mended-strtrim-order
tryCatch(strtrim(sum, stop("width")), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(strtrim("a", stop("width")), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(strtrim("abc"), error = function(e) cat(conditionMessage(e), "\n")); strtrim(x = {cat("x\n"); "abc"}, width = {cat("w\n"); 2}); strtrim(width = {cat("w\n"); 2}, x = {cat("x\n"); "abc"})
#-- mended-strtrim-kinds
strtrim(noquote(c(a = "abc", b = "de")), 1); strtrim(factor("abc"), 2); f <- function(...) strtrim(...); f("abcdef", 3); sapply(c("abc", "de"), strtrim, 2); do.call(strtrim, list("abc", 1))
