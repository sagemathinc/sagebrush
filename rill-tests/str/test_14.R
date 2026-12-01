# Rill corpus: strings, format() of numbers under the session's options(digits =, scipen =) and its own digits =,
# scientific = and numeric-string arguments, as R 4.5.3 formats them. Each case runs in a fresh R session; its
# recorded output is test_14.out.json (run.py --regen).
#-- format-options-digits
options(digits = 1); format(1.2); format(c(1.25, 3.14159)); format(123456)
#-- format-options-digits-3
options(digits = 3); format(pi); format(c(1, 22.5, 333.25)); format(2/3)
#-- format-options-scipen-negative
options(scipen = -9); format(1); format(c(1, 10)); format(123)
#-- format-options-scipen-positive
options(scipen = 9); format(1e10); format(1e-10); format(123456789012)
#-- format-scientific-true
format(1, scientific = TRUE); format(c(1, 10, 100), scientific = TRUE); format(-2.5, scientific = TRUE)
#-- format-scientific-false
format(123456, scientific = FALSE); format(1e10, scientific = FALSE); format(1e-20, scientific = FALSE)
#-- format-scientific-penalty
format(1e5, scientific = 2); format(1e5, scientific = -2); format(123456, scientific = 1L); format(1e5, scientific = 0)
#-- format-scientific-na
format(1, scientific = NA); format(1e5, scientific = NA)
#-- format-scientific-overrides-options
options(scipen = -9); format(1, scientific = FALSE); format(1e5, scientific = 3)
#-- format-scientific-ignored-for-others
format(1L, scientific = TRUE); format("a", scientific = TRUE); format(TRUE, scientific = FALSE)
#-- format-digits-argument
format(pi, digits = 2); format(c(1, 10, 100), digits = 1); format(2/3, digits = 3)
#-- format-digits-many
format(pi, digits = 22); format(1/3, digits = 17); format(0.1, digits = 20)
#-- format-digits-coerced
format(pi, digits = "3"); format(pi, digits = 2.7); format(pi, digits = TRUE)
#-- format-digits-over-options
options(digits = 3); format(pi, digits = 5); format(pi)
#-- format-digits-with-names
format(c(a = 1.5, b = 2), digits = 1)
#-- format-digits-with-nsmall
format(1e5, digits = 1, nsmall = 2); format(0.1234, digits = 2, nsmall = 1); format(2, digits = 3, nsmall = 2)
#-- format-digits-ignored-for-others
format(1L, digits = 1); format(TRUE, digits = 2); format("abc", digits = 1)
#-- format-nsmall-width-strings
format(1, nsmall = "2"); format(1, width = "3"); format(2.5, nsmall = "1", width = "6")
#-- format-digits-and-scientific
format(123456, digits = 2, scientific = TRUE); format(0.000123, digits = 1); format(0.000123, digits = 1, scientific = FALSE)
#-- formatC-width-digits-strings
formatC(1, width = "2"); formatC(pi, width = "8", digits = 2, format = "f"); formatC(c(1, 22), width = "-4")
#-- format-scientific-penalty-wraps
format(1, scientific = 2147483647L); format(1, scientific = 2147483642L); format(1, scientific = 2147483643L); format(1e5, scientific = -2147483647L)
#-- format-scientific-out-of-range
options(scipen = 9); format(1e5, scientific = -Inf)
#-- format-scientific-truncated-and-huge
format(1e5, scientific = 2.9); format(1e5, scientific = -2.9); format(1e5, scientific = 1e10)
#-- format-scientific-factor-error
format(1e5, scientific = factor("2"))
#-- format-scientific-false-wide
nchar(format(1e300, scientific = FALSE)); nchar(format(1e-300, scientific = FALSE)); format(1e200, scientific = 100)
#-- format-nsmall-width-first-element
format(1, nsmall = c("2", "bogus")); format(1, width = c("3", "bogus")); format(1, nsmall = c(2, 3)); format(1, width = c(3, 9))
#-- formatC-strings-width-digits-strings
formatC("abc", width = "5"); formatC("abc", width = 5, digits = "2"); formatC(c("a", "bb"), width = "3", digits = 1)
#-- format-width-invalid-errors
format(1, width = NA)
#-- format-width-out-of-range-error
format(1, width = c(-2147483648, 2))
#-- format-width-negative-and-fraction
format(1, width = -5); format(1, width = 2.7); format(c(1, 22), width = c(4, 1))
#-- format-nsmall-error-before-scientific
format(1, nsmall = 21, scientific = -Inf)
#-- format-session-scipen-subnormal
options(scipen = 300); nchar(format(1e-310)); format(c(1e-300, 1), scientific = 400)
#-- format-width-complex-coerced
format(1, width = 4 + 1i)
#-- format-character-width-error-header
format("abc", width = NA)
#-- format-trim-error-first
format(1, trim = NA, width = Inf)
#-- format-trim-coerced
format(c(1, 10), trim = 2); format(c(1, 10), trim = "TRUE"); format(c(1, 10), trim = 0)
#-- formatC-string-width-compared-as-string
formatC("abc", width = "-0")
#-- formatC-string-width-leading-space
formatC("abc", width = " 5")
#-- formatC-empty-input-widths
formatC(numeric(), width = c(2, 3)); formatC(character(), width = "-0.5"); formatC(numeric(), format = "z")
#-- format-trim-complex
format(c(1, 10), trim = 0i); format(c(1, 10), trim = 1i)
#-- formatC-width-strings-with-tabs
formatC(1, width = "\t5"); formatC("abc", width = "5\t"); formatC(c(1, 10), width = "\t5")
#-- formatC-empty-input-flag-error
formatC(numeric(), flag = c("a", "b"))
#-- formatC-flag-not-a-string-error
formatC(1, flag = 1)
#-- formatC-flag-na-error
formatC(1, flag = NA_character_)
#-- format-width-complex-nan-imaginary-error
format(1, width = complex(real = 4, imaginary = NaN))
#-- format-width-complex-infinite-error
format(1, width = as.complex(Inf))
#-- formatC-empty-input-any-flag
formatC(numeric(), flag = "I"); formatC(character(), flag = factor("-"))
#-- formatC-empty-input-bad-flag-error
formatC(numeric(), flag = "?")
#-- formatC-empty-input-na-flag-error
formatC(character(), flag = NA_character_)
#-- formatC-empty-input-list-flag
formatC(numeric(), flag = list("-"))
#-- format-width-complex-fraction-in-range
format(1, width = -2147483647.5 + 1i)
#-- formatC-list-factor-flag-error
formatC(numeric(), flag = list(factor("-")))
#-- formatC-list-factor-flag-error-nonempty
formatC(c(2, NA), width = 5, flag = list(factor("-")))
#-- formatC-list-flag-factor-arithmetic
f <- (factor("-") - ordered("-")) / ordered("-"); formatC(7, width = 3, flag = list(f)); formatC(numeric(), flag = list(f))
