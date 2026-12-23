# Rill corpus: pretty(), .pretty() and nclass.Sturges(), as R 4.5.3 gives them (pretty.py); values printed to 17 digits.
#-- pretty-doc-examples
pretty(1:15); pretty(1:15, high.u.bias = 2); pretty(1:15, n = 4); pretty(1:15 * 2); pretty(1:20); pretty(1:20, n = 2); pretty(1:20, n = 10)
#-- pretty-doc-one-value
pretty(pi); pretty(1001.1001); pretty(1001.1001, shrink.sml = 0.2)
#-- pretty-doc-shrink
for (k in -7:3) cat("shrink=", formatC(2^k, width = 9), ":", formatC(pretty(1001.1001, shrink.sml = 2^k), width = 6), "\n")
#-- pretty-doc-min-n
for (x in 0:20) cat(x, ":", pretty(x, min.n = 0), "|", pretty(x, min.n = 4), "\n")
#-- pretty-exact-bits
for (r in list(c(0, 1), c(0.1, 0.35), c(-0.73, 0.3), c(-1e-8, 1e-7), c(0.023, 0.032), c(-0.35, 0.3), c(-0.1, 0.05)))
  cat(sprintf("%.17g", pretty(r)), "\n")
#-- pretty-grid-default
for (lo in c(-1234.5, -7.25, -0.0031, 0, 0.5, 3, 17.3, 999, 1e5 + 0.5))
  for (w in c(0.001, 0.37, 1, 6.3, 99, 12345))
    cat(sprintf("%.17g", pretty(c(lo, lo + w))), "\n")
#-- pretty-grid-n
for (n in 0:12) for (r in list(c(0, 9), c(-3.3, 47.1), c(0.0102, 0.0187), c(-5e6, -4.2e6)))
  cat(n, ":", sprintf("%.17g", pretty(r, n = n)), "\n")
#-- pretty-grid-biases
for (h in c(0, 0.5, 0.8, 1.5, 3)) for (f in c(0, 1, 1.7, 2.75, 5)) for (cc in c(1.3, 1.45, 2.5, 2.9, 4, 6.9, 7.2, 8.5))
  cat(h, f, cc, ":", pretty(c(0, 5 * cc), min.n = 0, high.u.bias = h, u5.bias = f), "\n")
#-- pretty-axis-settings
for (r in list(c(0, 1), c(-0.73, 0.3), c(3.7e-7, 3.99e-7), c(1098.45, 1988.66), c(-71.6, -67.2), c(5, 5), c(0, 0), c(-2.5, 1e-9)))
  for (n in c(3, 5, 7, 10))
    cat(sprintf("%.17g", pretty(r, n = n, min.n = 1, shrink.sml = 0.25, high.u.bias = 0.8, u5.bias = 1.7, f.min = 1.125, eps.correct = 2)), "\n")
#-- pretty-axis-bounds-false
for (r in list(c(0, 1), c(-0.73, 0.3), c(3.7e-7, 3.99e-7), c(1098.45, 1988.66), c(-71.6, -67.2), c(5, 5), c(0, 0))) {
  q <- .pretty(r, n = 5, min.n = 1, shrink.sml = 0.25, high.u.bias = 0.8, u5.bias = 1.7, f.min = 1.125, eps.correct = 2, bounds = FALSE)
  cat(sprintf("%.17g", c(q$ns, q$nu, q$n, q$unit)), "\n")
}
#-- pretty-eps-correct
for (ec in 0:2) for (r in list(c(24, 24.6056), c(-8, -7.99999999999998), c(0, 0.00095675), c(-9.12256, -1.12256), c(96, 96.001)))
  cat(ec, ":", sprintf("%.17g", pretty(r, eps.correct = ec)), "\n")
#-- pretty-small-ranges
for (x in c(0, 1e-5, 0.3, 3, 7.7, 10, 11.2, 49.9, 50.1, 190, 1310, 13910, -2259, 9714.74)) for (s in c(0.25, 0.75, 2)) for (m in 0:3)
  cat(x, s, m, ":", sprintf("%.17g", pretty(c(x, x), n = 5, min.n = m, shrink.sml = s)), "\n")
#-- pretty-small-threshold
for (k in c(1, 2, 3, 4, 5, 8, 16)) cat(k, ":", sprintf("%.17g", pretty(c(1, 1 + k * .Machine$double.eps), n = 5)), "\n")
#-- pretty-min-n-widening
for (r in list(c(0, 9), c(0.5, 9), c(10, 19), c(-9, 0), c(-9, -0.5), c(-19, -10), c(-4, 5), c(-5, 4), c(0, 0), c(0, 3.1), c(-3.1, 0)))
  for (mn in 4:6) cat(r, mn, ":", pretty(r, n = 6, min.n = mn, high.u.bias = 50), "\n")
