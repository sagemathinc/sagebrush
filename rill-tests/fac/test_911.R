# Rill corpus: complex numbers with an infinite or missing part, and long or nested list elements, as text.
#-- fr3-complex-odd-parts
P <- list(1, 0, -0, 1.5, -2, Inf, -Inf, NaN, NA)
z <- list()
for (a in P) for (b in P) z[[length(z) + 1]] <- complex(real = a, imaginary = b)
s <- as.character(z)
length(s)
s[1:27]
s[28:54]
s[55:81]
#-- fr3-complex-infinite-real
as.character(list(complex(real = Inf, imaginary = 1), complex(real = -Inf, imaginary = -2), complex(real = Inf, imaginary = 0)))
as.character(list(complex(real = 1, imaginary = Inf), complex(real = Inf, imaginary = Inf), complex(real = Inf, imaginary = NaN)))
#-- fr3-complex-in-vector
as.character(list(c(complex(real = 1, imaginary = Inf), 1i), complex(real = 0, imaginary = -Inf)))
#-- fr3-complex-in-call
f <- function(z, ...) as.character(as.call(list(quote(f), z)))
f(complex(real = 1, imaginary = Inf))
f(complex(real = 1, imaginary = NaN))
f(complex(real = NA, imaginary = 1.5))
f(complex(real = -Inf, imaginary = 1))
f(c(complex(real = 1, imaginary = -Inf), 1i))
f(NA_complex_)
as.character(as.expression(complex(real = 1, imaginary = Inf)))
#-- fr3-complex-call-labels
q <- as.call(list(quote(f), complex(real = 1, imaginary = Inf)))
levels(gl(2, 1, labels = q))
levels(factor(1:2, labels = q))
#-- fr3-complex-callers
z <- list(complex(real = 1, imaginary = Inf))
levels(gl(1, 1, labels = z))
levels(factor(1, labels = z))
levels(factor(z))
names(setNames(1, z))
paste(z)
match("1+Infi", z)
z == "1+Infi"
#-- fr3-complex-deparse
deparse(complex(real = 1, imaginary = Inf))
deparse(complex(real = Inf, imaginary = 1))
deparse(c(1i, complex(real = 0, imaginary = -Inf)))
#-- fr3-complex-scipen
options(scipen = 20)
as.character(list(complex(real = 1e10, imaginary = Inf), complex(real = 1e10, imaginary = NA)))
#-- fr3-one-column-frames
x <- list(data.frame(a = c("p", "q")), list(list(c(1, 2))), list(1:3))
as.character(x)
names(setNames(1:3, x))
levels(gl(3, 1, labels = x))
#-- fr3-lists-nested-broken-lines
z <- strrep("x", 40)
for (i in 1:60) z <- list(z, i)
s <- as.character(list(z))
nchar(s)
length(strsplit(s, "\n")[[1]])
max(nchar(strsplit(s, "\n")[[1]]))
