# Rill corpus: complex arithmetic part by part, on R 4.5.3: which NA or NaN is left, and the last digits.  In a grid
# each result is two letters or numbers, A for NA, N for NaN, I and J for Inf and -Inf, z for -0.
#-- cx-grid-times
w <- function(x) if (is.nan(x)) "N" else if (is.na(x)) "A" else if (x == Inf) "I" else if (x == -Inf) "J" else if (x == 0 && 1 / x < 0) "z" else format(x)
v <- c(1, NA, NaN, Inf, 0)
for (a in v) for (b in v) {
  for (c in v) for (d in v) { z <- complex(real = a, imaginary = b) * complex(real = c, imaginary = d); cat(w(Re(z)), w(Im(z)), " ", sep = "") }
  cat("\n")
}
#-- cx-grid-divide
w <- function(x) if (is.nan(x)) "N" else if (is.na(x)) "A" else if (x == Inf) "I" else if (x == -Inf) "J" else if (x == 0 && 1 / x < 0) "z" else format(x)
v <- c(1, NA, NaN, Inf, 0)
for (a in v) for (b in v) {
  for (c in v) for (d in v) { z <- complex(real = a, imaginary = b) / complex(real = c, imaginary = d); cat(w(Re(z)), w(Im(z)), " ", sep = "") }
  cat("\n")
}
#-- cx-grid-divide-far-apart
w <- function(x) if (is.nan(x)) "N" else if (is.na(x)) "A" else if (x == Inf) "I" else if (x == -Inf) "J" else if (x == 0 && 1 / x < 0) "z" else format(x)
v <- c(2, NA, NaN, Inf)
for (a in v) for (b in v) {
  for (e in list(c(1e200, 1e-200), c(1e-200, 1e200), c(1e300, -1e-9), c(-1e-9, 1e300), c(3, 2), c(2, 3))) {
    z <- complex(real = a, imaginary = b) / complex(real = e[1], imaginary = e[2]); cat(w(Re(z)), w(Im(z)), " ", sep = "") }
  cat("\n")
}
#-- cx-grid-outer
w <- function(x) if (is.nan(x)) "N" else if (is.na(x)) "A" else if (x == Inf) "I" else if (x == -Inf) "J" else if (x == 0 && 1 / x < 0) "z" else format(x)
v <- c(1, NA, NaN, Inf, 0)
for (a in v) for (b in v) {
  for (c in v) for (d in v) { z <- outer(complex(real = a, imaginary = b), complex(real = c, imaginary = d))[1]; cat(w(Re(z)), w(Im(z)), " ", sep = "") }
  cat("\n")
}
#-- cx-divide-near-the-largest
u <- 2^1023
for (d in list(c(u, 1), c(u, u), c(u / 2, u / 2), c(u * (1 - 2^-53), u * (1 - 2^-53)), c(1, u), c(u * 1.5, u / 3), c(u / 3, u * 1.5)))
  print(complex(real = 1.1 * u, imaginary = u / 7) / complex(real = d[1], imaginary = d[2]), digits = 17)
#-- cx-whole-power-digits
z <- complex(real = 1.0001, imaginary = 0.0003)
for (k in c(2, 3, 5, 7, 11, 100, 1023, 65535, 65536, -2, -3, -7, -65536)) print(z^k, digits = 17)
#-- cx-whole-power-past-65536
z <- complex(real = 1.0001, imaginary = 0.0003)
for (k in c(65536, 65537, 65538, -65537)) print(z^k, digits = 14)
#-- cx-log-near-one
for (h in c(0.6, 0.715, 0.8, 0.9, 0.99, 1.01, 1.1, 1.5, 1.7, 2)) {
  z <- complex(real = 0.8 * h, imaginary = 0.6 * h)
  print(c(z^1i, z^0.3), digits = 17)
}
#-- cx-log-where-the-forms-meet
x <- c(0.6186957061327129, 0.6570875556068946, 0.7032339655558585, 0.6617477510367307, 0.7064529573473983, 1.9900083305560516, 1.9949833513824418, 2.0049649230741493, 2.0099523980071696)
y <- c(0.33799500471596317, 0.2554622169060549, 0.04986972717573055, 0.2572740056784383, 0.07088172581924798, 0.1996668332936563, 0.20016600037689045, 0.14218177535208282, 0.14253546136042136)
for (k in seq_along(x)) print(complex(real = x[k], imaginary = y[k])^1i, digits = 17)
#-- cx-log-far
for (s in c(2^1023, 2^1022, 2^1021, 2^-1021, 2^-1022, 2^-1023, 2^-1060))
  print(complex(real = 1.1 * s, imaginary = 0.7 * s)^1i, digits = 17)
