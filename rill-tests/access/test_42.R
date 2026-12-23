# Rill corpus: complex(length.out =) with a modulus or argument, and polar parts that aren't finite.
# Each case runs in a fresh R session; its recorded output is test_42.out.json (run.py --regen).
#-- complex-polar-length
complex(length.out = c(2, 3), modulus = 1)
complex(length.out = c(2, 3), modulus = 2, argument = 1)
complex(length.out = -1, modulus = 2)
complex(length.out = NULL, modulus = 1:3)
complex(length.out = numeric(0), modulus = 2)
#-- complex-polar-length-strings
complex(length.out = c("2", "4"), modulus = 2)
complex(length.out = "10", modulus = 1:9)
complex(length.out = "", modulus = 2)
#-- complex-polar-length-complex
tryCatch(complex(length.out = 2+0i, modulus = 2), error = function(e) conditionMessage(e))
#-- complex-polar-length-list
tryCatch(complex(length.out = list(3), modulus = 2), error = function(e) conditionMessage(e))
#-- complex-polar-length-na
tryCatch(complex(length.out = NA, modulus = 2), error = function(e) conditionMessage(e))
tryCatch(complex(length.out = c(5, NA), argument = 2), error = function(e) conditionMessage(e))
tryCatch(complex(length.out = Inf, modulus = 2), error = function(e) conditionMessage(e))
#-- complex-polar-length-word
tryCatch(suppressWarnings(complex(length.out = "a", modulus = 2)), error = function(e) conditionMessage(e))
#-- complex-polar-empty
complex(modulus = numeric(0))
complex(length.out = c(2, 3), argument = numeric(0))
#-- complex-polar-null
tryCatch(complex(modulus = NULL), error = function(e) conditionMessage(e))
#-- complex-polar-infinite
complex(argument = Inf)
complex(modulus = 1, argument = c(0, -Inf, NaN, NA))
complex(modulus = NA, argument = Inf)
complex(modulus = 0, argument = Inf)
#-- complex-polar-zero-sign
1/Im(complex(modulus = -1))
