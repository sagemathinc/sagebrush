# Rill corpus: the `:` operator's ends, fuzz and errors (R 4.5.3, audit B83). The count is |to - from| + 1 plus
# single precision's epsilon, truncated; strings are read as R reads numbers; complex ends give their real part.
# Each case runs in a fresh R session; its recorded output is test_6.out.json (run.py --regen).
#-- colon-fuzz-boundary-in
0:0.9999998807907103
#-- colon-fuzz-boundary-out
0:0.9999998
#-- colon-fuzz-negative
0:-0.9999999
#-- colon-fuzz-large-from
length(1000:(1005 - 1.1e-7))
#-- colon-fractional-down
1.5:-1.5
#-- colon-string-underscore
"1_0":10
#-- colon-string-x
"x":1
#-- colon-string-empty
"":1
#-- colon-string-spaces
" 2 ":4
#-- colon-string-hex
"0x10":17
#-- colon-string-down
"3":1
#-- colon-complex-zero
0i:0
#-- colon-complex-imag-warns
1i:3
#-- colon-complex-na
NA_complex_:1
#-- colon-na-complex-typeof
typeof(NA_complex_)
#-- colon-arity-three
`:`(1, 2, 3)
#-- colon-arity-one
`:`(1)
#-- colon-empty-second
`:`(1, )
#-- colon-empty-first
`:`(, 2)
#-- colon-null
NULL:1
#-- colon-zero-length
integer(0):1
#-- colon-quote
quote(a):1
#-- colon-list
list(1):3
#-- colon-factor
factor("a"):2
#-- colon-span-overflow
1e308:-1e308
#-- colon-too-long
1:1e16
#-- colon-too-long-huge
1:3e307
#-- colon-inf-inf
Inf:Inf
#-- colon-minus-inf
-Inf:1
#-- colon-two-pow-52
2^52:(2^52 + 1)
#-- colon-several-elements
c(1, 2):3
#-- colon-logical
TRUE:3
#-- colon-na
NA:1
#-- colon-complex-nan-imag
complex(real = 1, imaginary = NaN):2
#-- colon-empty-list
list():1
#-- colon-arity-after-evaluating
`:`(cat("L\n"), 2, 3)
#-- colon-empty-first-before-second
`:`(, cat("R\n"))
#-- colon-empty-middle-after-first
`:`(cat("A\n"), , cat("C\n"))
#-- colon-empty-last-after-both
`:`(cat("A\n"), cat("B\n"), )
#-- colon-complex-nan-real
complex(real = NaN, imaginary = 1):2
#-- colon-list-long
list(1, 2):1
#-- colon-call-long
quote(a + b):1
#-- colon-length-before-complex
1i:integer(0)
#-- colon-one-length-warning
c(1, 2):c(1, 2)
#-- colon-length-warning-first-long
c(1, 2, 3):c(1, 2)
#-- colon-length-warning-second
3:c(1, 2)
#-- colon-arity-error-after-arg-error
`:`(1 + "x", 2, 3)
