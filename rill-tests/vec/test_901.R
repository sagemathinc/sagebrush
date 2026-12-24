#-- basic
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(1:3, c("a", "b", "c")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(c(x = 1, y = 2), c("p", "q")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(1, "b"), c("u", "v")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:3, c("a", "b", "c"))), error = function(e) paste("error:", conditionMessage(e)))
#-- object-types
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(c(TRUE, NA), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(c(1.5, 2), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(c(1i, 2), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(c("u", "v"), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(as.Date(c("2020-01-01", "2020-01-02")), c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(factor(c("u", "v")), c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(factor(c("u", "v")), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- object-null
tryCatch(setNames(NULL, "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(NULL, NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(NULL, character(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(NULL, c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(NULL, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(NULL, list()), error = function(e) paste("error:", conditionMessage(e)))
#-- object-length-zero
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(character(0), character(0))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(character(0), character(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(integer(0), NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(integer(0), "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(list(), character(0))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(), character(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(), "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(integer(0), list())), error = function(e) paste("error:", conditionMessage(e)))
#-- object-data-frame
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(data.frame(x = 1:2, y = 3:4), c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(data.frame(x = 1:2, y = 3:4), c("a", "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(data.frame(x = 1:2, y = 3:4), c("a", "b", "c")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(data.frame(x = 1:2, y = 3:4), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(data.frame(x = 1:2, y = 3:4), 1:2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(dim(setNames(data.frame(), character(0))), error = function(e) paste("error:", conditionMessage(e)))
#-- object-matrix
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(matrix(1:4, 2), c("a", "b", "c", "d")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(matrix(1:4, 2), c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(matrix(1:4, 2), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(matrix(1:4, 2, dimnames = list(c("r", "s"), NULL)), c("a", "b", "c", "d"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(matrix(1:4, 2), letters[1:5]), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(setNames(matrix(1:4, 2), letters[1:4]), NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- object-one-d-array
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(table(c("u", "v", "v")), c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(table(c("u", "v", "v")), c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-null
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(c(a = 1, b = 2), NULL)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(list(a = 1, b = 2), NULL)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:2, NULL)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(factor(c(a = "u")), NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-language
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(1:2, function(...) 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, new.env()), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:3, y ~ x)), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-na-empty
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c("a", NA))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("a", NA)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("", "")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:2, c("", ""))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:2, NA)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:2, c(NA, 1))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:2, c(NaN, Inf))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(1, 2), c("a", NA)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(1, 2), c("", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("a", "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("a b", "`x`")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(list(1, 2), c("a b", "é")), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-attributes
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(x = "a", y = "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(1:4, matrix(letters[1:4], 2))), error = function(e) paste("error:", conditionMessage(e)))
#-- object-missing
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(setNames(nm = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = 1:3)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = c(1.5, 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = c(x = "a", y = "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = factor(c("z", "y")))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = list("a", 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(nm = NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = character(0))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = c("a", NA))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(see(setNames(nm = matrix(c("a", "b"), 1))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(, c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-missing
tryCatch(setNames(1:2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(c(a = 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(object = 1), error = function(e) paste("error:", conditionMessage(e)))
#-- attributes-kept
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(names(attributes(setNames(factor(c("u", "v")), c("a", "b")))), error = function(e) paste("error:", conditionMessage(e)))
#-- caller-unchanged
x <- c(p = 1, q = 2)
tryCatch(setNames(x, c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
x
nm <- c(k = "a", l = "b")
tryCatch(setNames(1:2, nm), error = function(e) paste("error:", conditionMessage(e)))
nm
#-- own-replacement-method
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
`names<-.ownA` <- function(x, value, ...) { cat("own method, value of type", typeof(value), "length", length(value), "\n"); attr(x, "tag") <- value; x }
x <- structure(list(1, 2), class = "ownA")
r <- tryCatch(setNames(x, c("a", "b")), error = e)
print(tryCatch(attr(r, "tag"), error = e))
print(is.null(attr(r, "names")))
r <- tryCatch(setNames(x, NULL), error = e)
r <- tryCatch(setNames(x, 1:2), error = e)
print(attr(r, "tag"))
#-- own-as-character
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
as.character.ownB <- function(x, ...) { cat("own as.character\n"); paste0("<", unclass(x), ">") }
v <- structure(1:2, class = "ownB")
tryCatch(see(setNames(3:4, v)), error = e)
tryCatch(see(setNames(list(1, "a"), v)), error = e)
#-- own-length
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
length.ownC <- function(x, ...) 5L
v <- structure(1:2, class = "ownC")
r <- tryCatch(setNames(v, c("a", "b", "c")), error = e)
tryCatch(see(unclass(r)), error = e)
tryCatch(see(setNames(1:3, structure(c("a", "b"), class = "ownC"))), error = e)
#-- lazy-order
tryCatch(setNames({cat("object\n"); 1:2}, {cat("nm\n"); c("a", "b")}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(nm = {cat("nm\n"); c("a", "b")}, object = {cat("object\n"); 1:2}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames({cat("object\n"); NULL}, {cat("nm\n"); NULL}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames({cat("object\n"); 1:2}, {cat("nm\n"); NULL}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-object-missing
tryCatch(setNames(nm = {cat("nm\n"); c("a", "b")}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-sees-changes
x <- 1:2
tryCatch(setNames(x, {x <- 5:6; c("a", "b")}), error = function(e) paste("error:", conditionMessage(e)))
x
y <- c("a", "b")
tryCatch(setNames({y <- c("c", "d"); 1:2}, y), error = function(e) paste("error:", conditionMessage(e)))
#-- in-sapply
tryCatch(sapply(setNames(nm = c("a", "bb")), nchar), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(lapply(setNames(1:2, c("p", "q")), function(i, ...) i * 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(unlist(setNames(list(1:2, 3), c("p", "q"))), error = function(e) paste("error:", conditionMessage(e)))
#-- setnames-argument-names
tryCatch(setNames(nm = c("a", "b"), 1:2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(c("a", "b"), object = 1:2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(obj = 1:2, n = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, names = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, c("a", "b"), 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(setNames(1:2, NM = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
