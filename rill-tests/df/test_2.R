# Rill corpus: data frames, A3 (data.frame, printing, `$`, `[[`, `[`, nrow, ncol, dim, head, tail, order).
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).
#-- df-print-types
data.frame(a = c(1.5, 2.25, 3), b = c(TRUE, FALSE, NA))
#-- df-print-na
data.frame(s = c("a", NA, "ccc"), n = c(NA, 2L, 3L))
#-- df-print-negative
data.frame(x = c(-1.5, 22.25, 3))
#-- df-print-scientific
data.frame(big = c(123456789, 0.001), z = c(1e-10, 5))
#-- df-empty
data.frame()
#-- df-zero-rows
data.frame(x = integer(0))
#-- df-one-row
data.frame(x = 1, y = "z")
#-- df-factors
data.frame(x = 1:2, y = c("p", "q"), stringsAsFactors = TRUE); data.frame(f = factor(c("u", NA)))
#-- df-unnamed-columns
data.frame(1:2, c("a", "b"))
#-- df-check-names
data.frame(`a b` = 1, check.names = FALSE); data.frame(`a b` = 1); data.frame(x = 1, x = 2)
#-- df-recycle
data.frame(x = 1:3, y = 5); data.frame(x = 1:4, y = 1:2)
#-- df-differing-rows
data.frame(x = 1:3, y = 1:2)
#-- df-row-names
data.frame(x = c(a = 1, b = 2)); data.frame(x = 1:2, row.names = c("r1", "r2")); data.frame(x = 1:2, row.names = c("a", "bbb"))
#-- df-row-names-width
data.frame(x = 1:11)[c(1, 10, 11), , drop = FALSE]
#-- df-index
df <- data.frame(a = 1:3, b = c("x", "y", "z"), c = c(1.5, 2, 3))
df[2, ]; df[, 2]; df[, "c"]; df[2, "a"]; df[df$a > 1, ]; df[-1, ]
#-- df-index-columns
df <- data.frame(a = 1:3, b = c("x", "y", "z"), c = c(1.5, 2, 3))
df[c("a", "c")]; df[2]; df[[2]]; df[["c"]]; df[, c("b", "a")]
#-- df-index-zero-rows
df <- data.frame(a = 1:3, b = c("x", "y", "z"))
df[0, ]; df[c(TRUE, FALSE, TRUE), "b", drop = FALSE]
#-- df-shape
df <- data.frame(a = 1:3, b = c("x", "y", "z"), c = c(1.5, 2, 3))
nrow(df); ncol(df); dim(df); names(df); length(df); nrow(1:3); dim(1:3)
#-- df-dollar
df <- data.frame(a = 1:3, b = c("x", "y", "z"))
df$b; df$z; x <- data.frame(score = 1, size = 2); x$sc; x$sco
#-- df-head-tail
head(data.frame(x = 1:10), 3); tail(data.frame(x = 1:10), 3); head(data.frame(x = 1:10))
#-- df-head-negative
df <- data.frame(a = 1:3, b = c("x", "y", "z"))
head(df, -1); tail(df, 1)
#-- head-vector
head(1:10, 3); tail(c(a = 1, b = 2, c = 3), 2); head(letters, -23)
#-- order-basic
order(c(3, 1, 2)); order(c("b", "a", "C")); order(c(2, NA, 1)); order(c(1, 1, 0), c(3, 2, 1)); order(c(3, 1, 2), decreasing = TRUE)
#-- order-ties-stable
order(c(2, 1, 2, 1)); order(c("x", "X", "x"))
#-- df-order-rows
df <- data.frame(x = c(3, 1, 2), y = c("c", "a", "b"))
df[order(df$x), ]
#-- df-wide
data.frame(alpha = 1:2, beta = c("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "b"), gamma = c(1.123456789, 2),
           delta = c("dddddddddddddddddddddddddddddddd", "e"), eps = 1:2)
#-- df-wrap-boundary
data.frame(x = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", y = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
data.frame(x = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", y = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
