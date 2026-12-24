# Rill corpus: as.name() of a number has 7 significant digits, whatever options(digits =, scipen =) say, where
# as.character() has 15.  Recorded on R 4.5.3.
#-- as-name-third
x <- as.name(1/3); print(x); as.character(x); as.character(1/3)
#-- as-name-numbers
for (k in c(2/3, 100/3, pi, -pi, 123456.789, 1234567.89, 99999999.5, 2^53, exp(23), 5e-324, 1e5, 123456, 0.1 + 0.2)) cat(as.character(as.name(k)), "\n")
#-- as-name-complex
as.character(as.name(complex(real = 1/3, imaginary = 2/3)))
as.character(as.name(complex(real = 123456.789, imaginary = 0.001)))
#-- as-name-digits-option
options(digits = 15); as.name(12); as.name(99999)
options(digits = 3); as.name(12345)
#-- as-name-found
assign("0.3333333", "hit"); eval(as.name(1/3))
#-- as-name-in-call
bquote(.(as.name(22/7)) + 1)
#-- as-name-integer-logical
as.name(123456789L); as.name(TRUE); as.name(NA)
#-- as-name-first-element
as.symbol(c(1/3, 1e10))
