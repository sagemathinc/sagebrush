# table(): one and two factors, their levels and names, and how they print (R 4.5.3).
#-- tab-chr
v <- c("a", "b", "a", "c", "a")
table(v)
#-- tab-factor-dataset
table(iris$Species)
#-- tab-two-way-unnamed
table(mtcars$cyl, mtcars$gear)
#-- tab-two-way-named
x <- c(3, 1, 2, 3, 3, 1)
y <- c("u", "v", "u", "v", "u", "v")
table(x, y)
table(a = x, b = y)
#-- tab-numbers
table(c(3, 1, 2, 3, 3, 1))
table(c(1.5, 2, 1.5))
table(c(10, 2, 33, 2))
table(c(-1, 0, 1, -1))
table(c(1e10, 1, 1e-5))
#-- tab-numbers-print-alike
table(c(0.1 + 0.2, 0.3))
#-- tab-logical
table(c(TRUE, FALSE, TRUE))
#-- tab-collation
table(c("b", "B", "a", "A"))
#-- tab-factor-unused-level
table(factor(c("lo", "hi", "lo"), levels = c("lo", "mid", "hi")))
#-- tab-factor-order
table(factor(c("x", "y"), levels = c("y", "x")), c(TRUE, FALSE))
#-- tab-na-default
table(c("b", "a", "b", NA))
#-- tab-na-ifany
table(c("b", "a", "b", NA), useNA = "ifany")
table(c("b", "a", "b"), useNA = "ifany")
#-- tab-na-always
table(c("b", "a", "b"), useNA = "always")
table(c(TRUE, NA), useNA = "always")
#-- tab-na-exclude-null
table(c(NA, 1), exclude = NULL)
#-- tab-na-two-way
table(c(1, NA, 2), c("a", "b", NA), useNA = "ifany")
#-- tab-nan
table(c(2.5, NaN, NA))
table(c(2.5, NaN, NA), useNA = "ifany")
#-- tab-empty
table(integer(0))
table(c(NA, NA))
table(c(NA, NA), useNA = "ifany")
table(character(0), character(0))
#-- tab-dnn
table(c(1, 1), dnn = "zz")
table(c(1, 1), dnn = NULL)
table(a = 1:2, dnn = "q")
table(mtcars$cyl, mtcars$gear, dnn = c("cyl", "gear"))
#-- tab-deparse-level
x <- c(3, 1, 2)
table(x, deparse.level = 0)
table(x, deparse.level = 2)
table(x + 1)
table(x + 1, deparse.level = 2)
#-- tab-list-arg
table(list(a = 1:2, b = c("x", "y")))
#-- tab-data-frame-arg
table(data.frame(p = c(1, 1, 2), q = c("a", "b", "a")))
#-- tab-label-widths
table(c("aa", "b", "aa"), c("x", "yyyy", "x"))
table(first = c("aa", "b", "aa"), second = c("x", "yyyy", "x"))
table(longername = c(1, 2, 2), y = c(1, 1, 2))
table(p = c("a", "bbbbbb"), q = c(1, 2))
#-- tab-common-width
x <- rep(c("a", "b"), c(100, 1))
y <- c(rep("u", 100), "v")
table(x, y)
#-- tab-wrap
table(1:30)
table(rep(c("alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu"), 1:12))
#-- tab-print-explicit
print(table(c("b", "a", "b")))
#-- tab-nothing
table()
#-- tab-lengths-differ
table(1:2, 1:3)
#-- tab-exclude-na-keeps-nan
x <- c(1, NA, NaN)
table(x, exclude = NA)
table(c(NaN, 2, NaN, NA, 1), exclude = NA)
#-- tab-exclude-nan-keeps-na
x <- c(1, NA, NaN)
table(x, exclude = NaN)
#-- tab-exclude-empty
x <- c(1, NA, NaN)
table(x, exclude = numeric(0))
table(x, exclude = logical(0))
table(c("a", NA), exclude = character(0))
table(c("a", NA), exclude = NA)
#-- tab-na-nan-order
x <- c(1, NA, NaN)
table(x, useNA = "ifany")
table(x, useNA = "always")
table(x, exclude = NULL)
y <- c(1, NaN, NA)
table(y, useNA = "ifany")
table(y, exclude = NULL)
table(c(NaN, 2, NaN, NA, 1), useNA = "ifany")
table(c(1, NaN), useNA = "always")
#-- tab-empty-dimnames
w <- numeric(0)
attr(table(w), "dimnames")
attr(table(w, useNA = "always"), "dimnames")
table(w, useNA = "always")
attr(table(c(NA, NA)), "dimnames")
attr(table(character(0), character(0)), "dimnames")
attr(table(factor(character(0), levels = "a")), "dimnames")
