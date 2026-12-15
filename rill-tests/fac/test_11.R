# as.vector(x, mode) with an atomic mode (R 4.5.3, #4087): the attributes dropped and the values coerced as
# as.<mode>() coerces them; a factor's labels to character and logical, its codes to numbers; an invalid mode's error.
#-- av-mode-array-double
as.vector(array(1:2, 2L), mode = "double")
#-- av-mode-integer-double
as.vector(1:2, mode = "double")
as.vector(1:2, "numeric")
#-- av-mode-character
as.vector(1:2, "character")
as.vector(c(1.5, NA), "character")
as.vector(c(a = "1"), "character")
#-- av-mode-names-dropped
as.vector(c(a = 1.5, b = 2), "integer")
as.vector(c(a = 1L), "integer")
#-- av-mode-matrix-numeric
as.vector(matrix(c(TRUE, NA, FALSE, TRUE), 2), "numeric")
#-- av-mode-logical
as.vector(c(1, 0, NA), "logical")
as.vector(c("1", "x"), "logical")
#-- av-mode-complex
as.vector(1:3, "complex")
#-- av-mode-coercion-warning
as.vector(c("1", "x"), "numeric")
#-- av-mode-integer-range
as.vector(c(NaN, Inf, -Inf, NA), "integer")
as.vector(3e10, "integer")
#-- av-mode-empty
as.vector(NULL, "double")
as.vector(NULL, "character")
as.vector(NULL, "any")
as.vector(integer(0), "double")
#-- av-mode-factor
f <- factor(c("b", "a", "b"))
as.vector(f, "character")
as.vector(f, "integer")
as.vector(f, "numeric")
as.vector(f, "logical")
as.vector(factor(c("TRUE", "FALSE", "T")), "logical")
as.vector(factor(c("10", "20")), "double")
#-- av-mode-factor-names-na
f <- factor(c("x", NA))
names(f) <- c("p", "q")
as.vector(f, "integer")
as.vector(f, "character")
#-- av-mode-any
as.vector(1:2, mode = "any")
#-- av-mode-invalid
as.vector(1:2, "foo")
#-- av-mode-invalid-length
as.vector(1:2, c("double", "integer"))
#-- av-mode-invalid-na
as.vector(1:2, NA_character_)
#-- av-mode-invalid-number
as.vector(1:2, 1)
#-- av-mode-invalid-null
as.vector(NULL, "foo")
#-- av-mode-invalid-factor
as.vector(factor("a"), "real")
#-- av-mode-storage-type
is.double(as.vector(array(1:2, 2L), "double"))
is.double(as.vector(1:2, "numeric"))
is.integer(as.vector(c(1.5, 2), "integer"))
is.character(as.vector(TRUE, "character"))
is.complex(as.vector(1L, "complex"))
#-- av-mode-warning-with-paste
with(list(x = c("1", "x")), paste(as.vector(x, "numeric")))
#-- av-mode-warning-with
with(list(x = c("1", "x")), as.vector(x, "integer"))
#-- av-mode-invalid-factor-number
as.vector(factor("x"), 1)
