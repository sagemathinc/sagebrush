# Rill corpus: arguments of cor(), cov(), var() and sd() at the edges: use = passed on without a value, method = and use =
# of other forms, and sd() of a data frame, against R 4.5.3.  Each case runs in a fresh R session; its recorded output is
# test_27.out.json (run.py --regen).
#-- use-forwarded-missing
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3); A <- function(tag, v) { cat("<", tag, "> ", sep = ""); v }
f <- function(use) var(1:3, na.rm = stop("rm"), use = use); R(f())
f <- function(use) var(x, na.rm = TRUE, use = use); R(f()); g <- function(u) f(u); R(g()); g <- function(...) f(...); R(g())
f <- function(use) var(x, use = use); R(f()); f <- function(use) var(stop("x"), na.rm = NA, use = use); R(f())
f <- function(use, y) var(A("x", 1:3), y, A("na.rm", TRUE), use); R(f()); R(f(y = 3:1))
f <- function(use) var(use = use, na.rm = stop("rm")); R(f()); f <- function(use) var(use = use); R(f())
f <- function(use) sapply(list(x), var, na.rm = TRUE, use = use); R(f())
f <- function(...) var(x, na.rm = TRUE, use = ..1); R(f())
#-- use-forwarded-given
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3); A <- function(tag, v) { cat("<", tag, "> ", sep = ""); v }
f <- function(use) var(x, na.rm = stop("rm"), use = use); R(f("e")); R(f("complete")); R(f("foo")); R(f(NULL)); R(f(stop("use")))
f <- function(use = "everything") var(x, na.rm = TRUE, use = use); R(f()); f <- function(use = stop("default")) var(x, na.rm = TRUE, use = use); R(f())
f <- function(use) var(x, na.rm = stop("rm"), use = (use)); R(f()); f <- function(use) (function() var(x, na.rm = stop("rm"), use = use))(); R(f())
f <- function(use) var(A("x", 1:3), A("y", 3:1), A("na.rm", TRUE), use); R(f("e"))
f <- function(use) cor(1:3, 3:1, use = use); R(f()); f <- function(use) cov(1:3, 3:1, use = use); R(f())
f <- function(na.rm) sd(stop("x"), na.rm = na.rm); R(f()); f <- function(method) cor(stop("x"), 1:3, method = method); R(f())
#-- method-as-the-default
x <- c(1, 2, 3, 5); y <- c(2, 1, 4, 3); m <- c("pearson", "kendall", "spearman"); n <- c(a = "pearson", b = "kendall", c = "spearman")
u <- n; names(u) <- NULL
for (v in list(m, NULL, u, unname(n), paste0(c("pear", "ken", "spear"), c("son", "dall", "man")), as.vector(matrix(m, 1))))
  cat(cor(x, y, method = v), cov(x, y, method = v), "\n")
for (v in list(c(a = "kendall"), matrix("kendall", 1))) cat(cor(x, y, method = v), cov(x, y, method = v), "\n")
#-- method-several
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, 2, 3, 5); y <- c(2, 1, 4, 3); m <- c("pearson", "kendall", "spearman")
for (v in list(c(a = "pearson", b = "kendall", c = "spearman"), c(a = "pearson", "kendall", "spearman"), matrix(m, 1), matrix(m, 3),
               m[c(2, 1, 3)], rev(m), m[1:2], c(m, "x"), c(m, m), rep("pearson", 3), c("p", "k", "s"), character(0))) {
  R(cor(x, y, method = v)); R(cov(x, y, method = v)); R(cor(stop("x"), y, method = v)); R(cov(x, stop("y"), method = v))
}
R(cor(cars, method = matrix(m, 1))); R(cov(cars, method = c(a = "pearson", b = "kendall", c = "spearman")))
R(cor(x, y, use = "foo", method = matrix(m, 1))); R(cor(stop("x"), y, method = m)); R(var(x, y, method = m))
#-- use-call
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3, 7); y <- c(2, 5, 1, 4)
R(cor(c(1, NA, 3), 1:3, use = quote(complete.obs())))
for (u in list(quote(everything()), quote(all.obs()), quote(na.or.complete()), quote(pairwise.complete.obs()), quote(c()), quote("complete"()), as.call(list("e")), as.call(list(as.name("p"))))) {
  R(cor(x, y, use = u)); R(cov(x, y, use = u)); R(var(x, y, use = u)); R(cor(cbind(x, y), use = u)); R(var(stop("x"), na.rm = stop("rm"), use = u))
}
#-- use-call-other
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3, 7); y <- c(2, 5, 1, 4)
for (u in list(quote(foo()), quote(complete.obsx()), quote(Complete()), quote(c()()), quote((c)()), quote(a$c()), quote({}), as.call(list(1)), as.call(list(c("c", "e"))), as.call(list("")),
               quote(complete.obs(1)), quote(c(...)), quote((c)), quote(-c), list(quote(c())), "c()", as.name("c()"))) {
  R(cor(x, y, use = u)); R(cov(x, y, use = u)); R(var(stop("x"), na.rm = stop("rm"), use = u))
}
#-- sd-frame-one-row
sd(data.frame(a = 1, b = 3))
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
for (d in list(data.frame(a = 1), data.frame(a = 1, b = NA, c = 4), data.frame(a = "2", b = TRUE), data.frame(a = factor("b", levels = c("a", "b")), b = 5), data.frame(a = as.Date("2020-01-01"), b = 2), data.frame(a = Inf, b = 2), cars[1, ], iris[1, ], mtcars[1, ])) {
  R(sd(d)); R(sd(d, TRUE)); R(sd(na.rm = TRUE, x = d)); R(sd(na.rm = FALSE, d))
}
sapply(list(cars[1, ], mtcars[2, ]), sd)
#-- sd-frame-text
sd(data.frame(a = "x", b = 1))
sd(data.frame(a = "x", b = "y", c = 1, d = 4), na.rm = TRUE)
#-- sd-frame-empty
for (d in list(data.frame(), data.frame(a = numeric(0)), data.frame(a = numeric(0), b = character(0)), data.frame(row.names = 1:3), cars[0, ], cars[, 0])) cat(sd(d), sd(d, na.rm = TRUE), sd(na.rm = TRUE, x = d), "\n")
#-- sd-frame-error
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
for (d in list(data.frame(a = 1:2), data.frame(a = 1:2, b = 3:4), data.frame(a = c("x", NA)), cars, iris)) { R(sd(d)); R(sd(d, TRUE)); R(sd(na.rm = TRUE, x = d)); R(sd(na.rm = FALSE, d)) }
tryCatch(sd(na.rm = TRUE, x = data.frame(a = 1:2)), error = function(e) 42)
R(sd(data.frame(a = 1:2), NA)); R(sd(na.rm = NA, x = data.frame(a = 1, b = 3))); R(sd(na.rm = stop("rm"), x = cars))
sd(na.rm = TRUE, x = cars)
#-- use-forwarded-default
# (a caller's default that only names a missing argument is missing too; one with a value is given)
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3); f <- function(use, u = use) var(x, na.rm = TRUE, use = u); R(f()); R(f("everything")); R(f(u = "complete"))
f <- function(use, u = use) var(1:3, na.rm = stop("rm"), use = u); R(f()); R(f("all.obs")); f <- function(u = "e") var(x, na.rm = stop("rm"), use = u); R(f())
