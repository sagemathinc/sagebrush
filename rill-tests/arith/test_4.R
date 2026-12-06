# Rill corpus: complex arithmetic (lib/_rill/base.py) and the NA/NaN order of vector + and *, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- cx-div-zero-sign
1i / -0; 1i / 0; -1i / -0; (1+1i) / -0; complex(real = 1, imaginary = -0) / 0; 0i / 0
#-- cx-div-overflow
z <- complex(real = 2^1023, imaginary = 2^1023); z / z; z / (1+1i); (1+1i) / z; z / 2
#-- cx-div-smith
options(digits = 17); (1+2i) / (3+4i); (-0.01437586240829979+0.5i) / (0.1+1i); (1e300+1.39i) / (-0.41-222390i); (-1+2^1023*1i) / (-2.5+0.1i)
#-- cx-div-signed-zero
(0+13686i) / (0+3i); (1e-300-1i) / (1e-300-1i); (0+0.14i) / (-1.06+0i)
#-- cx-div-inf
(Inf+1i) / (1+1i); (1+1i) / (Inf+0i); 1 / complex(real = Inf, imaginary = Inf); (8.98846567431158e+307+0.0018i) / complex(real = -0, imaginary = -0.0286)
#-- cx-div-subnormal-refused
complex(real = 1e-310, imaginary = 1e-310) / (1+1i)
#-- cx-mul-annexg
Inf * (1+1i); complex(real = Inf, imaginary = NaN) * 2i; (1e308+1e308i) * (1e308+1e308i); NaN * 1i; complex(real = NaN, imaginary = Inf) * complex(real = 0, imaginary = 1)
#-- cx-pow-zero
0i^1i; 0i^(1+0i); 0i^0.5; 0i^-1; 0i^-2; 0i^-1.5; 0i^(0.5+1i); 0i^(-0.5+1i); 0i^0
#-- cx-pow-na
NA_complex_^0; NA_complex_^0i; complex(real = NA, imaginary = 1)^0; NA_complex_^1; NA_complex_^2; 1^NA_complex_
#-- cx-pow-precision
options(digits = 17); (2^1023)^1i; 2^1023^1i; (2+0i)^(1e5i); 10^(3i)
#-- cx-pow-inf
Inf^1i; (Inf+0i)^1i; complex(real = Inf, imaginary = 1)^2i; 1i^Inf; (1+1i)^Inf; (2+0i)^-Inf; (1e-200+0i)^-2
#-- cx-pow-integer
(1+1i)^10; (1+2i)^-3; (0.5+0.5i)^-20; (2+0i)^1024; 1i^65536; (1+1i)^65537
#-- cx-na-part-add
w <- complex(real = NA, imaginary = 1); x <- 1i + w; x; Re(x); Im(x); is.na(x); Im(-x); Im(x - x); Im(x * 1); Im(x / 2); Im(x^2)
#-- cx-na-part-constructor
z <- complex(real = NA, imaginary = 1); z; Re(z); Im(z); z <- complex(real = 1, imaginary = NA); Re(z); Im(z); z <- complex(real = NA, imaginary = NA); Im(z); Im(complex(modulus = NA, argument = 1))
#-- cx-na-coercion
Im(as.complex(NA)); Im(as.complex(NA_real_)); Im(as.complex(NA_integer_)); Im(c(NA, 1i)); Im(NA_real_ + 1i); Re(NA_real_ + 1i); Im(NA + 1i); Im(1i * NA_real_)
#-- cx-na-complex-constant
NA_complex_; typeof(NA_complex_); Re(NA_complex_); Im(NA_complex_); is.na(NA_complex_); NA_complex_ + 1i
#-- cx-na-is-nan
is.nan(complex(real = NA, imaginary = 1)); is.nan(complex(real = NaN, imaginary = NA)); is.nan(NA_complex_); is.nan(complex(real = NaN, imaginary = 1)); is.finite(complex(real = NA, imaginary = 1)); is.infinite(complex(real = NA, imaginary = Inf))
#-- cx-na-as-double
as.double(complex(real = NA, imaginary = 1)); as.integer(complex(real = NA, imaginary = 2)); as.logical(complex(real = NA, imaginary = 0)); as.character(complex(real = NA, imaginary = 1))
#-- cx-na-print
print(c(complex(real = NA, imaginary = 1), 1.5+2i)); c(1i, NA); complex(real = NaN, imaginary = 1)
#-- cx-na-div-zero
Im(complex(real = NA, imaginary = 1) / 0); Re(Inf * complex(real = NA, imaginary = 1)); Im(Inf * complex(real = NA, imaginary = 1))
#-- cx-na-sum
Im(sum(c(1i, complex(real = NA, imaginary = 1)))); sum(complex(real = c(-Inf, Inf, NA), imaginary = c(0, 0, 1))); Re(mean(complex(real = c(NA, NaN), imaginary = 1))); is.nan(Re(mean(complex(real = c(NaN, NA), imaginary = 1))))
#-- cx-mod-empty
typeof(complex() %% 1); complex() %/% 1i; 1i %% numeric(0); numeric(0) %/% 1i
#-- cx-mod-nonempty
1i %% 1
#-- re-im
Re(c(a = 1+2i, b = 3i)); Im(matrix(c(1i, 2i), 1)); Re(1L); Im(TRUE); typeof(Im(1L)); Im(numeric(0)); Im(NA_real_); Re(NA); Im(c(a = NA_integer_, b = 2L)); Re(NaN); Im(NaN); Re(1:3 + 0i)
#-- re-errors-null
Re(NULL)
#-- re-errors-character
Re("a")
#-- im-errors-list
Im(list(1))
#-- re-errors-factor
Re(factor("a"))
#-- re-arity
Re()
#-- re-arity-two
Re(1, 2)
#-- re-name
Re(x = 1i)
#-- na-nan-plus
x <- c(NaN, NaN); y <- c(NA_real_, NA_real_); is.nan(c(NA_real_ + NaN, NaN + NA_real_, x + NA_real_, NA_real_ + x, y + x, x + y, NaN + y, y + NaN))
#-- na-nan-times
x <- c(NaN, NaN); y <- c(NA_real_, NA_real_); is.nan(c(x * y, y * x, NaN * y, y * NaN, x[1] * y, rep(NaN, 4) * y, y * rep(NaN, 4)))
#-- na-nan-integer
is.nan(c(NaN + NA_integer_, c(NaN, NaN) + NA_integer_, NaN + c(NA_integer_, NA_integer_), NA_integer_ + c(NaN, NaN), c(NaN, NaN) * c(NA_integer_, NA_integer_)))
#-- na-nan-other-ops
x <- c(NaN, NaN); y <- c(NA_real_, NA_real_); is.nan(c(x - y, y - x, x / y, y / x, x^y, y^x, x %% y, x %/% y, y %/% x))
#-- na-nan-logical
is.nan(c(NaN + c(NA, NA), c(NA, NA) + NaN, NaN * c(NA, NA), c(NaN, NaN, NaN, NaN) * c(NA, NA)))
#-- cx-pow-exp-overflow
complex(real = 8.98846567431158e+307, imaginary = -2.599297264125198)^complex(real = 1.258997174911201, imaginary = 1e-154)
#-- cx-pow-libm-17-digits
options(digits = 17); complex(real = 1.9870187910273671, imaginary = 0.06407302392699935)^complex(real = -0.10481695784255862, imaginary = 0.8847815506160259)
#-- cx-pow-libm-default-digits
complex(real = 1.9870187910273671, imaginary = 0.06407302392699935)^complex(real = -0.10481695784255862, imaginary = 0.8847815506160259)
#-- cx-pow-zero-missing
complex(real = 0, imaginary = 0)^NA; complex(real = 0, imaginary = 0)^NaN; complex(real = 0, imaginary = -0)^NaN; 0i^complex(real = 1, imaginary = NaN); is.na(complex(real = 0, imaginary = 0)^NA)
#-- cx-pow-one
complex(real = Inf, imaginary = 0)^1; Im(complex(real = NA, imaginary = 1)^1); Im(complex(real = NaN, imaginary = 1)^1); sprintf("%.17g", Im(complex(real = 1e-300, imaginary = -0)^1))
#-- cx-pow-whole-from-one
sprintf("%.17g", Im((-1+0i)^2)); (2+0i)^1024; complex(real = Inf, imaginary = 0)^2; is.na(complex(real = NA, imaginary = 1)^2); complex(real = 1.7976931348623157e308, imaginary = 1e-310)^2
#-- cx-pow-na-general
complex(real = NA, imaginary = Inf)^complex(real = 1, imaginary = NaN); complex(real = NA, imaginary = 1)^0.5; is.nan((2+1i)^NA_complex_)
#-- cx-na-nan-order
is.nan(complex(real = NA, imaginary = -1) * complex(real = 1e300, imaginary = NaN)); is.nan(complex(real = NaN, imaginary = NA) / complex(real = 1, imaginary = 2)); Im(complex(real = -1, imaginary = NaN) + complex(real = 2, imaginary = NA)); Re(complex(real = NaN, imaginary = 1) + complex(real = NA, imaginary = 2)); Re(complex(real = NA, imaginary = 1) + complex(real = NaN, imaginary = 2)); is.nan(Re(complex(real = NA, imaginary = 1) - complex(real = NaN, imaginary = 1)))
#-- cx-na-nan-divide
is.nan(c(Re(1 / complex(real = NA, imaginary = 0)), Im(1 / complex(real = NA, imaginary = 0)), Re(1 / complex(real = 0, imaginary = NA)), Im(1 / complex(real = 0, imaginary = NA))))
#-- cx-sum-arguments
sum(complex(real = NA, imaginary = 1), complex(real = NaN, imaginary = 1)); sum(complex(real = NaN, imaginary = 1), complex(real = NA, imaginary = 1)); sum(c(complex(real = NA, imaginary = 1), complex(real = NaN, imaginary = 1))); sum(c(complex(real = NaN, imaginary = 1), complex(real = NA, imaginary = 1)))
#-- cx-sum-mixed
sum(1i, NA, complex(real = NaN, imaginary = 0)); Re(sum(1i, NA_real_)); Re(sum(1i, NA_real_, complex(real = NaN, imaginary = 0))); sum(1i, NA_integer_); Re(sum(complex(real = NaN, imaginary = 0), NA_real_)); Re(sum(c(1, NA), 1i)); Re(sum(NaN, NA_real_, 1i)); Re(sum(NA_real_, NaN, 1i)); sum(complex(real = c(NA, 1), imaginary = 1), na.rm = TRUE)
#-- cx-mean-missing
mean(complex(real = c(NA, NaN), imaginary = 1)); mean(c(1i, NA)); is.nan(Re(mean(complex(real = c(NaN, NA), imaginary = 1))))
