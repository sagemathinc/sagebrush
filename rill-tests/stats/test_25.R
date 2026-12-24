# Rill corpus: more of the checks of cor(), cov() and var(), one side of each that no other case holds, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_25.out.json (run.py --regen).
#-- var-checks
E <- function(e) cat(tryCatch(format(e, digits = 6), error = function(e) conditionMessage(e)), "\n")
E(var("a", list(1))); E(var(list(1), quote(a))); E(var(NULL, list(1))); E(var(quote(a), NULL)); E(var(1:2, quote(a)))
#-- var-two-warnings
var(c("a", "1"), c("b", "2"))
#-- method-two-names
E <- function(e) cat(tryCatch(format(e, digits = 6), error = function(e) conditionMessage(e)), "\n")
for (m in list(c("pearson", "kendall"), c("kendall", "pearson", "spearman"), factor("pearson"))) { E(cor(1:3, c(1, 3, 2), method = m)); E(cov(1:3, c(1, 3, 2), method = m)) }
#-- checks-order
E <- function(e) cat(tryCatch(format(e, digits = 6), error = function(e) conditionMessage(e)), "\n")
for (f in list(cor, cov)) {
  E(f("a", 1, method = "foo")); E(f("a")); E(f(factor(1))); E(f("a", factor(1))); E(f(1, factor(1))); E(f("a", 1, use = "p", method = "k")); E(f("a", use = "p", method = "k"))
  E(f(cbind("a"), use = "p", method = "k")); E(f(1:2, use = "p", method = "k")); E(f(as.difftime(c(1, 2), units = "days"), 1:2)); E(f(1:2, as.difftime(c(1, 2), units = "days")))
}
#-- lengths-ranks-uses
E <- function(e) cat(tryCatch(format(suppressWarnings(e), digits = 6), error = function(e) conditionMessage(e)), "\n")
for (u in c("everything", "all.obs", "complete.obs", "na.or.complete")) for (me in c("spearman", "kendall")) {
  E(cor(1:4, c(2, 1), use = u, method = me)); E(cor(c(1, NA), c(NA, 2, NA, NA), use = u, method = me)); E(cor(numeric(0), 1:2, use = u, method = me)); E(cor(c(NA, NA), rep(NA_real_, 4), use = u, method = me))
}
#-- lengths-ranks-empty
cor(numeric(0), c(NA, NA, NA), use = "na.or.complete", method = "kendall")
#-- matrix-empty-ranks
E <- function(e) cat(tryCatch(format(e), error = function(e) conditionMessage(e)), "\n")
for (me in c("spearman", "kendall")) { E(cor(matrix(numeric(0), 0, 2), use = "p", method = me)); E(cor(matrix(numeric(0), 3, 0), use = "p", method = me)); E(cov(matrix(numeric(0), 0, 2), use = "p", method = me)) }
#-- one-row-all-obs
cor(cbind(1, NA), use = "all.obs")
#-- constant-column-alone
cor(cbind(NA, 1)); cor(cbind(c(1, NA, 3), c(NA, 2, 4), c(5, 5, 5)))
#-- constant-column-second
cor(cbind(c(1, NA, 3), c(5, 5, 5), c(NA, 2, 4)))
#-- kendall-many
x <- (1:6000 * 7919) %% 6007; y <- (1:6000 * 104729) %% 101; cor(x, y, method = "kendall"); cov(x, y, method = "kendall")
#-- kendall-constant-diagonal
cor(cbind(k = c(3, 3, 3), a = c(1, 5, 2)), method = "kendall")
#-- pairwise-constant-ranks-whole
cor(cbind(k = c(3, 3, 3), a = c(1, 5, 2)), use = "pairwise", method = "spearman")
#-- one-row-missing-vector
cat(tryCatch(cor(cbind(1, 2), NA, use = "all.obs", method = "kendall"), error = function(e) conditionMessage(e)), "\n")
