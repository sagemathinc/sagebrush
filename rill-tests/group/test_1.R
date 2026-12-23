# Rill corpus: grouping: split() and unsplit(), tapply(), by(), ave(), rowsum(), interaction(), relevel(), levels<-, addNA(),
# and c() and the comparisons of factors.
#-- split-vector
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
split(x, g); split(x, factor(g, levels = c("c", "b", "a", "z"))); split(x, factor(g, levels = c("a", "z", "b", "c")), drop = TRUE)
#-- split-names-types
split(c(a = 1, b = 2, c = 3), c("x", "y", "x")); split(letters[1:4], c(TRUE, FALSE)); split(list(1, "a", TRUE), c(1, 2, 1)); split(1:4, c(1e5, 1e-5, 123456789, 1e15))
#-- split-na-groups
split(1:3, c("a", NA, "b")); split(1:3, c(NaN, 1, NA)); split(1:3, c(Inf, -Inf, 0)); split(1:3, addNA(factor(c("a", NA, "b"))))
#-- split-empty
split(NULL, 1); split(integer(0), character(0)); names(split(1:3, factor(c("a", "b", "a"), levels = c("a", "b", "c"))))
#-- split-recycled
split(1:6, 1:2); split(1:5, 1:2)
#-- split-two-factors
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
split(x, list(g, h)); split(x, list(g, h), drop = TRUE); names(split(x, list(g, h), sep = "_", lex.order = TRUE))
#-- split-data-frame
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
s <- split(d, d$g); s$a; s[["c"]]$x; names(split(d, d[c("g", "h")], drop = TRUE)); sapply(s, nrow); sapply(s, function(e) mean(e$x))
#-- split-apply
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
sapply(split(d$x, d$g), mean); sapply(split(d$x, d$g), range); do.call(rbind, lapply(split(d$x, d$g), range)); unlist(lapply(split(d$x, d$g), cumsum))
#-- split-error-missing-f
split(1:2)
#-- split-error-zero-length
do.call("split", list(1:3, integer(0)))
#-- split-masked
split <- function(x, g) "mine"; split(1:3, 1:3); lapply(list(1:2), split, 1)
#-- split-as-value
lapply(list(a = 1:4, b = 5:8), split, c("p", "q", "p", "q")); do.call(split, list(1:4, c(1, 2, 1, 2)))
#-- unsplit
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
unsplit(split(d$x, d$g), d$g); unsplit(split(d, d$g), d$g); unsplit(lapply(split(d$x, d$g), function(v) v - mean(v)), d$g)
#-- tapply-one
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
tapply(x, g, sum); tapply(x, g, mean, simplify = FALSE); tapply(x > 10, g, any); tapply(x, x > 10, mean); tapply(1:6, rep(c(10, 2, 1), 2), sum)
#-- tapply-two
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
tapply(x, list(g, h), mean); tapply(x, list(G = g, H = h), length); tapply(x, list(g, h), sum, default = 0)
#-- tapply-data-frame-groups
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
tapply(d$x, d[c("g", "h")], sum); with(d, tapply(x, g, sum)); tapply(d$x, d["g"], sum)
#-- tapply-title
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
t <- tapply(x, list(k = g), sum); t; sort(t); t[1:2]; t["a"]; head(t, 1); rev(t)
#-- tapply-vectors
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
t <- tapply(x, g, range); t; t$a; t[["b"]]; do.call(rbind, t); sapply(t, max); names(t); class(t); dim(t)
#-- tapply-extra-args
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
x <- c(2.5, 3, 7, 1, NA); tapply(x, f, mean); tapply(x, f, mean, na.rm = TRUE); tapply(x, f, quantile, probs = 0.5, na.rm = TRUE)
#-- tapply-empty-and-na
tapply(1:3, factor(c("a", "b", "a"), levels = c("a", "b", "c")), sum); tapply(1:3, c("a", NA, "a"), sum); tapply(numeric(0), character(0), sum); tapply(1:3, c("a", "b", "a"), function(v) NULL)
#-- tapply-inf-nan
tapply(c(Inf, 1, -Inf, NaN), c("a", "b", "a", "b"), sum); tapply(c(1, NA, 3), c("a", "b", "c"), sum)
#-- tapply-three
tapply(1:4, list(c("a", "a", "b", "b"), c("x", "y", "x", "y"), c("p", "p", "q", "q")), sum)
#-- tapply-no-fun
tapply(1:3, c("a", "b", "a")); tapply(1:3, list(c("a", "b", "a"), c(1, 1, 2)))
#-- tapply-error-lengths
h <- function(d) tapply(d, 1:2, sum)
h(1:3)
#-- tapply-error-in-fun
g <- function(v) v[["nope"]]
tapply(1:3, 1:3, g)
#-- tapply-error-no-function
tapply(1:3, 1:3, "nosuch")
#-- tapply-results-used
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
t <- tapply(x, g, sum); t[order(-t)]; t[t > 25]; which(t == max(t)); names(sort(t, decreasing = TRUE))[1]; round(100 * t / sum(t), 1); c(t, total = sum(t))
#-- tapply-bound
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
cbind(sum = tapply(x, g, sum), n = tapply(x, g, length)); rbind(tapply(x, g, sum), tapply(x, g, max)); matrix(tapply(x, g, sum), 1)
#-- tapply-in-sapply
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
sapply(list(p = x, q = -x), function(v) tapply(v, g, sum)); vapply(list(p = x, q = -x), function(v) tapply(v, g, sum), numeric(3)); apply(matrix(1:6, 3), 2, tapply, c("a", "b", "a"), sum); lapply(list(x, -x), tapply, g, sum)
#-- tapply-as-value
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
do.call(tapply, list(x, g, sum)); do.call("tapply", list(X = x, INDEX = g, FUN = mean)); mean <- function(v) "mine"; tapply(x, g, mean)
#-- tapply-matrix
m <- matrix(1:4, 2); tapply(m, c("a", "b", "a", "b"), sum); split(m, c("a", "b", "a", "b"))
#-- by-vector
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
by(d$x, d$g, mean); by(d$x, d$g, summary)
#-- by-data-frame
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
by(d, d$g, function(e) mean(e$x)); by(d, d$g, function(e) e); by(d, list(G = d$g, H = d$h), nrow)
#-- by-value
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
b <- by(d, d$g, function(e) range(e$x)); do.call(rbind, b); b$a; lapply(b, sum); names(b); class(b)
#-- ave
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
ave(d$x, d$g); ave(d$x, d$g, FUN = function(v) v / sum(v)); ave(d$x, d$g, d$h, FUN = length); ave(1:4); d$m <- ave(d$x, d$g); d
#-- rowsum-vector
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
rowsum(x, g); rowsum(1:6, g, reorder = FALSE); rowsum(c(1, NA, 3), c(1, 1, 2)); rowsum(c(1, NA, 3), c(1, 1, 2), na.rm = TRUE)
#-- rowsum-matrix
d <- data.frame(x = c(4, 8, 15, 16, 23, 42), g = c("b", "a", "b", "c", "a", "c"), h = factor(c("u", "v", "u", "v", "u", "v")))
rowsum(matrix(1:6, 3), c("b", "a", "b")); rowsum(d["x"], d$g)
#-- rowsum-error-length
rowsum(1:3, 1:2)
#-- rowsum-error-character
rowsum("a", 1)
#-- interaction
x <- c(4, 8, 15, 16, 23, 42); g <- c("b", "a", "b", "c", "a", "c"); h <- c("u", "v", "u", "v", "u", "v")
interaction(g, h); interaction(g, h, drop = TRUE); interaction(c("a", "b"), c("x", "y"), lex.order = TRUE); levels(interaction(g, h, sep = "-")); interaction(1:2)
#-- interaction-error
interaction()
#-- relevel
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
relevel(f, ref = "high"); relevel(f, ref = 2); levels(relevel(factor(c("a", "b", "c")), "c"))
#-- relevel-error-level
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
relevel(f, "none")
#-- relevel-error-ordered
relevel(factor("a", ordered = TRUE), "a")
#-- relevel-error-not-factor
relevel(1:3, 1)
#-- levels-assign
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
levels(f) <- c("L", "M", "H"); f; levels(f)[2] <- "Mid"; f; levels(f)[levels(f) == "Mid"] <- "L"; f; levels(f) <- tolower(levels(f)); f
#-- levels-assign-merge
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
levels(f)[c(1, 3)] <- "x"; f; as.integer(f)
#-- levels-assign-list
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
levels(f) <- list(A = c("low", "mid"), B = "high"); f
#-- levels-assign-error
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
levels(f) <- c("a", "b")
#-- add-na
f <- factor(c("a", NA, "b")); addNA(f); levels(addNA(f)); is.na(addNA(f)); nlevels(addNA(f)); addNA(factor("a"), ifany = TRUE); tapply(1:3, addNA(f), sum); addNA(f) == "a"
#-- factor-subset-by-comparison
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
f[f != "mid"]; droplevels(f[f != "mid"]); sum(f == "low"); which(f == "mid"); "mid" == f; f == NA
#-- factor-compare-two
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
f == f; f == rev(f); factor("a") == factor("b"); factor("a") == factor(c("b", "c", "a"))
#-- factor-compare-error-levels
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
f == factor(c("a", "b", "a", "b", "a"))
#-- factor-compare-order
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
f < "mid"
#-- ordered-compare
o <- factor(c("S", "L", "M"), levels = c("S", "M", "L"), ordered = TRUE)
factor(c("S", "L"), levels = c("S", "M", "L"), ordered = TRUE) < "L"; o >= "M"; o[o > "S"]; o < o[2]; o < "Q"; "M" <= o; ifelse(o >= "M", "big", "small")
#-- ordered-group
o <- factor(c("S", "L", "M"), levels = c("S", "M", "L"), ordered = TRUE)
tapply(1:3, o, sum); split(1:3, o); max(o)
#-- factor-combine
f <- factor(c("low", "mid", "high", "mid", "low"), levels = c("low", "mid", "high"))
c(f, factor("zz")); c(factor("a"), factor("b"), factor("a")); c(factor("a"), "b"); c("b", factor("a")); c(factor("a"), NA); do.call(c, list(factor("a"), factor("b")))
#-- ordered-combine
o <- factor(c("S", "L", "M"), levels = c("S", "M", "L"), ordered = TRUE)
c(o, o); c(o, factor("S"))
#-- levels-as-value
sapply(list(a = factor("q"), b = factor(c("r", "s"))), levels); sapply(list(a = factor("q"), b = factor(c("r", "s"))), nlevels)
#-- str-nested-data-frame
str(list(d = data.frame(a = 1:2, b = c("x", "y")))); str(split(data.frame(a = 1:3, g = c("x", "y", "x")), c("x", "y", "x")))
#-- order-of-arguments
ave({cat("x\n"); 1:4}, {cat("g\n"); c(1, 1, 2, 2)}, FUN = {cat("F\n"); mean})
unsplit({cat("v\n"); list(1:2, 3:4)}, {cat("f\n"); factor(c(1, 1, 2, 2))}, drop = {cat("d\n"); TRUE})
interaction({cat("a\n"); 1:2}, {cat("b\n"); 1:2}, sep = {cat("s\n"); "-"}, lex.order = {cat("l\n"); TRUE}, drop = {cat("d\n"); TRUE})
split({cat("x\n"); 1:4}, {cat("g\n"); list(c(1, 1, 2, 2), c(1, 2, 1, 2))}, drop = {cat("d\n"); TRUE}, sep = {cat("s\n"); "-"}, lex.order = {cat("l\n"); TRUE})
tapply({cat("x\n"); 1:4}, {cat("g\n"); factor(c(1, 1, 2, 2), levels = 1:3)}, {cat("F\n"); mean}, simplify = {cat("s\n"); TRUE}, default = {cat("d\n"); 0})
#-- interaction-drop-before-sep
interaction(1:2, 1:2, sep = stop("s"), drop = stop("d"))
#-- unsplit-drop-error
unsplit(list(1, 2), list(1:2, 1:2), drop = stop("d"))
