# Rill corpus: factor(), `[` of a factor, gl() and setNames() with lists, calls, expression vectors, complex numbers and too
# few labels.
#-- fr2-frame-in-list
x <- list(data.frame(x = 1))
levels(factor(x))
levels(factor(1, labels = x))
levels(gl(1, 1, labels = x))
names(setNames(1, x))
as.character(x)
paste(x)
as.character(list(data.frame(x = 1:3, y = c("a", "b", "c")), data.frame(), 2))
as.character(list(list(a = data.frame(x = 1))))
nlevels(factor(list(data.frame(x = 1:2), data.frame(x = 1:2))))
tryCatch(factor(list(data.frame(x = 1), data.frame(x = 2))), error = function(e) conditionMessage(e))
#-- fr2-classed-list-in-list
as.character(list(structure(list(a = 1, 2), class = "k", note = "u")))
as.character(list(factor(c("a", "b")), as.Date(c(1, 2))))
#-- fr2-one-dimension-in-list
as.character(list(table(c(1, 1, 2, 2, 2, 3))))
as.character(list(table("a")))
as.character(list(list(table("a"))))
#-- fr2-gl-enough-labels
gl(2, 1, 1, labels = "a")
gl(3, 1, 2, labels = c("a", "b"))
gl(3, 2, 4, labels = c("a", "b"))
gl(2, 0, 2, labels = "a")
gl(0, 1, 3, labels = "a")
#-- fr2-gl-too-few-labels
g <- gl(2, 1, labels = "a")
as.vector(g)
as.integer(unique(g))
tryCatch(droplevels(g), error = function(e) conditionMessage(e))
#-- fr2-codes-without-level
a <- suppressWarnings(factor("a") + ordered("b"))
as.vector(a)
tryCatch(droplevels(a), error = function(e) conditionMessage(e))
u <- suppressWarnings(factor(c("a", "b")) - ordered(c("a", "b")))
as.vector(u)
tryCatch(droplevels(u), error = function(e) conditionMessage(e))
#-- fr2-empty-drop-twice
f <- factor(1:3)
tryCatch(f[1, drop = , drop = TRUE], error = function(e) conditionMessage(e))
tryCatch(f[1, drop = TRUE, drop = ], error = function(e) conditionMessage(e))
tryCatch(f[drop = , drop = ], error = function(e) conditionMessage(e))
f[1, drop = ]
f[drop = , 1]
#-- fr2-list-complex-na
levels(factor(list(NA_complex_)))
levels(factor(list(c(1i, NA_complex_))))
levels(factor(list(list(NA_complex_))))
nlevels(factor(list(NA_complex_, NA_complex_)))
tryCatch(factor(list(NA_complex_, complex(real = NA, imaginary = 1))), error = function(e) conditionMessage(e))
#-- fr2-nested-deep
x <- 1
y <- 1
for (i in 1:1500) { x <- list(x); y <- list(y) }
nlevels(factor(list(x, y)))
#-- fr2-language-in-list
nlevels(factor(list(quote(f(x)), quote(f(x)))))
nlevels(factor(list(~x, ~x)))
tryCatch(factor(list(quote(a), quote(b))), error = function(e) conditionMessage(e))
#-- fr2-nmax-complex
nlevels(factor(c(0i, 1i, 2i), nmax = 2))
tryCatch(factor(c(0i, 1i, 2i, 3i), nmax = 2), error = function(e) conditionMessage(e))
nlevels(factor(c(NA_complex_, 0i), nmax = 5))
tryCatch(factor(c(0i, 1i, 2i, NaN), nmax = 2), error = function(e) conditionMessage(e))
#-- fr2-nmax-complex-nan
tryCatch(factor(c(0i, NaN, 1, NaN + 1i), nmax = 2), error = function(e) conditionMessage(e))
#-- fr2-nmax-complex-na
nlevels(factor(c(0i, NA, 1, NA_complex_), nmax = 2))
#-- fr2-call-labels
levels(gl(2, 1, labels = ~x))
levels(gl(3, 1, labels = quote(a + b)))
levels(factor(1:3, labels = quote(a + b)))
levels(factor(1:2, labels = ~x))
levels(gl(2, 1, labels = quote(`a b`(`+`))))
levels(gl(4, 1, labels = quote(x[, 1])))
names(setNames(1:2, ~x))
#-- fr2-call-values
q <- quote(f(b = a, 2))
as.integer(factor(q, levels = c("a", "f")))
names(factor(q, levels = "a"))
#-- fr2-complex-nan-text
w <- complex(real = 1, imaginary = NaN)
z <- list(w)
levels(gl(1, 1, labels = z))
names(setNames(1, z))
levels(factor(1, labels = list(z)))
levels(factor(list(z)))
as.character(list(w, c(w, 1i), list(a = w), complex(real = 1/3, imaginary = NaN), complex(real = -Inf, imaginary = NaN)))
paste(z)
match("complex(real=1, imaginary=NaN)", z)
#-- fr2-complex-na-part
as.character(list(complex(real = NA, imaginary = 1.5), complex(real = -0.4, imaginary = NA), complex(real = NaN, imaginary = NA)))
#-- fr2-call-complex-nan
levels(gl(2, 1, labels = as.call(list(quote(f), complex(real = 1, imaginary = NaN)))))
#-- fr2-expression-arguments
as.integer(factor(1L, levels = expression(1)))
as.integer(factor(1L, exclude = expression(1)))
levels(factor(1:2, labels = expression(a, b + 1)))
levels(gl(2, 1, labels = expression(a, b + 1)))
factor(1L, levels = expression(a, 1), labels = c("u", "v"))
#-- fr2-expression-values
levels(factor(expression(a)))
factor(expression(u = a, v = a))
tryCatch(factor(expression(a, b)), error = function(e) conditionMessage(e))
factor(expression(f(x), 2), levels = c("f(x)", "2"))
levels(factor(expression()))
