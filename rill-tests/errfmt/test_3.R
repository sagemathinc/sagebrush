# Rill corpus: numbers in a deparsed call follow options(scipen) (15 significant digits; digits doesn't apply): the error header, printed calls, formulas and closures (#3553, #3707).
#-- scipen-error-header
options(scipen = -5); log(-1, "a")
#-- scipen-warning-header
options(scipen = -5); sqrt(-1)
#-- scipen-digits-not-applied
options(digits = 3); sqrt(-1.23456)
#-- scipen-quote
options(scipen = -5); quote(f(10))
#-- scipen-print-quote
options(scipen = -5); print(quote(f(10)))
#-- scipen-quote-numbers
options(scipen = -5); quote(f(1.5, 100000, 1e-20, 0.1, 10L, NA_real_, Inf, -Inf, NaN))
#-- scipen-quote-complex
options(scipen = -5); quote(f(1 + 2i, -2i, 2 * 3i, 3i:2))
#-- scipen-quote-complex-na
options(scipen = -5); quote(f(complex(real = NaN, imaginary = 10)))
#-- scipen-positive
options(scipen = 5); quote(f(1e10, 1e-10, 123456789012, 0.0001))
#-- scipen-default-quote
quote(f(1e5, 1e15, 1e-5, 123456.7))
#-- scipen-formula
options(scipen = -5); y ~ x + 10
#-- scipen-closure
options(scipen = -5); f <- function(x = 10) x + 2.5; f
#-- scipen-clamped-call
options(scipen = -99)
