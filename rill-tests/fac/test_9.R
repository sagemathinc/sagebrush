# Summaries, maths and operators on a factor (R 4.5.3): the Summary group's and the maths' errors, mean's NA,
# arithmetic's NA with a warning; an ordered factor's min, max and range.
#-- fac-sum-f
f <- factor(c("b", "a", "b"))
sum(f)
#-- fac-sum-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
sum(o)
#-- fac-prod-f
f <- factor(c("b", "a", "b"))
prod(f)
#-- fac-prod-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
prod(o)
#-- fac-max-f
f <- factor(c("b", "a", "b"))
max(f)
#-- fac-max-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
max(o)
#-- fac-min-f
f <- factor(c("b", "a", "b"))
min(f)
#-- fac-min-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
min(o)
#-- fac-range-f
f <- factor(c("b", "a", "b"))
range(f)
#-- fac-range-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
range(o)
#-- fac-all-f
f <- factor(c("b", "a", "b"))
all(f)
#-- fac-all-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
all(o)
#-- fac-any-f
f <- factor(c("b", "a", "b"))
any(f)
#-- fac-any-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
any(o)
#-- fac-abs-f
f <- factor(c("b", "a", "b"))
abs(f)
#-- fac-abs-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
abs(o)
#-- fac-sqrt-f
f <- factor(c("b", "a", "b"))
sqrt(f)
#-- fac-sqrt-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
sqrt(o)
#-- fac-floor-f
f <- factor(c("b", "a", "b"))
floor(f)
#-- fac-floor-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
floor(o)
#-- fac-ceiling-f
f <- factor(c("b", "a", "b"))
ceiling(f)
#-- fac-ceiling-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
ceiling(o)
#-- fac-trunc-f
f <- factor(c("b", "a", "b"))
trunc(f)
#-- fac-trunc-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
trunc(o)
#-- fac-round-f
f <- factor(c("b", "a", "b"))
round(f)
#-- fac-round-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
round(o)
#-- fac-signif-f
f <- factor(c("b", "a", "b"))
signif(f)
#-- fac-signif-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
signif(o)
#-- fac-exp-f
f <- factor(c("b", "a", "b"))
exp(f)
#-- fac-exp-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
exp(o)
#-- fac-log-f
f <- factor(c("b", "a", "b"))
log(f)
#-- fac-log-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
log(o)
#-- fac-expm1-f
f <- factor(c("b", "a", "b"))
expm1(f)
#-- fac-expm1-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
expm1(o)
#-- fac-log1p-f
f <- factor(c("b", "a", "b"))
log1p(f)
#-- fac-log1p-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
log1p(o)
#-- fac-cumsum-f
f <- factor(c("b", "a", "b"))
cumsum(f)
#-- fac-cumsum-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
cumsum(o)
#-- fac-cumprod-f
f <- factor(c("b", "a", "b"))
cumprod(f)
#-- fac-cumprod-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
cumprod(o)
#-- fac-cummax-f
f <- factor(c("b", "a", "b"))
cummax(f)
#-- fac-cummax-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
cummax(o)
#-- fac-cummin-f
f <- factor(c("b", "a", "b"))
cummin(f)
#-- fac-cummin-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
cummin(o)
#-- fac-log2-f
f <- factor(c("b", "a", "b"))
log2(f)
#-- fac-log2-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
log2(o)
#-- fac-log10-f
f <- factor(c("b", "a", "b"))
log10(f)
#-- fac-log10-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
log10(o)
#-- fac-mean-f
f <- factor(c("b", "a", "b"))
mean(f)
#-- fac-mean-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
mean(o)
#-- fac-median-f
f <- factor(c("b", "a", "b"))
median(f)
#-- fac-median-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
median(o)
#-- fac-quantile-f
f <- factor(c("b", "a", "b"))
quantile(f)
#-- fac-var-f
f <- factor(c("b", "a", "b"))
var(f)
#-- fac-var-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
var(o)
#-- fac-sd-f
f <- factor(c("b", "a", "b"))
sd(f)
#-- fac-sd-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
sd(o)
#-- fac-IQR-f
f <- factor(c("b", "a", "b"))
IQR(f)
#-- fac-IQR-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
IQR(o)
#-- fac-summary-f
f <- factor(c("b", "a", "b"))
summary(f)
#-- fac-summary-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
summary(o)
#-- fac-rev-f
f <- factor(c("b", "a", "b"))
rev(f)
#-- fac-rev-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
rev(o)
#-- fac-sort-f
f <- factor(c("b", "a", "b"))
sort(f)
#-- fac-sort-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
sort(o)
#-- fac-order-f
f <- factor(c("b", "a", "b"))
order(f)
#-- fac-order-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
order(o)
#-- fac-unique-f
f <- factor(c("b", "a", "b"))
unique(f)
#-- fac-unique-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
unique(o)
#-- fac-duplicated-f
f <- factor(c("b", "a", "b"))
duplicated(f)
#-- fac-duplicated-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
duplicated(o)
#-- fac-which-max-f
f <- factor(c("b", "a", "b"))
which.max(f)
#-- fac-which-max-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
which.max(o)
#-- fac-which-min-f
f <- factor(c("b", "a", "b"))
which.min(f)
#-- fac-which-min-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
which.min(o)
#-- fac-is-numeric-f
f <- factor(c("b", "a", "b"))
is.numeric(f)
#-- fac-is-numeric-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
is.numeric(o)
#-- fac-op-plus-f
f <- factor(c("b", "a", "b"))
f + 1
f + "a"
#-- fac-op-plus-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o + 1
o + "hi"
#-- fac-op-minus-f
f <- factor(c("b", "a", "b"))
f - 1
f - "a"
#-- fac-op-minus-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o - 1
o - "hi"
#-- fac-op-times-f
f <- factor(c("b", "a", "b"))
f * 1
f * "a"
#-- fac-op-times-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o * 1
o * "hi"
#-- fac-op-div-f
f <- factor(c("b", "a", "b"))
f / 1
f / "a"
#-- fac-op-div-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o / 1
o / "hi"
#-- fac-op-pow-f
f <- factor(c("b", "a", "b"))
f ^ 1
f ^ "a"
#-- fac-op-pow-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o ^ 1
o ^ "hi"
#-- fac-op-mod-f
f <- factor(c("b", "a", "b"))
f %% 1
f %% "a"
#-- fac-op-mod-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o %% 1
o %% "hi"
#-- fac-op-intdiv-f
f <- factor(c("b", "a", "b"))
f %/% 1
f %/% "a"
#-- fac-op-intdiv-o
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
o %/% 1
o %/% "hi"
#-- fac-na-rm
f <- factor(c("b", "a", "b"))
sum(f, na.rm = TRUE)
mean(f, na.rm = TRUE)
#-- fac-max-o-na
o <- factor(c("lo", NA, "hi"), levels = c("lo", "hi"), ordered = TRUE)
max(o)
max(o, na.rm = TRUE)
range(o, na.rm = TRUE)
#-- fac-sum-two
f <- factor(c("b", "a", "b"))
sum(1, f)
max(2, f)
#-- fac-summary-calls
f <- factor(rep(c("a", "b"), 30))
sum(f)
#-- fac-summary-na
f <- factor(c("a", NA))
max(f, na.rm = TRUE)
#-- fac-summary-more-args
f <- factor(c("a", "b"))
max(3, f)
max(f, 3)
#-- fac-ordered-args
o <- factor(c("a", "b"), ordered = TRUE)
max(o, o)
min(o, factor("a", levels = c("a", "b"), ordered = TRUE))
range(o, o)
#-- fac-ordered-level-sets
o <- factor(c("a", "b"), ordered = TRUE)
max(o, 2)
#-- fac-ordered-level-sets-2
o <- factor(c("a", "b"), ordered = TRUE)
max(o, factor("c", ordered = TRUE))
#-- fac-mean-args
f <- factor(c("a", "b"))
mean(f, trim = 0.1)
mean(f, na.rm = TRUE)
#-- fac-df-column
d <- data.frame(g = factor(c("x", "y", "x")), v = 1:3)
mean(d$g)
max(d$g)
#-- fac-cumsum-named
f <- factor(c(x = "a", y = "b"))
cumsum(x = f)
#-- fac-other
f <- factor(c("b", "a", "b"))
toupper(f)
as.integer(f)
sum(as.integer(f))
cor(as.integer(f), 1:3)
#-- fac-summary-tags-null
f <- factor(c("b", "a", NA))
sum(NULL, f)
#-- fac-summary-tag
f <- factor(c("b", "a", NA))
sum(z = f)
#-- fac-summary-null-after
f <- factor(c("b", "a", NA))
sum(f, NULL)
#-- fac-summary-two-factors
f <- factor(c("b", "a", NA))
sum(f, f)
#-- fac-summary-tag-other
f <- factor(c("b", "a", NA))
max(f, z = 2)
#-- fac-ordered-null-first
o <- factor(c("a", "b"), ordered = TRUE)
max(NULL, o)
#-- fac-ordered-null-after
o <- factor(c("a", "b"), ordered = TRUE)
max(o, NULL)
#-- fac-ordered-na-rm-between
o <- factor(c("a", "b"), ordered = TRUE)
range(o, na.rm = TRUE, o)
#-- fac-summary-long
f <- factor(rep(c("a", "b", NA), 400))
any(f)
#-- fac-ordered-long
o <- factor(rep(c("lo", "hi", "mid"), 4000), levels = c("lo", "mid", "hi"), ordered = TRUE)
max(o)
min(o)
range(o)
#-- fac-diff-empty
length(diff(ordered("a")))
str(diff(ordered("a")))
diff(ordered("a"))
str(diff(factor(c("a", "b")), lag = 2))
#-- fac-ordered-arith-codes
o <- ordered(c("b", "a")) / factor(c("a", "b"))
max(o)
#-- fac-diff-empty-invalid
o <- ordered(c("b", "a")) / factor(c("a", "b"))
tryCatch(diff(o, lag = 2), error = function(e) conditionMessage(e))
#-- fac-diff-empty-invalid-error
o <- ordered(c("b", "a")) / factor(c("a", "b"))
x <- diff(o, lag = 2)
#-- fac-diff-empty-fractional
diff(ordered(c("a", "b")), lag = 1.5, differences = 1.5)
#-- fac-diff-empty-integer-codes
o <- ordered(c("b", "a")) %% factor(c("a", "b"))
tryCatch(diff(o, lag = 2), error = function(e) conditionMessage(e))
o <- ordered(c("b", "a")) %/% factor(c("a", "b"))
tryCatch(diff(o, lag = 2), error = function(e) conditionMessage(e))
#-- fac-empty-range
d <- diff(factor("a"))
range(7L, d)
#-- fac-empty-range-first
d <- diff(factor("a"))
range(d, 7L)
#-- fac-empty-c
d <- diff(factor("a"))
c(7L, d)
c(d, 7L)
c(d, 1.5)
c(d, "x")
typeof(c(d, 7L))
#-- fac-empty-unlist
d <- diff(factor("a"))
unlist(list(7L, d))
unlist(list(d, 7L))
typeof(unlist(list(TRUE, d)))
#-- fac-empty-matrix
d <- diff(factor("a"))
matrix(d, nrow = 0L)
matrix(nrow = 0L, data = d)
typeof(matrix(d, nrow = 0L))
#-- fac-empty-bind
d <- diff(factor("a"))
dim(rbind(d, integer(0)))
dim(rbind(integer(0), d))
typeof(rbind(d, integer(0)))
dim(cbind(d, integer(0)))
#-- fac-empty-compare
d <- diff(factor("a"))
d == "a"
"a" == d
d != c("a", "b")
#-- fac-empty-named
d <- diff(factor("a"))
unlist(list(d = d, n = 7L))
unlist(list(n = 7L, d = d))
unlist(list(a = list(d = d, n = 7L), b = 2L))
c(d = d, n = 7L)
c(n = 7L, d = d)
