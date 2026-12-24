# Rill corpus: cut() of values beside a break, as R 4.5.3 gives it (factors.py).
#-- cut-near-breaks
x <- c(0.1 * 3, 0.3, 0.3 - 1e-16, 1, 1 + 2.3e-16, 0, 4.9e-324)
cut(x, c(0, 0.3, 1), labels = FALSE); cut(x, c(0, 0.3, 1), labels = FALSE, right = FALSE); cut(x, c(0, 0.1 * 3, 1), labels = FALSE)
cut(x, c(0, 0.3, 1), labels = FALSE, include.lowest = TRUE); cut(x, c(0, 0.3, 1), labels = FALSE, right = FALSE, include.lowest = TRUE)
cut(c(1e15 + 0.5, 1e15, 1e15 - 0.125), c(0, 1e15, 2e15), labels = FALSE)