#-- pretty-near-zero-snap
for (N in c(9, 13, 50, 1000)) { v <- pretty(c(-0.1 * N / 7, 0.11 * N / 13), n = N); cat(N, sprintf("%.17g", v[abs(v) < 1e-9]), "\n") }
#-- pretty-negative-zero-end
for (r in list(c(-46407.53, -3425.94), c(-9.12256, -1.12256), c(-6.5e-6, -1e-6))) for (ec in 0:2) { v <- pretty(r, eps.correct = ec); cat(ec, 1 / v[length(v)], "\n") }
#-- pretty-x-forms
pretty(c(1, NA, 3)); pretty(c(TRUE, FALSE)); pretty(factor(1:3)); pretty(c(a = 1, b = 10)); pretty(matrix(1:4, 2)); pretty(c(-Inf, 2, Inf, 8))
#-- pretty-no-finite
pretty(numeric(0)); pretty(NA); pretty(c(-Inf, Inf)); pretty(NULL); pretty(numeric(0), n = -1)
#-- pretty-argument-forms
pretty(1:10, 3); pretty(x = 1:10, foo = 3); pretty(1:10, n = 2.7); pretty(1:10, n = c(3, 5)); pretty(1:10, min.n = 2.5); pretty(1:10, eps.correct = 1.5); pretty(1:10, n = TRUE); pretty(1:10, n = 0, min.n = 0); pretty(1:10, shrink.sml = c(0.5, -1))
#-- pretty-n-integer
typeof(pretty(1L:3L)); names(pretty(c(a = 1, b = 9)))
#-- pretty-invalid-n
pretty(1:10, n = -1, min.n = -1)
#-- pretty-invalid-n-na
pretty(1:10, n = NA)
#-- pretty-invalid-n-inf
pretty(1:10, n = Inf)
#-- pretty-invalid-n-big
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }); w(tryCatch(pretty(1:10, n = 1e10), error = function(e) cat(conditionMessage(e), "\n")))
#-- pretty-invalid-n-empty
pretty(1:10, n = numeric(0))
#-- pretty-invalid-n-null
pretty(1:10, n = NULL)
#-- pretty-invalid-min-n
pretty(1:10, min.n = -1, high.u.bias = -1)
#-- pretty-invalid-min-n-above-n
pretty(1:10, n = 5, min.n = 6)
#-- pretty-invalid-min-n-inf
pretty(1:10, min.n = Inf)
#-- pretty-invalid-shrink
pretty(1:10, shrink.sml = 0, eps.correct = 5)
#-- pretty-invalid-shrink-inf
pretty(1:10, shrink.sml = Inf)
#-- pretty-invalid-high-u-bias
pretty(1:10, high.u.bias = -1, u5.bias = -1)
#-- pretty-invalid-high-u-bias-na
pretty(1:10, high.u.bias = NA)
#-- pretty-invalid-u5-bias
pretty(1:10, u5.bias = Inf)
#-- pretty-invalid-f-min
pretty(1:10, eps.correct = 5, f.min = 0)
#-- pretty-invalid-f-min-na
pretty(1:10, f.min = NA)
#-- pretty-invalid-eps-correct
pretty(1:10, eps.correct = -1)
#-- pretty-invalid-eps-correct-na
pretty(1:10, eps.correct = NA)
#-- pretty-missing-x
pretty()
#-- dot-pretty-bounds
.pretty(c(1, 15)); .pretty(c(1, 15), bounds = FALSE)
#-- dot-pretty-forms
.pretty(c(3, 3)); .pretty(c(0, 0)); .pretty(c(NA, 1)); .pretty(c(-1, 1), eps.correct = 2); str(.pretty(c(0.1, 0.35), bounds = FALSE))
#-- dot-pretty-invalid-n
.pretty(1:10, n = -1)
#-- dot-pretty-invalid-bounds
.pretty(1:3, bounds = NA)
#-- nclass-sturges
nclass.Sturges(numeric(0)); nclass.Sturges(1); nclass.Sturges(1:2); nclass.Sturges(1:3); nclass.Sturges(1:100); nclass.Sturges(1:1024); nclass.Sturges(1:1025); nclass.Sturges(c(NA, 1)); nclass.Sturges("a"); nclass.Sturges(list(1, 2, 3)); nclass.Sturges(NULL); typeof(nclass.Sturges(1:10))
#-- nclass-sturges-breaks
for (k in c(5, 20, 100, 1000)) { x <- seq(0, 7, length.out = k); cat(k, nclass.Sturges(x), ":", pretty(range(x), nclass.Sturges(x)), "\n") }
#-- dot-pretty-zero-bound-sign
for (ec in 0:2) for (n in c(1, 2, 3, 5, 7, 10)) { q <- .pretty(c(-1, 0), n = n, eps.correct = ec); cat(ec, n, 1 / q$u, 1 / q$l, "\n") }
for (ec in 0:2) { q <- .pretty(c(0, 1), eps.correct = ec); cat(ec, 1 / q$l, "\n") }
q <- .pretty(c(-3, 0), bounds = FALSE); cat(1 / q$nu, "\n"); v <- pretty(c(-1, 0)); cat(1 / v, "\n")
#-- dot-pretty-bounds-coerced
str(.pretty(1:3, bounds = 1)); str(.pretty(1:3, bounds = 0)); str(.pretty(1:3, bounds = "TRUE")); str(.pretty(1:3, bounds = c(FALSE, TRUE)))
#-- dot-pretty-n-check-before-bounds
.pretty(1:3, n = -1, bounds = NA)
#-- dot-pretty-n-truncated
.pretty(1:3, n = 2147483647.5, min.n = 0)$n
#-- dot-pretty-min-n-past-n
.pretty(1:3, min.n = 2147483647.5)
#-- pretty-eps-correct-past-integer
pretty(1:3, eps.correct = 2147483648)
#-- pretty-default-u5-bias-overflow
tryCatch(pretty(1:3, high.u.bias = 1.2e308), error = function(e) cat(conditionMessage(e), "\n"))
#-- pretty-result-type
typeof(pretty(range(mtcars$mpg), n = 6, min.n = 1)); typeof(pretty(c(1e6, 5e6), n = 3, min.n = 1)); typeof(pretty(c(1, 10), n = 4, min.n = 1)); typeof(pretty(c(-3.5, 7), n = 3, min.n = 1))
#-- pretty-result-type-grid
for (r in list(c(10.4, 33.9), c(1, 15), c(0, 9), c(-7, 7), c(-7, 7.5), c(5, 5), c(0.1, 0.35), c(3e9, 4e9), c(1e6, 5e6), c(-20, -3))) for (ec in c(0, 2))
  cat(r, ec, ":", typeof(pretty(r, eps.correct = ec)), is.integer(pretty(r, n = 3, eps.correct = ec)), "\n")
