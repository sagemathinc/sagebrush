# Rill corpus: data frames, A3 (second review: row-name provenance, one-row drop names, zero columns, mixed-sign
# errors with NaN and Inf, zero-row head and tail).
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- df-row-names-explicit-1n
data.frame(data.frame(a = 1:2, row.names = 1:2), b = c(r = 3, s = 4))
data.frame(data.frame(a = 1:2, row.names = c(1L, 2L)), b = c(r = 3, s = 4))
#-- df-row-names-subset-explicit
d <- data.frame(a = 1:2); data.frame(d[1:2, , drop = FALSE], b = c(r = 3, s = 4))
data.frame(head(d), b = c(r = 3, s = 4)); data.frame(tail(d, 2), b = c(r = 3, s = 4))
#-- df-row-names-automatic-kept
d <- data.frame(a = 1:2); data.frame(d, b = c(r = 3, s = 4)); data.frame(d["a"], b = c(r = 3, s = 4))
data.frame(data.frame(a = 1:2, row.names = NULL), b = c(r = 3, s = 4))
#-- df-drop-row-repeated-names
d <- data.frame(a = 1:2, b = 3:4); d[1, c(1, 1), drop = TRUE]
#-- df-drop-row-no-columns
d <- data.frame(a = 1:2, b = 3:4); d[1, integer(0), drop = TRUE]; d[1, integer(0), drop = FALSE]
d[integer(0), integer(0)]; data.frame(a = 1)[, integer(0)]
#-- df-columns-mixed-nan
d <- data.frame(a = 1:2, b = 3:4); d[c(-1, NaN)]
#-- df-columns-mixed-inf
d <- data.frame(a = 1:2, b = 3:4); d[c(-1, Inf)]
#-- df-head-zero-rows
d <- data.frame(a = 1:2, f = factor(c("u", "v"))); head(d, 0); tail(d, 0)
z <- d[integer(0), ]; head(z); tail(z)
