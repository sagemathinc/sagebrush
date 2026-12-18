# Rill corpus: c()'s control arguments and its names (audit #2925 items 8-9, #3077 items 10-11). Each case runs in
# a fresh R session; its outputs are test_2.out.json (run.py --regen).
#-- c-recursive-not-data
length(c(1, recursive = TRUE))
c(1, recursive = FALSE)
c(x = 1, recursive = TRUE)
c(a = 1, recursive = NA)
c(1, recursive = "x")
c(recursive = TRUE)
#-- c-use-names-false
length(c(1, use.names = FALSE))
c(a = 1, use.names = FALSE)
c(a = 1, b = 2, use.names = FALSE)
c(c(a = 1), use.names = FALSE)
c(c(a = 1), use.names = 0)
c(c(a = 1), use.names = "FALSE")
c(c(a = 1), use.names = c(FALSE, TRUE))
#-- c-use-names-kept
c(c(a = 1), use.names = NA)
c(c(a = 1), use.names = "x")
c(c(a = 1), use.names = NULL)
c(1, use.names = NA)
c(use.names = TRUE)
#-- c-control-partial-name-is-data
c(1, recursiv = TRUE)
#-- c-control-repeated
c(a = 1, recursive = TRUE, recursive = FALSE)
#-- c-names-na
x <- 1; names(x) <- NA_character_
names(c(a = x))
c(a = x)
y <- c(1, 2); names(y) <- c("p", NA)
c(a = y)
z <- c(1, 2); names(z) <- c("", NA)
c(z)
c(a = z)
#-- c-names-null-tag
names(c(a = NULL, 1))
c(a = NULL, 1)
names(c(a = NULL))
c(a = NULL, b = NULL)
#-- c-names-empty
names(c(a = integer()))
c(a = integer())
names(c(a = integer(), b = 1))
names(c(a = character(0), 1))
c(c(a = 1)[0])
names(c(c(a = 1)[0]))
#-- c-names-tags
c(a = c(1, 2))
c(a = c(x = 1, 2))
c(a = c(x = 1))
c(a = 1:2, b = 3)
#-- c-names-null-tag-later
names(c(1, 2, a = NULL)); names(c(1, a = NULL, 2)); names(c(NULL, a = NULL, 1)); names(c(use.names = TRUE, a = NULL, 1)); names(c(a = NULL, b = NULL, 1))
#-- c-use-names-complex
names(c(a = 1, use.names = 0i)); names(c(a = 1, use.names = c(0i, 1i))); names(c(a = 1, use.names = 1i)); names(c(a = 1, use.names = NA_complex_))
#-- c-names-empty-single
x <- 1; names(x) <- ""; names(c(a = x)); names(c(a = x, b = 2)); y <- c(1, 2); names(y) <- c("", "b"); names(c(a = y))
