# Rill corpus: cor() and cov() of a matrix or data frame with method = "spearman" or "kendall", and with
# use = "pairwise.complete.obs", against R 4.5.3.  Each case runs in a fresh R session; its recorded output is
# test_24.out.json (run.py --regen).
#-- rank-matrix
cor(mtcars[1:4], method = "spearman"); cor(mtcars[1:4], method = "kendall")
m <- cbind(a = c(1, 5, 2, 9, 4), b = c(2, 2, 7, 1, 3), c = c(1, 1, 1, 2, 2)); cov(m, method = "spearman"); cov(m, method = "kendall")
#-- rank-matrix-missing
m <- cbind(a = c(1, NA, 2, 9, 4, 4), b = c(2, 2, 7, NA, 3, 8), c = c(1, 1, 3, 2, 2, 5), d = c(4, 1, 6, 2, 7, 5))
for (me in c("spearman", "kendall")) { print(suppressWarnings(cor(m, method = me))); print(cov(m, method = me)); print(cor(m, use = "complete.obs", method = me)); print(cov(as.data.frame(m), use = "na.or.complete", method = me)) }
cat(tryCatch(cor(m, use = "all.obs", method = "kendall"), error = function(e) conditionMessage(e)), "\n")
#-- rank-constant
cor(cbind(k = c(3, 3, 3), a = c(1, 5, 2)), method = "spearman")
#-- rank-constant-last
cor(cbind(a = c(1, NA, 2), k = c(Inf, Inf, Inf)), method = "spearman"); cor(cbind(k = c(3, 3, 3), a = c(1, NA, 2)), method = "spearman")
#-- rank-one-row
cor(cbind(a = 1, b = 2), method = "spearman"); cor(cbind(a = 1, b = NA), use = "all.obs", method = "kendall"); cor(cbind(a = c(1, NA, 3), b = c(NA, 2, 5)), use = "complete.obs", method = "spearman")
cor(cbind(a = 1, b = NA), use = "na.or.complete", method = "kendall"); cor(matrix(numeric(0), 0, 2, dimnames = list(NULL, c("a", "b"))), use = "pairwise", method = "kendall")
#-- pairwise
cor(airquality[1:4], use = "pairwise.complete.obs"); cov(airquality[1:4], use = "pairwise.complete.obs")
cor(airquality[1:4], use = "pairwise.complete.obs", method = "spearman"); cor(airquality[1:20, 1:4], use = "pairwise.complete.obs", method = "kendall"); all.equal(cor(mtcars, use = "pairwise"), cor(mtcars))
#-- pairwise-few-rows
cor(cbind(a = c(1, NA, 3), b = c(NA, 2, 5)), use = "pairwise"); cov(cbind(a = c(1, NA, 3), b = c(NA, 2, 5)), use = "pairwise"); cor(cbind(a = c(NA_real_, NA, NA), b = c(1, 2, 4)), use = "pairwise", method = "spearman"); cor(cbind(a = 1, b = 2), use = "pairwise", method = "kendall")
#-- pairwise-constant
m <- cbind(k = c(3, 3, NA, 3), a = c(1, 5, 2, 9), b = c(4, 1, 2, NA)); cor(m, use = "pairwise"); cov(m, use = "pairwise")
#-- pairwise-constant-ranks
cor(cbind(k = c(3, 3, NA, 3), a = c(1, 5, 2, 9), b = c(4, 1, 2, NA)), use = "pairwise", method = "spearman")
#-- pairwise-constant-kendall
cor(cbind(a = c(1, 1, 2, NA), b = c(5, 3, NA, 1), c = c(1, 2, 3, 4)), use = "pairwise", method = "kendall")
#-- pairwise-infinite
cor(cbind(a = c(Inf, 1, 2), b = c(1, 1, 1), c = c(2, NA, 3)), use = "pairwise")
#-- pairwise-infinite-ranks
cor(cbind(a = c(Inf, 1, 2, NA), b = c(1, 5, 4, 2)), use = "pairwise", method = "spearman")
