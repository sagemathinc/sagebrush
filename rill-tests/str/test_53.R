# Rill corpus: sprintf() of a format that isn't character, and of complex values (R 4.5.3).  Each case runs in a fresh
# R session; its recorded output is test_53.out.json (run.py --regen).
#-- sprintf-fmt-integer
sprintf(5L, 2)
#-- sprintf-fmt-null
sprintf(NULL, 1)
#-- sprintf-fmt-factor
sprintf(fmt = factor("a"))
#-- sprintf-complex
sprintf("%s", 1+2i); sprintf("%s", c(1+2i, 1.5-3i, NA)); sprintf("%s and %s", c("a", "b"), c(1i, 2)); sprintf("%2$s %1$s", 1i, 2+0i); sprintf("%s", complex(0))
#-- sprintf-complex-fields
sprintf("%8s|%-8s|", 1i, NA_complex_); sprintf("%.3s", 1/3+1i); sprintf("%*s", 8, 1i); sprintf(c("%s", "%5s"), c(1i, NA))
#-- sprintf-complex-digits
options(digits = 3); sprintf("%s", c(1/3+1i, 1e10+1i, 1e5+0i, 1e-5i, 123456.789-1i)); sprintf("%s", complex(real = c(NA, NaN, Inf), imaginary = c(1, 1, -Inf)))
#-- sprintf-complex-integer-conversion
sprintf("%d", 1i)
#-- sprintf-complex-converted-once
sprintf(c("a", "%s"), 1i)
