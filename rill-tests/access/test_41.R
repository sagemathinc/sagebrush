# Rill corpus: the constructors' length argument, integer(length) and its kin and complex(length.out), as R 4.5.3 reads it.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- ctor-length-string
integer("x")
#-- ctor-length-empty-string
numeric("")
#-- ctor-length-string-na
character(NA_character_)
#-- ctor-length-string-trailing
logical("1_0")
#-- ctor-length-na-int
integer(NA_integer_)
#-- ctor-length-na-real
integer(NA_real_)
#-- ctor-length-nan
double(NaN)
#-- ctor-length-inf
integer(Inf)
#-- ctor-length-inf-string
integer("-Inf")
#-- ctor-length-overflow-string
numeric("1e400")
#-- ctor-length-too-large
integer(4503599627370497)
#-- ctor-length-too-large-string
integer("1e16")
#-- ctor-length-calls
f <- function(n) integer(n)
f("a")
#-- ctor-length-calls-negative
f <- function(n) numeric(n)
f(-1)
#-- ctor-length-alias
f <- function(n) { g <- integer; g(n) }
f("a")
#-- ctor-length-sapply
sapply("a", integer)
#-- ctor-length-do-call
do.call("integer", list("a"))
#-- ctor-length-two-warnings
{ a <- as.integer("x"); integer("x") }
#-- ctor-length-suppressed
suppressWarnings(integer("a"))
#-- ctor-length-try
try(integer("a"))
#-- complex-length
complex(c(1, 2))
complex(TRUE)
complex(FALSE)
complex(2+0i)
complex(c("2", "x"))
#-- complex-length-imaginary
complex(2+1i)
#-- complex-length-string
complex(length.out = "x", imaginary = 1:2)
#-- complex-length-empty-string
complex("")
#-- complex-length-negative
complex(-1)
#-- complex-length-na
complex(NA)
#-- complex-length-null
complex(length.out = NULL, real = 1)
#-- complex-length-inf
complex(Inf)
#-- complex-length-integer-range
complex("3e9")
#-- complex-length-integer-min
complex(-2147483648)
#-- complex-length-calls
f <- function(n) complex(n)
f("a")