#-- cx-exp-digits
print(exp(complex(real = c(0.3, 1.7, -2.9, 700.1), imaginary = c(1, 2.2, -0.4, 5))), digits = 17)
#-- cx-mod-arg-digits
x <- complex(real = c(3.3, 0.1, 1e-200, 1e200, 7), imaginary = c(1.7, 0.3, 1e-200, 1e200, 0.9))
print(Mod(x), digits = 17)
print(Arg(x), digits = 17)
#-- cx-divide-where-the-ratio-underflows
for (e in c(1.37e-306, 4.4e-306, 1.9e-305, 2.8e-305, 3.0e-305, 4e-305, 1.3e-304, 1e-297)) for (big in c(1024, 1300)) {
  print(complex(real = 0, imaginary = 1.7e300) / complex(real = big, imaginary = e), digits = 17)
  print(complex(real = 1.9e300, imaginary = 0) / complex(real = big, imaginary = e), digits = 17)
  print(complex(real = 0, imaginary = 1.7e300) / complex(real = e, imaginary = big), digits = 17)
  print(complex(real = 1.9e300, imaginary = 0) / complex(real = e, imaginary = big), digits = 17)
}
#-- cx-divide-tie-and-signs
print(c(complex(real = 1.1, imaginary = 2.3) / complex(real = 3.7, imaginary = 3.7), 3i / 1i, (1+1i) / (1+1i)), digits = 17)
z <- c(3i / 1i, complex(real = 1, imaginary = -2) / complex(real = 0, imaginary = -0), complex(real = 1, imaginary = -2) / complex(real = -0, imaginary = 0))
1 / Re(z); 1 / Im(z)
#-- cx-divide-far-apart
u <- complex(real = c(2^-900 * 1.3, 2^300 * 1.3), imaginary = c(1.7, 2^-790 * 1.7))
v <- complex(real = c(2^1000 * 1.1, 2^600 * 1.1), imaginary = c(2^-80, 2^-500 * 1.9))
print(u / v, digits = 17)
#-- cx-power-overflows-in-one-part
print(complex(real = 9, imaginary = 1)^complex(real = 323.3, imaginary = 0.7), digits = 12)
print(complex(real = 9, imaginary = 1)^complex(real = 400.5, imaginary = 0.7), digits = 12)
print(complex(real = 9, imaginary = 0)^323.5, digits = 12)
#-- cx-power-just-not-whole
z <- complex(real = 1.1, imaginary = 0.7)
print(c(z^3, z^(3 + 2^-51), z^complex(real = 3, imaginary = 1e-320)), digits = 17)
#-- cx-divide-digits
a <- complex(real = c(1.1, 0.3, -2.7, 5.5, 0.1, 7.3), imaginary = c(2.3, 0.7, 1.9, -0.2, 0.9, 3.1))
print(a / complex(real = c(3.7, 1.9, -4.1, 2.9, 0.7, 6.1), imaginary = c(-0.9, 1.3, 3.3, 1.7, 0.3, 5.9)), digits = 17)
print(a / complex(real = c(-0.9, 1.3, 3.3, 1.7, 0.3, 5.9), imaginary = c(3.7, 1.9, -4.1, 2.9, 0.7, 6.1)), digits = 17)
#-- cx-divide-ratio-of-zero
b <- 2^900 * c(1.7, 1.1, 1.3, 1.9, 1.23, 1.77)
x <- complex(real = 2^-200 * 1.3, imaginary = b) / complex(real = 2^600 * 1.1, imaginary = 2^-480 * 1.9)
print(Re(x), digits = 17)
print(Im(x), digits = 17)
x <- complex(real = b, imaginary = 2^-200 * 1.3) / complex(real = 2^-480 * 1.7, imaginary = 2^600 * 1.3)
print(Re(x), digits = 17)
print(Im(x), digits = 17)
#-- cx-divide-equal-parts-of-the-divisor
print(complex(real = 1, imaginary = 1) / complex(real = 1, imaginary = -1), digits = 17)
print(complex(real = 0, imaginary = 0) / complex(real = 1, imaginary = -1), digits = 17)
print(complex(real = 2.7, imaginary = 2.7) / complex(real = -1.3, imaginary = 1.3), digits = 17)
z <- c(complex(real = 1, imaginary = 1) / complex(real = 1, imaginary = -1), complex(real = -3, imaginary = 3) / complex(real = 3, imaginary = 3))
1 / Re(z); 1 / Im(z)
#-- cx-log-far-from-one
for (s in c(1e200, 1e-200, 3e5, 7e-9)) print(complex(real = 1.1 * s, imaginary = 0.7 * s)^complex(real = 0, imaginary = 0.001), digits = 14)
#-- cx-divide-itself-far-apart
z <- complex(real = c(1e-200, 1.5), imaginary = c(1e200, 1.797e308))
1 / Im(z / z)
Re(z / z)
#-- cx-exp-past-the-largest-double
for (x in c(709, 710, 1000, 1400)) print(exp(complex(real = x, imaginary = 1e-310)), digits = 12)
#-- cx-divide-overflowing-steps
b <- 2^1023; z <- complex(real = b, imaginary = b)
z / z; z / (1+1i); (1+1i) / z; z / 2; (1e302+0i) / Inf; complex(real = Inf, imaginary = 1e302) / (2+1i)
n <- complex(real = -1.7e308, imaginary = 1.5e308)
n / complex(real = b, imaginary = b / 2); n / complex(real = b * (1 - 2^-53), imaginary = b / 2); n / complex(real = b * (1 - 2^-52), imaginary = b / 2)
#-- cx-divide-sign-of-zero-refused
1 / Re((-0.1+1e307i) / (1e308+1i))
#-- cx-negative-power-overflows
(1e-155+1e-156i)^(-2); (1e-155-1e-156i)^(-2); 1 / complex(real = -1e-310, imaginary = 3e-311)
#-- cx-exp-past-1419
exp(complex(real = 1420, imaginary = 1e-310)); exp(complex(real = 1455, imaginary = 5e-324)); exp(complex(real = 1454, imaginary = -5e-324))
#-- cx-exp-next-to-the-largest-double-refused
exp(complex(real = 710, imaginary = 0.9351681238115965))
#-- cx-exp-next-to-the-largest-double-negative-sine-refused
exp(complex(real = 710, imaginary = -0.9351681238115965))
#-- cx-exp-next-to-the-largest-double-negative-cosine-refused
exp(complex(real = 710, imaginary = 2.505964450606493))
#-- cx-exp-next-to-an-overflow-refused
exp(complex(real = 735, imaginary = 1.117561317580626e-11))
#-- cx-power-large-angle
0.85^1e7i; 2^1e16i; (3+4i)^1e7i; (0.6+0.8i)^3e7; (-3+0i)^1e12i; 2i^1e16i
#-- cx-power-large-angle-refused
0.85^1e16i
#-- cx-power-large-angle-lower-end-refused
(0.6579658045825787+0.259i)^complex(real = -104958706196228128, imaginary = 9.7e16)
#-- cx-power-large-angle-upper-end-refused
(1.2+1.6i)^complex(real = 13378042124509762, imaginary = 1e16)
#-- cx-power-large-parts-that-cancel-refused
(3+4i)^complex(real = 57616091359.449997, imaginary = 1e11)
#-- cx-power-large-real-exponent-refused
(0.6+0.8i)^1e12
#-- cx-power-large-parts-zero-or-infinite
(0.1+0.1i)^1e12; (3+4i)^1e12i; (0.3+0.2i)^1e12i; Mod((3+4i)^complex(real = 2e7, imaginary = 3e6))
#-- cx-divide-large-by-infinite
I <- complex(real = Inf, imaginary = Inf); K <- complex(real = -Inf, imaginary = Inf)
z <- c((1e308+1e308i)/I, (1e308-1e308i)/I, (1e308+1e308i)/K, (-1e308-1e308i)/I, 1e308/I, (1+1i)/K, (1e308-1e308i)/K)
z
1/Re(z)
1/Im(z)
#-- cx-power-of-a-large-base
1e200^1e6i
1e155^1e6i
(1e200+0i)^(1+1e6i)
1e200^2i
#-- cx-power-of-a-large-base-two-parts
(1e200+1e200i)^1e4i; (1e200+1e200i)^1e6i
