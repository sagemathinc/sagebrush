# Black-box answers of zoo. Usage: Rscript make_zoo.R CASES SEED LIB > zoo.txt
# A line: function|maxgap|rule|index|values|answer
a <- commandArgs(TRUE); .libPaths(c(a[3], .libPaths())); suppressMessages(library(zoo)); set.seed(as.integer(a[2]))
j <- function(v) paste(vapply(v, function(q) if (is.na(q)) "n" else format(q, digits = 17, scientific = FALSE), ""), collapse = ",")
cat("#", R.version.string, "zoo", as.character(packageVersion("zoo")), "\n")
k <- 0; N <- as.integer(a[1])
while (k < N) {
  n <- sample(3:14, 1); v <- ifelse(runif(n) < sample(c(.2, .5, .8), 1), NA, sample(-9:9, n, TRUE)); if (sum(!is.na(v)) < 2) next
  g <- sample(c(0:4, Inf), 1); r <- sample(1:2, 1); f <- c("approx", "locf", "nocb")[k %% 3 + 1]
  x <- sample(-40:40, n); if (runif(1) < .7) x <- sort(x)
  o <- if (f == "approx") na.approx(v, x = x, na.rm = FALSE, maxgap = g, rule = r) else na.locf(v, na.rm = FALSE, fromLast = f == "nocb", maxgap = g)
  cat(paste(f, if (is.finite(g)) g else "", r, if (f == "approx") j(x) else "p", j(v), j(o), sep = "|"), "\n", sep = ""); k <- k + 1
}
