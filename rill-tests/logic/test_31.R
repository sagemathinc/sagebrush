# Rill corpus: logic, `!` of NULL and of no strings, any() and all() of empty vectors, all.equal() of NULL.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- not-null
!NULL
#-- not-null-variable
f <- function(x) if (!x) 1; f(NULL)
#-- not-empty-character
!character(0); !c(a = "x")[0]; !matrix(character(0), 0, 2)
#-- any-all-empty
any(character(0)); all(character(0)); any(numeric(0), TRUE); all(numeric(0), character(0), na.rm = TRUE); any(numeric(0), 0)
#-- all-equal-null-target
all.equal(NULL, 1); all.equal(NULL, c(a = "x", b = "y")); all.equal(NULL, logical(0))
