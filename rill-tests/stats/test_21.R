#-- use-names
x <- c(1, NA, 4, 3); y <- c(2, 1, 5, 9)
for (u in c("e", "every", "a", "all.", "c", "complete", "n", "na.", "p", "pairwise", "", "E", "o", "everythingg", NA))
  cat(u, tryCatch(cor(x, y, use = u), error = function(e) conditionMessage(e)), "\n")
for (u in list(1, 5L, TRUE, NULL, character(0), c("all.obs", "complete.obs")))
  cat(tryCatch(cov(x, y, use = u), error = function(e) conditionMessage(e)), "\n")
#-- use-invalid-cov
cov(1:3, 1:3, use = "foo")
#-- use-null
tryCatch(cor(1:2, 1:2, use = NULL), error = function(e) conditionMessage(e))
#-- method-names
x <- c(1, 2, 4, 3); y <- c(2, 1, 5, 9)
for (m in list("p", "k", "s", NULL, c("pearson", "kendall", "spearman"), "", "P", NA_character_, NA, 1, c("k", "p"), character(0)))
  cat(tryCatch(cor(x, y, method = m), error = function(e) conditionMessage(e)), "\n")
#-- use-before-method
cor("a", 1:2, use = "foo", method = "foo")
#-- method-before-x
tryCatch(cor("a", method = "foo"), error = function(e) conditionMessage(e))
#-- missing-values
x <- c(1, NA, 4, 3, 7); y <- c(2, 1, NaN, 9, 4)
for (u in c("everything", "all.obs", "complete.obs", "na.or.complete", "pairwise.complete.obs")) for (m in c("pearson", "kendall", "spearman")) {
  a <- tryCatch(cor(x, y, use = u, method = m), error = function(e) conditionMessage(e))
  b <- tryCatch(cov(x, y, use = u, method = m), error = function(e) conditionMessage(e))
  cat(u, m, "|", a, "|", b, "\n")
}
#-- nothing-left
for (d in list(list(c(NA, 2, NA), c(1, NA, 3)), list(c(NA, 2, NA), c(1, 2, NA)), list(numeric(0), numeric(0)), list(NA, 1), list(1, 2)))
  for (u in c("everything", "all.obs", "complete.obs", "na.or.complete", "pairwise.complete.obs")) for (m in c("pearson", "kendall")) {
    a <- tryCatch(cor(d[[1]], d[[2]], use = u, method = m), error = function(e) conditionMessage(e))
    b <- tryCatch(cov(d[[1]], d[[2]], use = u, method = m), error = function(e) conditionMessage(e))
    cat(u, m, "|", a, "|", b, "\n")
  }
#-- var-use
for (x in list(c(1, NA, 4), c(NA, 2), c(NA_real_, NaN), numeric(0), 3)) {
  for (u in c("everything", "all.obs", "complete.obs", "na.or.complete", "pairwise.complete.obs"))
    cat(u, tryCatch(var(x, use = u), error = function(e) conditionMessage(e)), "\n")
  cat("na.rm", var(x, na.rm = TRUE), var(x), var(x, x, na.rm = TRUE), "\n")
}
#-- na-rm-values
x <- c(1, NA, 4)
for (r in list(TRUE, 0, 2L, "T", "yes", NA, NA_real_, NULL, logical(0), c(TRUE, FALSE), list(TRUE))) {
  a <- tryCatch(var(x, na.rm = r), error = function(e) conditionMessage(e))
  b <- tryCatch(sd(x, na.rm = r), error = function(e) conditionMessage(e))
  cat(a, "|", b, "|", var(x, na.rm = r, use = "complete.obs"), "\n")
}
#-- na-rm-before-x
tryCatch(var(NULL, na.rm = NA), error = function(e) conditionMessage(e))
#-- types-cor
for (v in list("a", 1i, factor(1), list(1), as.Date("2020-01-01"), character(0), NULL)) {
  cat(tryCatch(cor(v, 1), error = function(e) conditionMessage(e)), "|", tryCatch(cor(1, v), error = function(e) conditionMessage(e)), "\n")
  cat(tryCatch(cov(v, 1:2), error = function(e) conditionMessage(e)), "|", tryCatch(cov(c(NA, 1), v), error = function(e) conditionMessage(e)), "\n")
}
#-- types-cov-error
cov(1:3, letters[1:3])
#-- types-cov-nested
f <- function(v) cov(v, 1:2)
f("a")
#-- var-list
var(1:2, list(1, 2))
#-- sd-list
tryCatch(sd(list(1, 2)), error = function(e) conditionMessage(e))
#-- var-both-warn
suppressWarnings(var(c("a", "1", "3"), c(1i, 2, 7), use = "c"))
#-- var-factor-y-after-warning
var(c("a", "1"), factor(1:2))
#-- var-length-after-warning
var(1:3, c("a", "1"))
#-- var-numbers-of
var(as.Date("2020-01-01") + c(0, 3, 4)); var(1:3, as.difftime(c(1, 2, 4), units = "days"))
var(c("", " 3 ", "0x10", "1e2", NA), na.rm = TRUE)
#-- lengths
for (u in c("everything", "all.obs", "complete.obs", "pairwise.complete.obs"))
  cat(tryCatch(cov(c(1, NA), 1:3, use = u), error = function(e) conditionMessage(e)), "|",
      tryCatch(cor(numeric(0), 1, use = u), error = function(e) conditionMessage(e)), "\n")
