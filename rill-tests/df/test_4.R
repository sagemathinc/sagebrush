# Rill corpus: data frames, A3 (review: drop rules, non-finite indices, long masks, repeated columns, exact = FALSE,
# nested frames' names, row names and the short-variable warning, head/tail counts).
# Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- df-drop-one-column
x <- data.frame(a = 1:2); x[, ]; x[1, ]; x[1, , drop = FALSE]; x[, , drop = FALSE]
#-- df-drop-one-row
d <- data.frame(a = 1:2, b = 3:4); d[1, , drop = TRUE]; d[1, ]; d[, , drop = TRUE]
d1 <- data.frame(a = 1, b = 2); d1[, ]
#-- df-drop-column-mask
d <- data.frame(a = 1:2, b = 3:4); d[1, c(TRUE, FALSE)]; d[c(TRUE, FALSE), ]
#-- df-double-bracket-non-finite
d <- data.frame(a = 1:2, b = 3:4); d[[Inf]]; d[[NaN]]
#-- df-columns-infinite
d <- data.frame(a = 1:2, b = 3:4); d[Inf]
#-- df-columns-long-mask
d <- data.frame(a = 1:2, b = 3:4); d[c(TRUE, FALSE, FALSE)]; d[c(TRUE, FALSE, TRUE)]
#-- df-columns-repeated
d <- data.frame(a = 1:2, b = 3:4); d[c(1, 1)]; d[, c(1, 1)]; d[c(2, 1, 2)]
data.frame(a = 1, a = 2, check.names = FALSE)[1:2]
#-- df-double-bracket-inexact
d <- data.frame(score = 1:2, size = 3:4); d[["sco", exact = FALSE]]; d[["s", exact = FALSE]]; d[["sco"]]
#-- df-nested-names
data.frame(z = data.frame(a = 1:2, b = 3:4)); data.frame(z = data.frame(a = 1:2))
data.frame(z = data.frame(a = 1, b = 2), c = 5:6)
#-- df-row-names-inherited
data.frame(data.frame(a = 1:2, row.names = c("r", "s")), b = 3:4)
data.frame(a = 1:2, b = data.frame(c = 3:4, row.names = c("p", "q")))
data.frame(data.frame(a = 1:2), b = c(p = 3, q = 4))
#-- df-row-names-null
data.frame(a = c(x = 1, y = 2), row.names = NULL); data.frame(a = c(x = 1, y = 2), row.names = c("u", "v"))
#-- df-row-names-repeated
data.frame(a = c(x = 1, x = 2)); data.frame(a = c(x = 1, x = 2), b = c(p = 3, q = 4))
#-- df-row-names-factor
data.frame(f = factor(c(x = "a", y = "b")))
#-- df-row-names-short-warning
data.frame(a = c(x = 1), b = 1:2)
#-- df-row-names-short-later
data.frame(a = 1:4, b = c(p = 3, q = 4))
#-- df-row-names-short-given
data.frame(a = c(x = 1), b = 1:2, row.names = NULL)
#-- head-infinite
head(1:3, Inf); tail(1:3, Inf); head(1:3, -Inf)
d <- data.frame(a = 1:2, b = 3:4); head(d, Inf)
#-- head-fractional
head(1:3, 2.7); head(1:3, -1.5); tail(1:3, -1.5)
head(1:5, 0.5); tail(1:5, 0.5); tail(1:5, 2.7); tail(1:5, -0.5); head(1:5, -0.5); tail(1:5, -1.2)
#-- head-one-column-frame
x <- data.frame(a = 1:3); head(x, 2); tail(x, 1)
#-- head-nan
head(1:3, NaN)
#-- df-rows-infinite
d <- data.frame(a = 1:2, b = 3:4); d[Inf, ]
