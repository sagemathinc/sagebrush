# Rill corpus: data frame selections and printing from #3107: d[], empty column selections, negative [[, and
# print()'s max.print limit.  Recorded on R 4.5.3.
#-- empty-index
d <- data.frame(a = 1:2, b = 3:4)
dim(d[]); d[]
#-- empty-column-selections
d <- data.frame(a = 1:2, b = 3:4)
d[logical(0)]; d[c(FALSE, FALSE)]; dim(d[NULL]); dim(d[integer(0)])
#-- negative-double-bracket
d <- data.frame(a = 1:2, b = 3:4)
d[[-1]]; d[[-2]]; d[[-1L]]; d[[-2.9]]
h <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
d3 <- data.frame(a = 1:2, b = 3:4, c = 5:6); h(d3[[-1]]); h(d3[[-1L]])
h(d[[-3]]); h(d[[-3L]]); h(d[[-0.5]]); h(d[[-Inf]])
d1 <- data.frame(a = 1:2); h(d1[[-1]]); h(d1[[-1L]])
#-- error-negative-double-bracket
d <- data.frame(a = 1:2, b = 3:4)
d[[-3]]
#-- error-double-bracket-out-of-bounds-in-function
f <- function(d) d[[5]]
f(data.frame(a = 1:2, b = 3:4))
#-- print-max-rows
options(max.print = 10)
print(data.frame(a = c(1:10, 100000L)))
print(data.frame(a = c(1:10, 100000L), row.names = c(letters[1:10], "longrowname")))
data.frame(a = 1:6, b = 1:6)
data.frame(a = 1:3, b = 1:3, c = 1:3, d = 1:3)
print(data.frame(a = 1:5, b = 1:5))
options(max.print = 3)
data.frame(a = c(1.5, 2, 3, 4))
data.frame(x = c(a = 1, b = 2, c = 3, d = 4))
options(max.print = 10)
data.frame(a = factor(c("x", "y", "x", "z", "y", "x", "z", "x", "y", "x", "zz")))
