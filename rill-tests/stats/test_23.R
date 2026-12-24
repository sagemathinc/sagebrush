# Rill corpus: the order in which cor(), cov(), var() and sd() read their arguments, and use = given as another kind of
# value, against R 4.5.3.  Each case runs in a fresh R session; its recorded output is test_23.out.json (run.py --regen).
#-- order-cor-cov
A <- function(tag, v) { cat("<", tag, ">", sep = ""); v }
R <- function(e) cat(" ", tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, 2, 3, 4); y <- c(2, 1, 5, 3)
for (f in list(cor, cov)) {
  R(f(A("x", x), A("y", y), A("use", "everything"), A("method", "spearman"))); R(f(method = A("method", "p"), y = A("y", y), x = A("x", x)))
  R(f(A("x", data.frame(x)), use = A("use", "everything"), method = A("method", "pearson"))); R(f(A("x", x), A("y", NULL)))
  R(f(A("x", x), A("y", y), A("use", "foo"), A("method", "pearson"))); R(f(A("x", x), A("y", y), A("use", "everything"), A("method", "foo")))
  R(f(1:3, stop("no y"), "foo")); R(f(stop("no x"), stop("no y"))); R(f(1:3, 1:3, stop("no use"), stop("no method"))); R(f("a", stop("no y")))
  R(f(y = A("y", y), use = A("use", "everything"))); R(f(use = "foo")); R(f(y = stop("no y")))
}
#-- order-var
A <- function(tag, v) { cat("<", tag, ">", sep = ""); v }
R <- function(e) cat(" ", tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, 2, 3, 4); y <- c(2, 1, 5, 3)
R(var(A("x", x), A("y", y), A("na.rm", TRUE), A("use", "everything"))); R(var(A("x", x), A("y", y), A("na.rm", TRUE))); R(var(y = A("y", y), x = A("x", x)))
R(var(1:3, na.rm = stop("no"), use = "everything")); R(var(1:3, na.rm = stop("no"), use = "foo")); R(var(1:3, na.rm = NA, use = "everything"))
R(var(stop("no x"), use = "foo")); R(var(stop("no x"), na.rm = stop("no na.rm"))); R(var(stop("no x"), stop("no y"))); R(var(factor(1), stop("no y")))
R(var(list(1), stop("no y"))); R(var(NULL, stop("no y"))); R(var(A("x", list(1)), A("y", y))); R(var(y = A("y", y), na.rm = A("na.rm", TRUE)))
#-- order-sd
A <- function(tag, v) { cat("<", tag, ">", sep = ""); v }
R <- function(e) cat(" ", tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
R(sd(A("x", 1:4), A("na.rm", TRUE))); R(sd(stop("no x"), stop("no na.rm"))); R(sd(stop("no x"), NA)); R(sd(A("x", list(1)), A("na.rm", TRUE)))
R(sd(na.rm = A("na.rm", TRUE))); R(sd(na.rm = NA))
#-- missing-x
var(na.rm = TRUE)
#-- use-other-kinds
x <- c(1, 2, 3, 4); y <- c(2, 1, NA, 3)
for (u in list(list("e"), list("c"), list(quote(complete)), factor("complete.obs"), factor(c("everything", "all.obs"))[1], quote(everything), quote(co)))
  cat(cor(x, y, use = u), cov(x, y, use = u), var(x, y, use = u), "\n")
for (u in list(list(2), list(NA), list(c("e", "c")), list(NULL), list(list("e")), list(factor("e")), list("foo"), factor("z"), quote(foo), quote(f(x)), quote(f()), list("e", "c"), list()))
  cat(tryCatch(cor(x, y, use = u), error = function(e) conditionMessage(e)), "\n")
#-- frame-not-first
cor(use = "complete.obs", x = airquality[1:3]); cov(use = "everything", x = cars); cor(method = "pearson", x = cars, y = NULL)
