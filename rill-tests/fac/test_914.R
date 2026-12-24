#-- af-as-factor-integers
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
print(r(as.factor(1:2)))
#-- af-as-factor-own-functions
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
factor <- function(x, ...) cat("own factor\n"); ordered <- function(x, ...) cat("own ordered\n")
is.factor <- function(x, ...) cat("own is.factor\n"); levels <- function(x, ...) cat("own levels\n")
invisible(r(as.factor(c("b", "a")))); invisible(r(as.ordered(c("b", "a")))); cat("done\n")
#-- af-as-factor-own-class
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
as.factor.mine <- function(x, ...) cat("own as.factor.mine\n")
as.ordered.mine <- function(x, ...) cat("own as.ordered.mine\n")
factor.mine <- function(x, ...) cat("own factor.mine\n")
invisible(r(as.factor(structure(1, class = "mine")))); invisible(r(as.ordered(structure(1, class = "mine"))))
cat("done\n")
#-- af-as-factor-groups
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("a", "b", "a"), levels = c("c", "b", "a"))
print(r(split(1:3, f))); print(r(names(split(1:3, c("b", "a", "b")))))
#-- af-lapply-sees
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
s <- function(x, ...) { cat("sees", class(x), "|", is.null(names(x)), "|", as.integer(x), "|", levels(x), "|",
  length(x), "\n"); as.character(x) }
for (x in list(f, g, o, z, n, g[0])) print(r(lapply(x, s)))
for (x in list(f, g, o, n)) print(r(lapply(x, identity)))
#-- af-sapply-names
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
s <- function(x, ...) { cat("sees", class(x), "|", is.null(names(x)), "|", as.integer(x), "|", levels(x), "|",
  length(x), "\n"); as.character(x) }
for (x in list(f, g, o, z, n, g[0])) print(r(sapply(x, s)))
for (x in list(f, g, o, n)) print(r(sapply(x, identity)))
print(r(sapply(g, as.character, USE.NAMES = FALSE))); print(r(sapply(f, as.character, USE.NAMES = TRUE)))
print(r(sapply(f, as.character, simplify = FALSE)))
print(r(sapply(g, function(x, ...) c(as.character(x), "k"))))
#-- af-vapply-factor-value
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
print(r(vapply(f, identity, factor("a"))))
#-- af-mapply-sees
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
s <- function(x, ...) { cat("sees", class(x), "|", is.null(names(x)), "|", as.integer(x), "|", levels(x), "|",
  length(x), "\n"); as.character(x) }
for (x in list(f, g, o, z, n, g[0])) print(r(mapply(s, x)))
p <- function(x, y, ...) paste(x, y)
print(r(mapply(p, f, 1:4))); print(r(mapply(p, 1:4, f))); print(r(mapply(p, c("p", "q"), o)))
print(r(mapply(p, g, 1:4))); print(r(suppressWarnings(mapply(p, f, 1:3)))); print(r(mapply(p, g, o)))
print(r(mapply(function(x, ...) x, g))); print(r(mapply(function(x, ...) x, o)))
print(r(mapply(s, g, USE.NAMES = FALSE))); print(r(mapply(s, g, SIMPLIFY = FALSE)))
#-- af-map-names
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
s <- function(x, ...) { cat("sees", class(x), "|", is.null(names(x)), "|", as.integer(x), "|", levels(x), "|",
  length(x), "\n"); as.character(x) }
for (x in list(f, g, o, z, n, g[0])) print(r(Map(s, x)))
p <- function(x, y, ...) paste(x, y)
print(r(Map(p, g, 1:4))); print(r(Map(p, c("p", "q"), o))); print(r(Map(p, g, o)))
print(r(Map(function(x, ...) x, o)))
#-- af-own-methods
f <- factor(c(x = "b", y = "a"))
hits <- 0; mark <- function(x, ...) { hits <<- hits + 1; stop("own method") }
seen <- function(name, e, ...) { hits <<- 0; tryCatch(e, error = function(e, ...) NULL)
cat(name, if (hits) "calls it" else "doesn't", "\n") }
all <- function(...) { seen("lapply", lapply(f, function(x, ...) 0)); seen("mapply", mapply(function(x, ...) 0, f))
seen("[[", f[[2]]) }
length.factor <- mark; all(); rm(length.factor)
names.factor <- mark; all(); rm(names.factor)
`[[.factor` <- mark; all(); rm(`[[.factor`)
`[[.default` <- mark; all(); rm(`[[.default`)
#-- af-own-as-list
o <- factor(c("lo", "hi"), ordered = TRUE)
hits <- 0; mark <- function(x, ...) { hits <<- hits + 1; stop("own method") }
as.list.ordered <- mark
tryCatch(lapply(o, function(x, ...) 0), error = function(e, ...) cat(conditionMessage(e), "\n")); cat(hits, "\n")
#-- af-element
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
print(r(g[[2]])); print(r(g[["y"]])); print(r(f[[1]])); print(r(f[[3]])); print(r(o[[1]])); print(r(n[[2]]))
print(r(g[[TRUE]])); print(names(g[["y"]]))
print(r(g[[-1]])); print(r(g[[1.9]])); print(r(g[[factor("y")]])); print(r(`[[`(g, 2)))
print(r(sapply(1:2, function(i, ...) g[[i]])))
print(r(factor(c(alpha = "a"))[["al", exact = FALSE]])); print(r(factor(c(alpha = "a"))[["alpha", exact = TRUE]]))
print(r(factor(c(a = "u", a = "v"))[["a"]]))
#-- af-element-errors
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
for (i in list("zz", 9, 0, -3, NA, NA_integer_, NA_character_, 0.5, 1:2, c("x", "y"), integer(0), Inf, 1i, FALSE,
  c(TRUE, FALSE), NULL, list(1))) print(r(g[[i]]))
print(r(g[[]])); print(r(f[["a"]])); print(r(f[[-1]])); print(r(z[[1]])); print(r(factor(c(alpha = "a"))[["al"]]))
print(r(factor("a")[[""]]))
#-- af-element-other-arguments
r <- function(e, ...) tryCatch(e, error = function(e, ...) conditionMessage(e))
f <- factor(c("b", "a", NA, "b"), levels = c("c", "b", "a")); g <- factor(c(x = "u", y = "v"))
o <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
z <- factor(character(0)); n <- factor(c("a", NA), exclude = NULL)
print(r(g[[i = 2]])); print(r(g[[2, drop = TRUE]])); print(r(g[[1, 1]])); print(r(g[[function(x, ...) x]]))
#-- af-element-exact-twice
f <- factor(c(a = "x", b = "y")); e <- function(v, ...) tryCatch(v, error = function(e, ...) conditionMessage(e))
print(e(f[["a", exact = FALSE, exact = TRUE]])); print(e(f[["a", exact = TRUE, exact = TRUE]])); print(e(f[[1, exact = TRUE, exact = TRUE]])); print(f[[exact = TRUE, "a"]])
#-- af-simplify-levels-refused
f <- factor(c("b", "a")); levels.factor <- function(x) c("x", "y"); z <- sapply(f, identity); rm(levels.factor); print(z)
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
