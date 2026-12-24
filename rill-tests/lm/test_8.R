#-- cm-width-no-rows
m <- matrix(numeric(), 0, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in 48:50) { options(width = w); printCoefmat(m, has.Pvalue = FALSE, P.values = FALSE) }
#-- cm-width-one-row
m <- matrix(1:4 + 0.5, 1, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in 48:50) { options(width = w); printCoefmat(m, has.Pvalue = FALSE, P.values = FALSE) }
#-- cm-width-stars
m <- cbind(Estimate = c(x = 1.5, y = 2.5), t = c(31.3, 0.15), `Pr(>|t|)` = c(0.00027, 0.5))
for (w in 28:31) { options(width = w); printCoefmat(m, has.Pvalue = TRUE, signif.legend = FALSE) }
#-- cm-width-gap
m <- matrix(1:4 + 0.5, 1, 4, dimnames = list("r", c("aaaa", "bbbb", "cccc", "dddd")))
for (w in 28:30) { options(width = w); printCoefmat(m, has.Pvalue = FALSE, P.values = FALSE, print.gap = 3) }
#-- cm-width-print-no-rows
m <- matrix(numeric(), 0, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in 48:50) { options(width = w); print(m) }
#-- cm-width-print-one-row
m <- matrix(1:4 + 0.5, 1, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in 48:50) { options(width = w); print(m) }
#-- cm-width-print-table
t <- table(g = c("a", "b"), a_title_longer_than_the_columns = c("cccc", "dddd"))
for (w in 12:15) { options(width = w); print(t) }
#-- cm-width-print-titles
m <- matrix(1:4, 2, 2, dimnames = list(g = c("a", "b"), a_title_longer_than_the_columns = c("cccc", "dddd")))
for (w in 12:15) { options(width = w); print(m) }
#-- cm-width-one-column
m <- matrix(1:2 + 0.5, 1, 2, dimnames = list(NULL, c("aaaaaaaaaaaaaaa", "b")))
for (w in c(10, 21, 22, 23)) { options(width = w); print(m); printCoefmat(m, has.Pvalue = FALSE, P.values = FALSE) }
