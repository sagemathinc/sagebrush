# Rill corpus: format() of doubles in scientific layout pads every element to the layout's field, a sign and a
# 3-digit exponent counted even when no one element has both (R 4.5.3). Each case runs in a fresh R session; its
# recorded output is test_11.out.json (run.py --regen).
#-- format-sci-neg-and-3digit-exp
format(c(-1, 1e-100))
#-- format-sci-neg-10-and-3digit-exp
format(c(-10, 1e-100))
#-- format-sci-neg-and-big-exp
format(c(-1, 1e100))
#-- format-sci-both-neg
format(c(-1, -1e-100))
#-- format-sci-pos-and-3digit-exp
format(c(1, 1e-100))
#-- format-sci-2digit-only
format(c(-1e-5, 1e5))
#-- format-sci-single
format(1e-100)
#-- format-sci-na-pads
format(c(NA, -1, 1e-100))
#-- format-sci-inf-no-sign-room
format(c(-Inf, 1e-100))
#-- format-sci-nan-and-neg
format(c(NaN, -1, 1e-100))
#-- format-sci-trim
format(c(-1, 1e-100), trim = TRUE)
#-- format-sci-width-wider
format(c(-1, 1e-100), width = 9)
#-- format-sci-width-narrower
format(c(-1, 1e-100), width = 3)
#-- format-sci-names-kept
format(c(a = -1, b = 1e-100))
#-- format-sci-nchar
nchar(format(c(-1, 1e-100)))
#-- format-sci-mantissa-digits
format(c(-1.5, 1e-100))
#-- format-fixed-unchanged
format(c(-1, 10))
#-- print-sci-agrees
print(c(-1, 1e-100))
