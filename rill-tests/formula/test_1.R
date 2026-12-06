# Rill corpus: formula objects, terms(), formula() and as.formula(), all.vars(), and class(), inherits(), attr() and
# environment() on them. Each case runs in a fresh R session; its outputs are test_1.out.json (run.py --regen).
#-- tilde-print
f <- y ~ x + z
f
print(f)
~ x
mpg ~ wt + hp + cyl
y ~ (a + b)^2 - 1
log(y) ~ sqrt(x) + exp(-z) + I(w^2)
#-- tilde-unevaluated-names
x <- 3; y ~ x
y ~ x -> g; g
`~`(a, b)
`~`(y)
#-- tilde-class
f <- y ~ x + z
class(f)
class(~ x)
class(quote(y ~ x))
typeof(f)
inherits(f, "formula")
inherits(quote(y ~ x), "formula")
#-- tilde-parts
f <- y ~ x + z
length(f)
f[[1]]
f[[2]]
f[[3]]
f[[3]][[2]]
length(~ x)
g <- ~ x; g[[2]]
f[[2.9]]; f[[1L]]
f[["a"]]
f[[NA]]
#-- tilde-part-out-of-bounds
f <- y ~ x
f[[4]]
#-- tilde-part-zero
f <- y ~ x
f[[0]]
#-- tilde-part-zero-integer
f <- y ~ x
f[[0L]]
#-- tilde-part-negative
f <- y ~ x
f[[-1]]
#-- tilde-environment
f <- y ~ x
environment(f)
environment()
environment(1)
typeof(environment())
class(environment())
attr(f, ".Environment")
#-- tilde-attr
f <- y ~ x
attr(f, "class")
attr(f, "cl")
attr(f, "cl", exact = TRUE)
attr(f, "nothing")
attr(f, NA_character_)
attr(quote(y ~ x), "class")
attr(c(a = 1), "names")
attr(matrix(1:4, 2), "dim")
attr(1:3, "names")
attr(NULL, "a")
#-- attr-host-names
attr(1, "__class__")
attr(y ~ x, "__dict__")
attr(quote(f(x)), "__class__")
attr(c(a = 1), "__len__")
#-- attr-which-two
attr(1, c("a", "b"))
#-- attr-which-number
attr(1, 1)
#-- attr-one-argument
attr(1)
#-- class-implicit
class(1); class(1L); class(TRUE); class("a"); class(1i); class(NULL)
class(matrix(1:4, 2)); class(list(1)); class(factor("a")); class(ordered("a"))
class(quote(x)); class(quote(x + 1)); class(quote((x))); class(quote({x}))
class(quote(x <- 1)); class(quote(`=`(x, 1))); class(quote(if (a) b)); class(quote(for (i in 1) 1))
class(quote(while (a) b)); class(quote(repeat 1)); class(quote(function(x) 1))
typeof(quote(x)); typeof(quote(x + 1)); length(quote(x)); length(quote(f(a, b)))
#-- inherits
inherits(1, "numeric"); inherits(1L, "numeric"); inherits(matrix(1), "matrix")
inherits(y ~ x, c("a", "formula"), which = TRUE)
inherits(y ~ x, c("a", "formula"), TRUE)
inherits(1, c("numeric", "double"), TRUE)
inherits(factor("a"), c("factor", "x"))
#-- inherits-what-number
inherits(1, 1)
#-- inherits-which-number
inherits(1, "a", 1)
#-- all-vars
all.vars(y ~ x + z)
all.vars(y ~ log(x) + I(z^2))
all.vars(~ a:b + a)
all.vars(y ~ x, functions = TRUE)
all.vars(quote(f(x, g(y), x)))
all.vars(quote(x$y + a[[b]]))
all.vars(quote(f(x = 1, y)))
all.vars(quote(f(x)(y)))
all.vars(quote(f(x)(y)), functions = TRUE)
all.vars(quote(x[, 1]))
all.vars(y ~ x + x, unique = FALSE)
all.vars(y ~ x + z, max.names = 1)
all.vars(y ~ x, max.names = 0)
all.vars(1); all.vars("a"); all.vars(NULL); all.vars(list(1))
all.vars(quote(x))
#-- formula-from
formula("y ~ x")
as.formula("y ~ a:b")
formula(" y ~ x # a comment")
as.formula(y ~ x)
formula(quote(y ~ x))
class(formula(quote(y ~ x)))
formula(terms(y ~ a * b))
class(formula(terms(y ~ a * b)))
environment(as.formula("y ~ x"))
f <- y ~ x; g <- formula(f); g
#-- formula-not-a-call
formula("x")
#-- formula-na
formula(NA_character_)
#-- as-formula-not-a-call
as.formula("x")
#-- formula-two-expressions
formula("y ~ x; z")
#-- as-formula-two-expressions
as.formula("y ~ x\nz")
#-- formula-empty-text
formula("")
#-- formula-number
formula(1)
#-- as-formula-number
as.formula(c(a = 1))
#-- terms-print
terms(y ~ x + z)
#-- terms-print-intercept-only
terms(y ~ 1)
#-- terms-print-empty
terms(~ 0)
#-- terms-print-offset
terms(y ~ x + offset(w))
#-- terms-print-response-formula
terms(y ~ a + b ~ c)
#-- terms-print-call-variable
terms(y ~ x[1])
#-- terms-class
t <- terms(y ~ x)
class(t)
inherits(t, "formula")
labels(t)
labels(terms(y ~ b + a + a:b))
attr(t, "term")
attr(t, "o")
attr(t, "term", exact = TRUE)
environment(t)
length(t); t[[2]]
all.vars(t)
terms(t)
#-- terms-mtcars-formula
t <- terms(mpg ~ wt + hp + cyl)
attr(t, "factors")
attr(t, "term.labels")
attr(t, "variables")
attr(t, "response"); attr(t, "intercept"); attr(t, "order")
#-- terms-interactions
attr(terms(y ~ a * b), "factors")
attr(terms(y ~ (a + b + c)^2), "term.labels")
attr(terms(y ~ (a + b + c)^2), "order")
attr(terms(y ~ (a + b)^3), "term.labels")
attr(terms(y ~ (a + b)^2.0), "term.labels")
attr(terms(y ~ (a + b)^2L), "term.labels")
attr(terms(y ~ (a + b)^3.5), "term.labels")
attr(terms(y ~ (a + b):(c + d)), "term.labels")
attr(terms(y ~ (a + b) * c), "term.labels")
attr(terms(y ~ a * b * c - a:b:c), "term.labels")
attr(terms(y ~ a:a), "term.labels")
attr(terms(y ~ a^2), "term.labels")
#-- terms-nesting
attr(terms(y ~ a / b), "term.labels")
attr(terms(y ~ (a + b) / c), "term.labels")
attr(terms(y ~ a / (b + c)), "term.labels")
attr(terms(y ~ a %in% b), "term.labels")
attr(terms(y ~ a %in% (b + c)), "term.labels")
attr(terms(y ~ (a + b) %in% c), "term.labels")
attr(terms(y ~ x %in% 1), "term.labels")
#-- terms-removal
attr(terms(y ~ a * b - a), "term.labels")
attr(terms(y ~ a * b - a:b), "term.labels")
attr(terms(y ~ a * b + -a), "term.labels")
attr(terms(y ~ -a), "term.labels")
attr(terms(y ~ (a + b + c)^2 - a:b), "term.labels")
attr(terms(y ~ x - z), "variables")
#-- terms-intercept
attr(terms(y ~ x - 1), "intercept")
attr(terms(y ~ -1 + x), "intercept")
attr(terms(y ~ 0 + x), "intercept")
attr(terms(y ~ x + 0), "intercept")
attr(terms(y ~ x - 0), "intercept")
attr(terms(y ~ x + 0 + 1), "intercept")
attr(terms(y ~ a - 1 + 1), "intercept")
attr(terms(y ~ 1 - 1), "intercept")
attr(terms(y ~ -1), "intercept")
attr(terms(y ~ a - (b + 1)), "intercept")
attr(terms(y ~ a - (b - 1)), "intercept")
attr(terms(y ~ -(-1)), "intercept")
attr(terms(y ~ a + -1), "intercept")
attr(terms(y ~ (x - 1) + z), "intercept")
attr(terms(y ~ (a - 1):b), "intercept")
attr(terms(y ~ 0L + x), "intercept")
attr(terms(y ~ 1L), "intercept")
attr(terms(y ~ x * (1 + z)), "term.labels")
attr(terms(y ~ x:1), "term.labels")
#-- terms-order
attr(terms(y ~ b:a + a), "term.labels")
attr(terms(y ~ c + a:b + b), "term.labels")
attr(terms(y ~ c + b:a + a:c + b), "term.labels")
attr(terms(y ~ b:a + a:b), "term.labels")
attr(terms(y ~ x + x), "term.labels")
attr(terms(y ~ a:b + c, keep.order = TRUE), "term.labels")
attr(terms(y ~ a:b + a + b, keep.order = TRUE), "factors")
attr(terms(y ~ b + a:b, keep.order = TRUE), "factors")
attr(terms(y ~ a:b + b, keep.order = TRUE), "factors")
#-- terms-factors-coding
attr(terms(y ~ a + a:b), "factors")
attr(terms(y ~ a:b), "factors")
attr(terms(y ~ a:b - 1), "factors")
attr(terms(y ~ a - 1), "factors")
attr(terms(y ~ a + b + a:b:c), "factors")
attr(terms(y ~ a:b:c + a:b), "factors")
attr(terms(y ~ a * b - b), "factors")
attr(terms(~ a + b), "factors")
attr(terms(y ~ a + y), "factors")
#-- terms-variables
attr(terms(log(y) ~ x), "variables")
attr(terms(y ~ log(x) + log(x)), "variables")
attr(terms(y ~ a + I(a + b)), "variables")
attr(terms(a + b ~ x), "factors")
attr(terms(1 ~ x), "variables")
attr(terms(y ~ `a b` + c:`a b`), "factors")
attr(terms(y ~ x[1] + f(a, b = 2)), "term.labels")
attr(terms(y ~ x$a), "variables")
attr(terms(~ y), "response")
attr(terms(y ~ (a)), "term.labels")
attr(terms(y ~ a + (b + c)), "term.labels")
attr(terms(y ~ +a), "term.labels")
#-- terms-offsets
attr(terms(y ~ offset(w)), "factors")
attr(terms(y ~ offset(w)), "term.labels")
attr(terms(y ~ a + offset(w):b), "term.labels")
attr(terms(y ~ a + offset(w):b), "offset")
attr(terms(offset(w) ~ a), "offset")
attr(terms(y ~ offset(w) + offset(v)), "offset")
#-- terms-dot
terms(y ~ .)
#-- terms-dot-variable
f <- y ~ x + .
terms(f)
#-- terms-power-symbol
terms(y ~ x^b)
#-- terms-power-one
terms(y ~ (a + b)^1)
#-- terms-power-fraction
terms(y ~ (a + b)^1.5)
#-- terms-power-negative
terms(y ~ (a + b)^-2)
#-- terms-power-paren
terms(y ~ (a + b)^(2))
#-- terms-power-string
terms(y ~ (a + b)^"2")
#-- terms-power-na
terms(y ~ (a + b)^NA)
#-- terms-power-before-operand
terms(y ~ (2)^b)
#-- terms-number
terms(y ~ 2)
#-- terms-number-minus
terms(y ~ x - 2)
#-- terms-number-interaction
terms(y ~ a:2)
#-- terms-string
terms(y ~ "a")
#-- terms-nested-formula
terms(y ~ (a ~ b) + 2)
#-- terms-first-error-extractvars
terms(y ~ 2 + (a ~ b))
#-- terms-first-error-power
terms(y ~ x^b + (a ~ b))
#-- terms-error-before-dot
terms(y ~ . + 2)
#-- terms-number-atomic
terms(1)
#-- terms-string-atomic
terms("y ~ x")
#-- data-frame-accessors
d <- data.frame(a = 1:2, b = c("x", "y"))
class(d)
inherits(d, "data.frame")
attr(d, "row.names")
attr(d, "row")
attr(d, "names")
attr(d, "class")
d2 <- data.frame(a = 1:2, row.names = c("p", "q"))
attr(d2, "row.names")
#-- terms-unary-operators
labels(terms(y ~ `*`(a)))
labels(terms(y ~ `:`(a)))
labels(terms(y ~ `/`(a)))
labels(terms(y ~ `%in%`(a)))
#-- terms-unary-power
terms(y ~ `^`(a))
#-- all-vars-max-names
all.vars(~ x + z, max.names = -2)
all.vars(~ x + z, max.names = 1.9)
all.vars(~ x + z, max.names = -1.5)
all.vars(~ x + z, max.names = NA)
#-- all-vars-max-names-inf
all.vars(~ x, max.names = Inf)
#-- terms-power-keep-order
labels(terms(y ~ (a + b)^2, keep.order = TRUE))
attr(terms(y ~ (a + b)^2, keep.order = TRUE), "factors")
labels(terms(y ~ (a + b + c)^3, keep.order = TRUE))
#-- terms-nesting-empty-left
labels(terms(y ~ 1 / a))
labels(terms(y ~ 0 / a))
labels(terms(y ~ (b + 1) / a))
labels(terms(y ~ (b - b) / a))
#-- terms-variable-identity
length(labels(terms(y ~ f(1) + f(1L))))
length(labels(terms(y ~ f(1) + f(1.0000000000000002))))
labels(terms(y ~ f(TRUE) + f(1)))
labels(terms(y ~ f("1") + f(1)))
#-- terms-power-out-of-range
terms(~ a^2147483648)
#-- terms-long-variable
labels(terms(y ~ f(abcdefghijklmnopqrst, bcdefghijklmnopqrstu, cdefghijklmnopqrstuv, defghijklmnopqrstuvw, efghijklmnopqrstuvwx)))
#-- terms-named-x
labels(terms(keep.order = TRUE, x = y ~ a:b + c))
#-- attr-named-arguments
attr(y ~ x, which = "class")
attr(which = "class", y ~ x)
attr(y ~ x, exact = TRUE, "class")
#-- tilde-part-logical
f <- y ~ x
f[[TRUE]]
#-- tilde-part-false
f <- y ~ x
f[[FALSE]]
#-- terms-variable-missing-types
length(labels(terms(y ~ f(NA) + f(NA_real_))))
length(labels(terms(y ~ f(NA_integer_) + f(NA_real_))))
#-- terms-function-literal
labels(terms(y ~ f(function(x) x)))
#-- terms-multiline-variable
length(labels(terms(y ~ f({x; z}))))
labels(terms(y ~ f({x; z})))
#-- terms-object-keep-order-twice
x <- terms(y ~ a)
labels(terms(keep.order = TRUE, x = x, keep.order = FALSE))
#-- all-vars-function-literal
all.vars(quote(f(function(x = a, y) x + b)))
all.vars(y ~ offset(function(x = g(a, a)) x))
all.vars(quote(function(x = a) b), functions = TRUE)
