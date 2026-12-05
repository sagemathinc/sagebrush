#-- number-hex-binary-exponent
as.numeric("0x1p2"); as.integer("0x1.8p2"); as.numeric("0x1.8"); as.numeric("0x.8"); as.numeric("0x8."); as.numeric("0x1P-2")
as.numeric("-0x1p2"); as.numeric("+0x1.8p1"); as.numeric("0X1.8P1"); as.numeric("0x1.8p+1"); as.numeric("0xp2"); as.numeric("0x."); as.numeric("0x1e")
#-- number-hex-no-digits
as.numeric("0x")
#-- number-hex-exponent-no-digits
as.numeric("0x1p")
#-- number-hex-range
as.numeric("0x1p1024"); as.numeric("0x1.fffffffffffffp1023"); as.numeric("0x1.fffffffffffff8p1023"); as.numeric("0x1p-1023"); as.numeric("0x1p-1024"); as.numeric("0x1.8p-1023")
as.numeric(paste0("0x", paste(rep("f", 256), collapse = ""))); as.numeric(paste0("-0x", paste(rep("f", 256), collapse = ""))); as.numeric(paste0("0x", paste(rep("f", 255), collapse = ""))); as.numeric("0x0p2000")
#-- number-hex-extended-digits
print(as.numeric("0x31ca871902316d98"), digits = 17); print(as.numeric("0x210d1574da480510f1eedb595"), digits = 17)
#-- number-hex-integer-range
as.integer(paste0("0x", paste(rep("f", 256), collapse = "")))
#-- number-names-any-case
as.numeric("Infinity"); as.numeric("infinity"); as.numeric("INFINITY"); as.numeric("INF"); as.numeric("inf"); as.numeric("-Infinity"); as.numeric("+inf")
as.numeric("nan"); as.numeric("NAN"); as.numeric("nAn"); as.numeric("-nan"); as.numeric("Inf "); as.numeric("  -Inf")
#-- number-name-partial
as.numeric("Infin")
#-- number-fullwidth-digits
as.numeric("１２")
#-- number-arabic-indic-digit
as.numeric("١")
#-- number-nbsp-before
as.numeric(" 1")
#-- number-nbsp-after
as.numeric("1 ")
#-- number-unicode-space-before
as.numeric(" 1")
#-- number-spaces-after
as.numeric("1 "); as.numeric("1　"); as.numeric("1 "); as.numeric("1 "); as.numeric("1 "); as.numeric("\t1"); as.numeric("1\n"); as.numeric("\v1\f")
#-- number-figure-space-after
as.numeric("1 ")
#-- number-control-separator-after
as.numeric("1\u001c")
#-- number-empty-no-warning
as.numeric(""); as.numeric(" "); as.integer(" "); as.complex(""); as.numeric(" "); as.numeric(c("", "1", "  "))
#-- number-decimal-forms
as.numeric("1."); as.numeric("1.e3"); as.numeric(".5"); as.numeric("+.5e2"); as.numeric("  1  "); as.numeric("1e309"); as.numeric("4.9e-324"); as.numeric("1e-400")
#-- number-decimal-exponent-no-digits
as.numeric("1e")
#-- print-digits-null
print(pi, digits = NULL); print(1:3, digits = NULL)
#-- print-digits-coerced
print(pi, digits = "3"); print(pi, digits = c(2, 3)); print(pi, digits = 1+0i); print(pi, digits = 3.7); print(pi, digits = TRUE); print(pi, digits = " 4"); print(pi, digits = 22.9)
#-- print-digits-factor-code
print(pi, digits = factor("3"))
#-- print-digits-imaginary
print(pi, digits = 1+2i)
#-- print-digits-zero
print(pi, digits = 0)
#-- print-digits-na
print(pi, digits = NA)
#-- print-digits-too-big
x <- pi
print(x, digits = 23)
#-- print-digits-list
print(pi, digits = list(3))
#-- print-digits-empty
print(pi, digits = numeric(0))
#-- options-digits-coerced
options(digits = 1+0i); print(pi)
options(digits = "3"); print(pi)
options(digits = c(2, 3)); print(pi)
options(digits = 3.9); print(pi)
options(digits = TRUE); print(pi)
#-- options-digits-imaginary
options(digits = 1+2i)
print(pi)
#-- options-digits-null
options(digits = NULL)
#-- options-digits-na
options(digits = NA)
#-- options-digits-list
options(digits = list(3))
#-- is-vector-list
is.vector(list()); is.vector(list(a = 1)); is.vector(list(), mode = "list"); is.vector(list(a = 1), mode = "list"); is.vector(list(NULL), mode = "any")
is.vector(list(1), mode = "numeric"); is.vector(1, mode = "list"); is.vector(list(a = list(b = 1))); is.vector(NULL)
#-- number-hex-fraction-large-exponent
as.numeric("0x.8p1024"); as.numeric("0x.1p1027"); as.numeric("0x.01p1032"); as.numeric("0x10p1020"); as.numeric("0x.8p-1022"); as.numeric("0x8p-1026"); as.numeric("0x10p-1027")
#-- print-digits-complex-nan
print(pi, digits = complex(real = 3, imaginary = NaN))
#-- print-digits-complex-real-nan
print(pi, digits = complex(real = NaN, imaginary = 0))
#-- print-digits-complex-imaginary-inf
print(pi, digits = complex(real = 3, imaginary = Inf))
#-- options-digits-complex-nan
options(digits = complex(real = 3, imaginary = NaN))
#-- number-hex-huge-exponent
as.numeric("0x1p2147483647"); as.numeric("-0x1p2147483647"); as.numeric("0x1p99999999999999999999"); as.numeric("0x1p-2147483647"); as.numeric("0x1.fffffffffffff7p1023")
