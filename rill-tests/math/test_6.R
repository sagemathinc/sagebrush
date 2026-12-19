# Rill corpus: pmin, pmax, tabulate, findInterval, .bincode, nextn and the bitw functions (plan80 family 2) on ordinary values.  Each case runs in a fresh R session.
#-- pmin-basic
pmin(1:3, 2); pmax(1:3, 2); pmin(1:4, 2.5); typeof(pmin(1:3, 2L)); pmin(c(a = 1, b = 5), c(3, 2))
#-- pmin-na
pmin(c(1, NA, 3), 2); pmin(c(1, NA, 3), 2, na.rm = TRUE); pmax(c(1, NaN, NA), 0); pmax(c(NA, NaN), 0); pmin(c(NA, 2), c(NA, 1), na.rm = TRUE)
#-- pmin-na-nan-order
pmax(NaN, NA); pmax(NA, NaN); pmin(NA_integer_, NaN)
#-- pmin-recycling
pmin(1:6, 2:3); pmin(5, 1:3); pmin(c(x = 5), 1:3); pmin(1:2, c(a = 1, b = 2)); pmin(1:3, 1:2)
#-- pmin-matrix-empty-logical
pmin(matrix(1:4, 2), 2); pmin(numeric(0), 1); pmin(1:3, integer(0)); pmax(c(TRUE, FALSE), FALSE); typeof(pmin(TRUE, FALSE))
#-- pmin-zero-sign
1 / pmin(0, -0); 1 / pmax(-0, 0)
#-- pmin-no-args
pmin()
#-- tabulate-basic
tabulate(c(1, 2, 2)); tabulate(c(2, 3, 5), nbins = 3); tabulate(c(-1, 0, 1, NA, 2.7)); tabulate(c(1, 5), nbins = 2)
#-- tabulate-factor-empty
tabulate(factor(c("a", "b", "a"))); tabulate(integer(0)); typeof(tabulate(1:3)); tabulate(c(a = 1, b = 2))
#-- tabulate-string
tabulate("a")
#-- findInterval-basic
findInterval(1.5, c(0, 1, 2)); findInterval(c(-1, 0, 0.5, 1, 2, 3, NA), c(0, 1, 2)); findInterval(c(a = 1), c(0, 2)); findInterval(2L, 1:3)
#-- findInterval-options
findInterval(c(0, 1, 2), c(0, 1, 2), rightmost.closed = TRUE); findInterval(c(0, 1, 2), c(0, 1, 2), left.open = TRUE); findInterval(c(-1, 3), c(0, 1, 2), all.inside = TRUE)
#-- findInterval-ties-edges
findInterval(c(1, 2, 3), c(1, 2, 2, 3)); findInterval(c(1, 2, 3), c(1, 2, 2, 3), left.open = TRUE); findInterval(c(1, 2, 3), c(1, 2, 2, 3), left.open = TRUE, rightmost.closed = TRUE); findInterval(1:3, numeric(0)); findInterval(c(-Inf, Inf), c(0, 1))
#-- findInterval-unsorted
findInterval(1, c(2, 1))
#-- bincode-basic
.bincode(c(0.5, 1.5), c(0, 1, 2)); .bincode(c(0, 1, 2, 3, NA), c(0, 1, 2)); .bincode(c(0, 1, 2), c(0, 1, 2), right = FALSE); .bincode(c(0, 1, 2), c(0, 1, 2), TRUE, TRUE)
#-- bincode-edges
.bincode(c(0, 2), c(0, 1, 2), right = FALSE, include.lowest = TRUE); .bincode(c(a = 0.5), c(0, 1)); .bincode(1:3, c(0, 2, 4)); .bincode(c(-Inf, NaN), c(-Inf, 0, Inf)); .bincode(numeric(0), c(0, 1)); .bincode(1, 1)
#-- bincode-unsorted
.bincode(1, c(2, 1))
#-- nextn-basic
nextn(7); nextn(c(7, 13, 100, 1000, 1, 0)); nextn(7, 2); nextn(17, c(3, 5)); typeof(nextn(7)); nextn(-3); nextn(2.5); nextn(c(a = 7)); nextn(1e9); nextn(c(10, 11), 7)
#-- bitw-basic
bitwNot(5L); bitwNot(c(0L, -1L, NA)); bitwNot(5); bitwNot(1.5); bitwAnd(12L, 10L); bitwOr(12L, 10L); bitwXor(12L, 10L); bitwAnd(5L, 1:3); bitwAnd(c(a = 5L), 3L); bitwNot(c(a = 5L))
#-- pmin-single-and-na-rm
pmin(TRUE); typeof(pmax(NA)); pmin(c(a = 1, b = NA), na.rm = TRUE); pmax(NA, NaN, na.rm = TRUE); pmax(NaN, NA, na.rm = TRUE); pmax(c(NA, 1, NaN), c(NaN, NA, NA), na.rm = TRUE); pmin(c(NA, NaN), 1, na.rm = TRUE)
#-- tabulate-factor-unused-levels
tabulate(factor("a", levels = c("a", "b"))); tabulate(factor(c("b", "b"), levels = c("a", "b", "c"))); tabulate(factor(character())); tabulate(factor(c(NA, "a")))
