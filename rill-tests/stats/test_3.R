# Rill corpus: cor and cov of two vectors and var(x, y) (lib/_rill/stats.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- cor-basics
cor(1:3, 3:1); cor(1:5, c(2, 4, 5, 4, 5)); cov(1:5, c(2, 4, 5, 4, 5)); var(1:5, c(2, 4, 5, 4, 5)); cor(1:10, (1:10)^2); cor(c(1, 2), c(3, 4))
#-- cor-types-names
cor(c(TRUE, FALSE, TRUE), 1:3); cor(c(a = 1, b = 2, c = 3), 3:1); cov(c(TRUE, FALSE), c(2L, 7L))
#-- cor-extended-precision
x <- c(0.00036227391545015343, -273.2544159293834, -0.007476816670570342); y <- c(-0.003996724896509425, -546.5138530004406, -0.010018645741269401)
sprintf("%.17g", cor(x, y)); sprintf("%.17g", cov(x, y))
x <- c(-0.008707192743687015, 1527.1905810241392, 6.7057843647487765, -8.97470149261914); y <- c(0.807728431410231, -0.14341958900583282, 0.06336561319706534, -0.5692415260237107)
sprintf("%.17g", cor(x, y))
#-- cor-clamped
x <- c(5.8648106553343444e-05, 6.810219411639434); y <- c(-0.002902635637952051, 13.619050659083097); sprintf("%.17g", cor(x, y)); cor(c(1, 2, 3), c(1, 2, 3.0000000000000004))
#-- cor-spearman-kendall
x <- c(1, 2, 3, 4, 5); y <- c(2, 4, 5, 4, 5)
cor(x, y, method = "spearman"); cor(x, y, method = "kendall"); cov(x, y, method = "spearman"); cov(x, y, method = "kendall"); cor(x, y, method = "k")
#-- cor-spearman-ties
cor(c(1, 1, 2, 3, 3, 3), c(6, 5, 5, 4, 1, 2), method = "spearman"); cor(c(1, 1, 2, 3, 3, 3), c(6, 5, 5, 4, 1, 2), method = "kendall")
#-- cor-na-use
x <- c(1, NA, 3, 4); cor(x, 1:4); cor(x, 1:4, use = "complete.obs"); cor(x, 1:4, use = "pairwise.complete.obs"); cor(x, 1:4, use = "na.or.complete"); cor(x, 1:4, use = "complete")
cov(1:3, c(1, NaN, 2)); cor(c(NA, NA, 3), 1:3, use = "complete.obs"); cor(c(NA, NA, 3), 1:3, use = "na.or.complete"); var(c(1, NA, 3), c(1, 2, 3), na.rm = TRUE)
#-- cor-all-obs
cor(c(1, NA, 3, 4), 1:4, use = "all.obs")
#-- cor-no-pairs
cor(c(NA, NaN), 1:2, use = "complete.obs")
#-- cor-short
cor(1, 2); cov(1, 2); cor(numeric(0), numeric(0)); cov(numeric(0), numeric(0)); cor(1:3, c(1, Inf, 2))
#-- cor-zero-sd
cor(c(1, 1, 1), 1:3)
#-- cor-incompatible
cor(1:3, 1:4)
#-- cor-missing-y
cor(1:3)
#-- cov-null-y
cov(1:3, NULL)
#-- cor-strings
cor(c("a", "b"), 1:2)
#-- cor-list-y
cor(1:3, list(1, 2, 3))
#-- cor-factor
cor(factor(1:3), 1:3)
#-- cor-bad-use
cor(1:3, 3:1, use = "foo")
#-- cor-bad-method
cor(1:3, 3:1, method = "foo")
#-- cor-rank-empty
cor(numeric(0), numeric(0), method = "kendall", use = "pairwise.complete.obs")
#-- var-two-coerced
var(c("1", "2", "x"), 1:3, use = "complete.obs")
#-- var-two-factor
var(factor(1:3), 1:3)
#-- var-one-use
var(-Inf, NULL, use = "all.obs"); var(c(1, NA, 4), use = "complete.obs"); var(c(-0, 0), NULL, use = "everything")
#-- var-one-use-all-obs
var(c(1, NA, 4), use = "all.obs")
#-- cor-underflow
x <- c(1e-200, 2e-200); cor(x, x); cor(x, c(1, 2)); cor(c(1e-200, 3e-200, 2e-200), c(1e-200, -3e-200, 5e-200))
#-- cov-rank-pairwise
cov(1:3, 3:1, method = "spearman", use = "pairwise.complete.obs")
#-- cov-kendall-pairwise
cov(1:3, 3:1, method = "kendall", use = "pairwise.complete.obs")
#-- cor-rank-pairwise
cor(1:3, 3:1, method = "kendall", use = "pairwise.complete.obs"); cor(c(NA, NA), 1:2, use = "pairwise.complete.obs")
#-- cor-empty-all-obs
cor(numeric(0), numeric(0), use = "all.obs")
#-- cov-empty-all-obs
cov(numeric(0), numeric(0), use = "all.obs")
#-- cor-empty-pairwise
cor(numeric(0), numeric(0), use = "pairwise.complete.obs")
#-- var-empty-pairwise
var(numeric(0), use = "pairwise.complete.obs")
#-- var-two-empty-all-obs
var(numeric(0), numeric(0), use = "all.obs")
#-- cor-empty-other-uses
cor(numeric(0), numeric(0), use = "na.or.complete"); cor(numeric(0), numeric(0)); var(numeric(0), use = "na.or.complete"); cov(numeric(0), numeric(0), method = "kendall")
#-- cor-cov-matrix
m <- cbind(a = c(1, 2, 3, 4), b = c(2, 1, 4, 3), c = c(1, 3, 2, 5)); print(cor(m)); print(cov(m)); print(cor(m, use = "complete.obs"))
m <- matrix(1:12, 4, dimnames = list(letters[1:4], c("u", "v", "w"))); print(cor(m))
x <- (1:200) / 13; m <- cbind(x, exp(-x / 5), log(x + 1) * 3, sqrt(x) - x / 9, x^3 / 1000, 1 / (x + 0.5)); cat(sprintf("%a", cor(m)), "\n"); cat(sprintf("%a", cov(m)), "\n")
#-- cor-matrix-clamped-and-constant
for (k in 1:6) { x <- ((1:(20 + k)) * (31 + k) %% 101) / 101; m <- cbind(x, -x * 3 + 1e-9 * (1:(20 + k)), x * 1e-8 + 1, sqrt(x)); cat(sprintf("%a", cor(m)), "\n") }
m <- cbind(a = 1:4, b = c(2, 2, 2, 2), c = c(1, 3, 2, 5)); print(cor(m))
m <- cbind(a = 1, b = 2); print(cor(m)); print(cov(m))
#-- cor-matrix-nan-kept
m <- cbind(c(1e200, 2e200), c(1e200, 2e200)); print(cor(m)); print(cov(m))
m <- cbind(c(Inf, 1), c(2, 3)); print(cor(m)); print(cov(m))
m <- cbind(c(1e200, 2e200), c(1, 3), c(5, 4)); print(cor(m)); print(cov(m))
m <- cbind(c(Inf, 1, 2), c(2, 3, 1), c(1, 1, 4)); print(cor(m)); print(cov(m))
m <- cbind(c(-Inf, 1, 2), c(2, 3, 1)); print(cor(m))
m <- cbind(c(1e-200, 2e-200), c(1, 3)); print(cor(m))
#-- cor-cov-non-numeric-matrix-or-frame
tryCatch(cor(matrix("z")), error = function(e) cat(conditionMessage(e), "\n")); 99L
tryCatch(cov(data.frame(x = factor("z"))), error = function(e) cat(conditionMessage(e), "\n")); 99L
tryCatch(cov(matrix("z")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(cor(data.frame(x = factor("z"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(cor(data.frame(x = "z")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(cov(data.frame(x = 1:2, y = c("a", "b"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(cor(matrix(character(0), 0, 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(cov(matrix(character(0), 0, 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cor-cov-matrix-or-frame-missing-observations
tryCatch(cor(matrix(c(NA, 2, 3, 4), 2), use = "all.obs"), error = function(e) 7L); 8L
tryCatch(cov(matrix(c(NA, NA, 1, 2), 2), use = "complete.obs"), error = function(e) 7L); 8L
tryCatch(cor(data.frame(x = character(0)), use = "all.obs"), error = function(e) 7L); 8L
f <- function(e) tryCatch({e; "value"}, error = function(c) conditionMessage(c))
f(cor(matrix(numeric(0), 0, 2), use = "all.obs")); f(cov(matrix(numeric(0), 0, 2), use = "all.obs"))
f(cor(data.frame(a = numeric(0)), use = "all.obs")); f(cor(matrix(numeric(0), 2, 0), use = "all.obs"))
f(cor(matrix(numeric(0), 2, 0), use = "complete.obs")); f(cor(matrix(c(NaN, 1, 2, 3), 2), use = "all.obs"))
f(cor(data.frame(a = c(1, NA), b = c(1, 2)), use = "all.obs")); f(cor(data.frame(a = c(1, NA), b = c(NA, 2)), use = "complete.obs"))
f(cor(matrix(c(NA, NA), 1), use = "complete.obs")); f(cor(data.frame(), use = "all.obs")); f(cor(data.frame(), use = "complete.obs"))
f(cor(data.frame(x = character(0)), use = "complete.obs")); f(cov(data.frame(x = character(0)), use = "all.obs"))
f(cor(matrix(c(NA, 2, 3, 4), 2), use = "all.obs", method = "spearman")); f(cor(matrix(c(NA, NA, 1, 2), 2), use = "complete.obs", method = "kendall"))
f(cor(matrix(c(TRUE, NA, 1, 2), 2), use = "all.obs")); f(cor(data.frame(a = c("a", NA)), use = "all.obs")); f(cor(matrix(character(0), 0, 1), use = "all.obs"))
