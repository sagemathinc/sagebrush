#-- t-factor-attributes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(print(names(attributes(factor(structure(c(u = "b", v = "a"), foo = 1))))), error = e)
tryCatch(print(names(attributes(factor(structure(1:2, foo = 1, comment = "c"))))), error = e)
f <- factor(c(p = "b", q = "a", r = "c"))
attr(f, "contrasts") <- "contr.sum"
attr(f, "foo") <- "bar"
tryCatch(print(names(attributes(factor(f)))), error = e)
#-- t-factor-index-attributes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
f <- factor(c(p = "b", q = "a", r = "c"))
attr(f, "contrasts") <- "contr.sum"
attr(f, "foo") <- "bar"
tryCatch(print(sort(names(attributes(f[2:3])))), error = e)
tryCatch(print(attr(f[2:3], "contrasts")), error = e)
#-- t-factor-drop-attributes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
f <- factor(c(p = "b", q = "a", r = "c"))
attr(f, "contrasts") <- "contr.sum"
attr(f, "foo") <- "bar"
tryCatch(print(sort(names(attributes(f[2:3, drop = TRUE])))), error = e)
#-- t-factor-drop-same
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
L <- list(factor(c("b", "a", "c", "b")), factor(c("b", NA, "c", "b"), exclude = NULL), factor(c("b", NA, "c", "b")), ordered(c("lo", "hi", "mid", "lo"), levels = c("lo", "mid", "hi")))
I <- list(1, 2, 3:4, c(1, NA), -1, 0, 9, TRUE, c(4, 4, 2))
for (f in L) { for (i in I) tryCatch(cat(identical(f[i, drop = TRUE], factor(f[i], exclude = if (anyNA(levels(f))) NULL else NA)), ""), error = e); cat("\n") }
#-- t2-factor-complex-nan-order
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
a <- complex(real = NaN, imaginary = 1); b <- complex(real = 1, imaginary = NaN)
for (z in list(c(a, 2+0i, b, 1+0i), c(3+0i, b, 2+0i, a, 1+0i, 0+0i), c(2+0i, 1+0i, b), c(5+0i, a, 4+0i, 3+0i))) tryCatch(print(levels(factor(z))), error = e)
#-- t2-factor-empty-subscript
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
f <- structure(c(p = 2L, q = 1L), class = "factor", levels = c("a", "b"))
tryCatch(print(names(attributes(f))), error = e)
tryCatch(print(names(attributes(f[]))), error = e)
#-- t2-factor-empty-subscript-more
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
f <- structure(c(p = 2L, q = 1L), class = "factor", foo = 1, levels = c("a", "b"), contrasts = "contr.sum")
tryCatch(print(names(attributes(f[]))), error = e)
#-- t2-factor-complex-part-na
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
a <- complex(real = 5, imaginary = NA); b <- complex(real = NA, imaginary = 1)
for (z in list(c(9+0i, a, 2+0i), c(a, 9+0i, 2+0i), c(b, 1+0i), c(9+0i, b, a, 2+0i))) { tryCatch(print(levels(factor(z))), error = e); tryCatch(print(as.integer(factor(z))), error = e); tryCatch(print(as.integer(factor(z, exclude = NULL))), error = e) }
