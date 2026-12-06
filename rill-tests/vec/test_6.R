#-- rep-factor
f <- factor(c(x = "b", y = "a", z = "b"))
rep(f, 2)
as.character(rep(factor("a"), 2))
rep(f, each = 2, length.out = 5)
rep(f, times = c(1, 0, 2))
#-- rep-factor-empty
is.factor(rep(factor("a"), 0))
rep(factor(character(0), levels = "a"), length.out = 2)
#-- rep-len-factor
f <- factor(c(p = "a", q = "b"))
rep_len(f, 3)
levels(rep_len(factor(character(0), levels = "a"), 2))
#-- rev-factor
rev(factor(c(p = "a", q = "b", r = NA)))
as.character(rev(factor("a")))
is.ordered(rev(ordered(c("b", "a"))))
rev(ordered(c("b", "a"), levels = c("b", "a")))
#-- rep-ordered
rep(ordered(c("lo", "hi"), levels = c("lo", "hi")), 2)
#-- rep-names-only-kept
x <- c(a = 1L, b = 2L)
rep(x, 2)
rep_len(x, 3)
rev(x)
#-- rep-negative-fraction
rep(1, times = -0.5)
rep(1, each = -0.5)
rep(1, length.out = -0.5)
rep_len(1, -0.5)
rep(c(1, 2), times = c(-0.5, 1))
rep(1:2, times = c(-0.5, 2))
rep(1, times = -0.99)
#-- rep-negative-one
rep(1, times = -1)
#-- rep-each-negative-fraction-length
rep(1:2, each = -0.5, length.out = 2)
#-- rep-len-negative-one
rep_len(1, -1)
#-- constructors-negative-fraction
numeric(-0.5)
integer(-0.5)
logical(-0.5)
character(-0.5)
numeric("-0.5")
#-- constructor-negative-one
numeric(-1)
#-- seq-equal-ends-by
typeof(seq(1L, 1L, by = 1)); seq(TRUE, TRUE, by = 1); seq(TRUE, 1, by = 1); typeof(seq(1, TRUE, by = 1))
typeof(seq(1L, 1, by = 1)); typeof(seq(1, 1L, by = 1)); seq(TRUE, 1L, by = 2.5)
#-- seq-equal-ends-by-any-step
seq(1, 1, by = Inf); seq(1, 1, by = -Inf); seq(1, 1, by = 0); seq(1, 1, by = -1)
#-- seq-equal-ends-by-nan
seq(1, 1, by = NaN)
#-- seq-equal-ends-by-na
seq(1, 1, by = NA)
#-- seq-equal-ends-length-out
seq(TRUE, 1L, length.out = 3); typeof(seq(FALSE, 0, length.out = 3)); typeof(seq(1L, 1, length.out = 3))
seq(1L, TRUE, length.out = 3); seq(1, 1L, length.out = 3); seq(TRUE, 1L, length.out = 2); typeof(seq(1L, 1, length.out = 1))
seq(1L, 1L, length.out = 3); seq(TRUE, TRUE, length.out = 3)
#-- seq-zero-signs
1/seq(-0, 1, length.out = 3); 1/seq(-0, 0, length.out = 2); 1/seq(0, -0, length.out = 2)
1/seq(-0, 0, by = 1); 1/seq(0, -0, by = 1); 1/seq(-0, -0, by = 1)
1/seq(-0, 0, length.out = 1); 1/seq(0, -0, length.out = 3); 1/seq(1, -0, length.out = 3); 1/seq(-0, 2, length.out = 5)
1/seq(-0, by = 1, length.out = 2); 1/seq(to = -0, by = 1, length.out = 2)
1/seq(-0, 1, by = 0.5); 1/seq(1, -0, by = -0.5); 1/seq(-0, -1, by = -0.5)
#-- power-two-is-square
96.03^2 == 96.03 * 96.03; 95.97^2 == 95.97 * 95.97; (-96.03)^2 == 96.03 * 96.03
print(96.03^2, digits = 17); print(96.03 * 96.03, digits = 17)
x <- c(0.1, 1.1, 3.3, 96.03, 1e-160, 1e160, -7.77); x^2 == x * x
(-0)^2; Inf^2; (-Inf)^2; NaN^2; NA^2; 2L^2L; typeof(2L^2L)
#-- power-other-exponents
print(96.03^3, digits = 17); print(96.03^0.5, digits = 17); print(96.03^-2, digits = 17); print(2^10, digits = 17)
#-- print-sci-exponent-widths
c(-1, 1e-100)
c(1, 1e-100)
c(-1.5, 1e-100)
c(1e100, -2)
c(NA, 1e-100, -1)
c(-Inf, 1e-100, 1)
c(-1, 1e-99)
c(a = -1, b = 1e-100)
c(1e-300, -2e5, 3)
#-- seq-equal-zero-ends-any-by
typeof(seq(FALSE, 0L, by = 1L)); seq(FALSE, FALSE, by = 1); typeof(seq(0L, 0, by = 1)); typeof(seq(0, FALSE, by = 1))
seq(0, 0, by = NA); seq(0, 0, by = c(1, 2)); seq(0, 0, by = numeric(0)); seq(0L, 0L, by = NaN)
1/seq(FALSE, -0, by = NA); 1/seq(-0, 0, by = c(1, 2))
#-- seq-equal-ends-names
names(seq(c(a = 1L), 1, by = 1)); names(seq(1, c(a = 1), by = 1)); seq(c(a = 1), c(b = 1), by = 1)
names(seq(0, c(b = 0), by = 1)); names(seq(c(a = 0), 0, by = 1)); seq(c(a = 0L), c(b = 0L), by = NA)
#-- seq-equal-ends-by-length-two
seq(1, 1, by = c(1, 2))
#-- seq-equal-ends-by-empty
seq(TRUE, 1L, by = numeric(0))
#-- rep-len-factor-na
rep_len(factor(c("a", "b")), NA); rep_len(factor(c("a", "b")), NaN); rep_len(factor(c(p = "a")), NA_integer_)
#-- rep-len-factor-inf
rep_len(factor(c("a", "b")), Inf); rep_len(factor(c(p = "a")), -Inf); rep_len(ordered(c("b", "a"), levels = c("b", "a")), Inf)