cat(tryCatch(cor(1:2, 1:3, use = "p", method = "k"), error = function(e) conditionMessage(e)), "\n")
cat(tryCatch(cor(1:2, numeric(0), use = "p", method = "k"), error = function(e) conditionMessage(e)), "\n")
#-- lengths-ranks
cor(c(1, 2), c(3, 1, NA, NA), use = "complete.obs", method = "kendall")
suppressWarnings(cor(c(3, 1, 2, NA, NA), c(1, 2, 4), use = "na.or.complete", method = "spearman"))
#-- lengths-ranks-kept
cor(c(1, 2), c(3, NA, NA, 1), use = "complete.obs", method = "kendall")
#-- lengths-ranks-warn
tryCatch(suppressWarnings(cov(1:2, 1:3, use = "complete.obs", method = "spearman")), error = function(e) conditionMessage(e))
#-- lengths-matrices
tryCatch(cor(cbind(1:2), cbind(1:3), use = "complete.obs", method = "kendall"), error = function(e) conditionMessage(e))
#-- ranks-constant
cor(c(1, NA, 1), c(2, 3, 4), use = "complete.obs", method = "spearman")
#-- infinite
x <- c(Inf, NA, 2, 5); y <- c(1, 2, 4, 3)
cor(x, y, use = "complete.obs"); cor(x, y, use = "complete.obs", method = "spearman"); cov(x, y, use = "pairwise", method = "pearson"); var(x, na.rm = TRUE)
#-- matrix-everything
m <- cbind(a = c(1, 2, 4), b = c(NA, 1, NA), c = c(3, NA, 1), d = c(5, 1, 9))
cor(m); cov(m); var(m); cov(as.data.frame(m)); cor(m, use = "na.or.complete")
#-- matrix-everything-constant
cor(cbind(c(1, 1, 1), c(1, NA, 2), c(3, 1, 2)))
#-- matrix-constant-alone
cor(cbind(c(1, 1, 1), c(1, NA, 2)))
#-- matrix-constant-last
cor(cbind(c(1, NA, 2), c(1, 1, 1))); cor(cbind(c(1, NA, 2), c(Inf, Inf, Inf))); cor(cbind(c(1, NA), c(1, 2)))
#-- matrix-one-row
cor(cbind(a = 1, b = NA)); cov(cbind(1, NA)); cor(cbind(1, NA), use = "na.or.complete")
#-- matrix-empty
cor(matrix(numeric(0), 3, 0)); cov(matrix(numeric(0), 0, 2), method = "kendall")
for (m in list(matrix(numeric(0), 3, 0), matrix(numeric(0), 0, 2))) for (u in c("all.obs", "complete.obs", "pairwise"))
  cat(tryCatch(cor(m, use = u), error = function(e) conditionMessage(e)), "|",
      tryCatch(cov(m, use = u, method = "spearman"), error = function(e) conditionMessage(e)), "\n")
#-- matrix-var
var(cbind(a = 1:3, b = c(2, 1, 5))); var(mtcars[1:2]); var(data.frame(a = c("1", "2", "4"), b = factor(c(3, 1, 2))))
#-- matrix-var-strings
var(cbind(c("a", "1"), c("1", "2")), use = "all.obs")
#-- matrix-and-vector
m <- cbind(c(1, NA, NA), c(NA, 1, NA))
for (u in c("everything", "all.obs", "complete.obs")) cat(tryCatch(cor(m, 1:2, use = u), error = function(e) conditionMessage(e)), "\n")
for (u in c("all.obs", "complete.obs")) cat(tryCatch(cor(1:3, m, use = u), error = function(e) conditionMessage(e)), "\n")
cat(tryCatch(cov(m, "a"), error = function(e) conditionMessage(e)), "\n")
cat(tryCatch(cov(data.frame(a = 1:3), 1:3, use = "p", method = "k"), error = function(e) conditionMessage(e)), "\n")