#-- pretty-result-type-one-value
typeof(pretty(5, min.n = 0)); typeof(pretty(0.5, min.n = 0)); typeof(pretty(c(5, 5), n = 0, min.n = 0))
#-- dot-pretty-vector-counts
str(.pretty(1:3, min.n = c(1L, 2L))); str(.pretty(1:3, eps.correct = c(0L, 2L))); str(.pretty(c(0, 1), eps.correct = c(2L, 0L), bounds = FALSE)); pretty(1:3, min.n = c(1L, 2L)); pretty(c(1, 1), min.n = c(4L, 0L)); pretty(c(1, 1), min.n = c(0L, 4L))
#-- dot-pretty-vector-min-n-checked
pretty(c(1, 1), min.n = c(9L, 2L))
#-- dot-pretty-bounds-empty
.pretty(1:3, bounds = logical(0))
#-- dot-pretty-bounds-null
.pretty(1:3, bounds = NULL)
#-- dot-pretty-bounds-list
.pretty(1:3, bounds = list(TRUE))
#-- dot-pretty-no-finite-values
.pretty(numeric(0)); print(.pretty(numeric(0))); print(.pretty(c(NA_real_, Inf, -Inf))); print(.pretty(NULL)); print(.pretty(numeric(0), n = -1)); print(.pretty(NA, bounds = NA)); f <- function() .pretty(numeric(0)); f(); cat("end\n")
#-- pretty-complex
pretty(c(1+0i, 3+0i)); pretty(complex(real = c(1, Inf, NA, 7), imaginary = 0)); str(.pretty(c(1+0i, 3+0i))); typeof(pretty(c(1e6, 5e6) + 0i, n = 3, min.n = 1)); pretty(complex(0))
#-- pretty-table
x <- table(c("a", "b", "a")); pretty(x); str(.pretty(x)); nclass.Sturges(x); pretty(table(c(1, 1, 2, 3, 3, 3)), n = 3)
#-- pretty-f-min-correction
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(sub("R_pretty()", "", conditionMessage(w), fixed = TRUE), "\n"); invokeRestart("muffleWarning") }); w(pretty(1:3, f.min = 1e308))
#-- pretty-f-min-correction-forms
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(sub("R_pretty()", "", conditionMessage(w), fixed = TRUE), "\n"); invokeRestart("muffleWarning") }); w({ str(.pretty(1:3, f.min = 1e308, bounds = FALSE)); print(pretty(c(0, 1e-6), f.min = 1e303)); print(pretty(c(1, 2), f.min = 1e307, eps.correct = 2)); print(pretty(c(1, 2), f.min = 2.2e307)); print(pretty(c(1, 1.5), f.min = 1e306)) })
#-- dot-pretty-no-finite-values-lazy
b <- TRUE; print(.pretty(numeric(0), bounds = (b <- FALSE))); print(b); print(.pretty(NA, n = stop("forced"))); print(pretty(c(NA, Inf), n = stop("forced")))
#-- pretty-arguments-evaluation-order
r <- .pretty({cat("x\n"); 1:3}, bounds = {cat("b\n"); TRUE}, eps.correct = {cat("e\n"); 0L}, n = {cat("n\n"); 5L}, min.n = {cat("m\n"); 1}, f.min = {cat("f\n"); 2^-20}, u5.bias = {cat("u\n"); 2}, high.u.bias = {cat("h\n"); 1.5}, shrink.sml = {cat("s\n"); 0.75}); str(r)
r <- pretty(1:3, zz = {cat("never\n"); 1}, eps.correct = {cat("e\n"); 0}, f.min = {cat("f\n"); 2^-20}, n = {cat("n\n"); 5}); print(r)
print(tryCatch(pretty(1:3, n = {cat("n\n"); -1}, min.n = {cat("m\n"); 1}, f.min = {cat("f\n"); 1}), error = function(e) conditionMessage(e)))
#-- pretty-f-min-correction-eps-correct-fraction
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(sub("R_pretty()", "", conditionMessage(w), fixed = TRUE), "\n"); invokeRestart("muffleWarning") }); w(pretty(c(1e-16, 2e-16), f.min = 1e308, eps.correct = 0.5))
#-- pretty-f-min-correction-eps-correct-fraction-type
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(sub("R_pretty()", "", conditionMessage(w), fixed = TRUE), "\n"); invokeRestart("muffleWarning") }); w(typeof(pretty(1:3, f.min = 1e308, eps.correct = 0.5)))
#-- pretty-eps-correct-fraction-no-zeroing
r <- pretty(c(1, 10), n = 4, eps.correct = 0.5); print(typeof(r)); print(r); w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(sub("R_pretty()", "", conditionMessage(w), fixed = TRUE), "\n"); invokeRestart("muffleWarning") }); r <- w(pretty(c(-3e-16, 5e-16), f.min = 1e308, eps.correct = 0.5)); print(r)
#-- pretty-x-coercion-warning-call
pretty(as.integer(c("a", "3", "5"))); pretty(as.integer("a")); f <- function(v) pretty(v, n = 3); f(as.integer(c("a", "3")))
#-- pretty-x-warning-calls
pretty(x = {warning("w1"); warning("w2"); 1:3})
#-- pretty-argument-coercion-warning-call
pretty(1:3, n = as.integer(c("4", "a"))); pretty(1:3, min.n = as.integer(c("1", "a"))); f <- function(v, k) pretty(v, n = k); f(1:3, as.integer(c("4", "a")))
#-- pretty-argument-warning-calls
pretty(1:3, n = {warning("n"); 5}, min.n = {warning("m"); 1}, shrink.sml = {warning("s"); 0.75}, high.u.bias = {warning("h"); 1.5}, u5.bias = {warning("u"); 2}, eps.correct = {warning("e"); 0}, f.min = {warning("f"); 2^-20})
#-- pretty-x-and-argument-warning-calls
f <- function() pretty(as.integer(c("a", "3", "5")), n = {warning("w"); as.integer("b"); 4}, f.min = 1e308); f()
#-- pretty-forwarded-and-aliased-warning-calls
w <- function(expr) withCallingHandlers(expr, warning = function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }); f <- function(...) pretty(...); w(f(as.integer(c("a", "3", "5")), n = {warning("w"); 4})); p <- pretty; w(p(as.integer(c("a", "3", "5")), n = {warning("w"); 4})); w(lapply(list(1:3), pretty, n = as.integer(c("4", "a"))))
#-- pretty-warning-in-a-called-function
f <- function() as.integer("a"); pretty(c(1:3, f()), n = c(4, f())); pretty({warning("w", call. = FALSE); 1:3})
#-- pretty-nested-warning-calls
pretty(pretty(as.integer(c("a", "3", "5")), n = {warning("i"); 3}), n = {warning("o"); 3})
#-- pretty-argument-warning-before-error
pretty(1:3, n = -1, min.n = {warning("w"); 1})
#-- dot-pretty-warning-calls
.pretty(as.integer(c("a", "3", "5")))$n; f <- function(...) .pretty(...)$n; f({warning("x"); 1:3}, n = {warning("n"); 4L}, bounds = {as.integer("a"); TRUE}); .pretty(as.integer("a"))
#-- pretty-x-error-call
f <- function() pretty(stop("x")); f()
#-- pretty-argument-error-call
f <- function() pretty(1:3, n = stop("x")); f()
#-- pretty-argument-error-in-a-called-function
g <- function() stop("x"); p <- pretty; p(1:3, n = g())
#-- dot-pretty-argument-error-call
f <- function() .pretty(1:3, n = stop("x")); f()
