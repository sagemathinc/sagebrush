# Rill corpus: unusual margins, permutations and coordinates of tables and arrays (infinite, fractional, by name),
# negative counts, and arrays with no elements. Each case runs in a fresh R session; its recorded output is
# test_13.out.json (run.py --regen).
#-- perm-out-of-range
a <- array(1:8, c(2, 2, 2))
tryCatch(aperm(a, c(NaN, 1, 2)), error = function(e) conditionMessage(e))
aperm(a, c(3.9, 1, 2))[, 2, 1]
#-- perm-infinite-refused
aperm(array(1:8, c(2, 2, 2)), c(Inf, 1, 2))
#-- margin-infinite
x <- table(c(1, 1, 2), c("u", "v", "v"))
tryCatch(margin.table(x, Inf), error = function(e) "an error")
#-- addmargins-infinite-refused
addmargins(table(c(1, 1, 2), c("u", "v", "v")), Inf)
#-- coordinates-infinite-refused
matrix(1:4, 2)[cbind(Inf, 1)]
#-- coordinates-names
x <- matrix(1:6, 2, dimnames = list(c("a", "b"), c("u", "v", "u")))
x[cbind(c("b", "a", "b"), c("u", "v", "v"))]
tryCatch(x[cbind("a", "z")], error = function(e) conditionMessage(e))
#-- coordinates-na-name-refused
matrix(1:4, 2, dimnames = list(c("a", "b"), c("u", "v")))[cbind(NA, "u")]
#-- sweep-nan-refused
sweep(matrix(1:4, 2), NaN, 1)
#-- negative-counts
s <- summary(as.table(matrix(c(-10, 1, 1, 1), 2)))
s$statistic
s$p.value
s$approx.ok
#-- strings-no-dimnames
x <- as.table(matrix(c("p", "q", "r", "s"), 2))
dimnames(x) <- list(NULL)
x
dimnames(x) <- list(c("a", "b"))
x
#-- no-elements
z <- array(integer(0), c(0, 400, 400))
margin.table(z, 1)
dim(aperm(z))
dim(z[, 1:400, ])
