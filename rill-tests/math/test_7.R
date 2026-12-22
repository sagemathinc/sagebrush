# Rill corpus: complex numbers' Mod, Arg and Conj, sqrt and exp of a complex vector, and str() of one (plan80 family 2).  Each case runs in a fresh R session.
#-- cplx-mod-arg-conj
Mod(3+4i); Arg(c(1i, -1i, -1+0i)); Conj(3+4i); Conj(c(a = 1+1i)); Mod(c(z = -3+4i, w = 1i))
#-- cplx-mod-arg-conj-real
Mod(c(a = -3, b = 4)); typeof(Mod(-3L)); Arg(c(1, -1, 0, -0, NA)); Arg(-2L); Conj(-2L); typeof(Conj(-2L)); Conj(2.5); Mod(TRUE)
#-- cplx-mod-arg-na
Mod(NA_complex_); Arg(NA_complex_); Conj(NA_complex_); Mod(complex(real = NaN, imaginary = 1)); Mod(complex(real = Inf, imaginary = NaN)); Arg(NaN)
#-- cplx-mod-string
Mod("a")
#-- cplx-sqrt
sqrt(as.complex(-4)); sqrt(c(a = -4+0i, b = 1i)); sqrt(NA_complex_); sqrt(matrix(c(-1+0i, 4+0i), 1)); sqrt(3+4i); sqrt(-5-12i)
#-- cplx-sqrt-edges
sqrt(complex(real = -0, imaginary = 0)); sqrt(complex(real = -Inf, imaginary = 1)); sqrt(complex(real = -4, imaginary = -0)); sqrt(c(2i, -8i, 0.5i))
#-- cplx-exp
exp(1i); exp(c(0i, 1+1i, -Inf+0i)); exp(1i * pi); exp(c(a = 2-1i))
#-- cplx-exp-edges
exp(complex(real = 1000, imaginary = 0)); exp(complex(real = 1000, imaginary = 1)); exp(NA_complex_); exp(complex(real = 1, imaginary = Inf))
#-- cplx-str
str(1+2i); str(c(1+2i, NA, 3.5-1i)); str(complex(0)); str(c(a = 1i)); str(seq(1, 20) + 1i)
#-- cplx-str-formats
str(c(1.23456+2.5i, 3i)); str(pi + 1i); str(c(1+1i, 2+2i, 3+3i, 4+4i)); str(c(1e10+1i, 2i)); str(c(0.001234+1i, 100+0.5i, 3i, 4, 5))
#-- cplx-str-more
str(c(-1.5-2.25i, 1e-3i)); str(123456+1i); str(c(a = 1+2i, b = 3i)); str(list(a = 1:3, z = c(1i, 2))); str(c(1.5+2i, NaN+1i, Inf-1i)); str(complex(real = 1/3, imaginary = 2/3))
#-- cplx-sqrt-subnormal-axis
sqrt(5e-324i); sqrt(complex(real = 0, imaginary = -1e-310))
#-- cplx-str-imaginary-magnitudes
str(c(-6+89031.2749i, -6511-2.1144i, 0+0.6011i)); str(c(1-0.001i, 2+300i))
