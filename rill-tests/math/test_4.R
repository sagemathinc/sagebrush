# Rill corpus: the trigonometric functions and sign (plan80 family 2): sin, cos, tan, asin, acos, atan, sinpi, cospi, tanpi and sign on ordinary values, names and dim kept, NaNs warned in the function's own call.  Each case runs in a fresh R session.
#-- trig-basic
sin(0); cos(0); tan(0); atan(1); acos(1); asin(0.5)
#-- trig-named-na
x <- c(a = 0, b = 1, c = -2.5, d = NA, e = NaN); sin(x); cos(x); tan(x)
#-- trig-integer-matrix
m <- matrix(1:4, 2); sin(m); cos(m); atan(m)
#-- trig-inverse-domain
asin(c(0, 0.5, 2)); acos(c(1, -1, 2)); atan(c(1, -Inf, NA))
#-- trig-inf-warns
sin(Inf); cos(-Inf); tan(Inf)
#-- trig-pi-multiples
sinpi(c(0.5, 1, 1.5, 2, -0.5, 0.25, 3.5)); cospi(c(0.5, 1, 1.5, 2, 0.25)); tanpi(c(0, 0.25, 1, 0.75, -0.25))
#-- trig-pi-zeros-positive
1 / sinpi(c(-2, -1, 0, 1, 2)); 1 / cospi(c(-1.5, -0.5, 0.5)); 1 / tanpi(c(-1, 0, 1))
#-- trig-pi-nan
sinpi(Inf); cospi(-Inf); tanpi(0.5); tanpi(c(-0.5, 1.5))
#-- trig-pi-vs-plain
sprintf("%.17g", c(sinpi(0.1), sin(pi * 0.1), cospi(0.3), tanpi(1.3), tanpi(0.3)))
#-- sign-double
sign(c(-2, 0, 3, NA, NaN)); 1 / sign(-0)
#-- sign-integer-logical
s <- sign(c(-2L, 0L, 5L, NA)); s; typeof(s); sign(TRUE); typeof(sign(c(TRUE, FALSE)))
#-- sign-attrs
sign(c(a = -1.5, b = 2)); sign(matrix(c(-1, 0, 2, -3), 2))
#-- trig-errors
sin("a")
#-- trig-sign-factor
sign(factor("a"))
#-- trig-table
t1 <- table(c("a", "b", "b")); sin(t1); sign(t1)
