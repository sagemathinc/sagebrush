# Rill corpus: cut()'s errors name the S3 method cut.default, with its Calls: line, and x is checked before breaks (#3277).
#-- cut-breaks-missing
cut(1:3)
#-- cut-breaks-missing-variable
x <- 1:3; cut(x)
#-- cut-breaks-missing-named-x
cut(x = c(1.5, 2), labels = FALSE)
#-- cut-breaks-missing-matrix
cut(matrix(1:4, 2))
#-- cut-breaks-missing-names
cut(c(a = 1, b = 2), right = TRUE)
#-- cut-breaks-missing-labels-unforced
cut(1:3, labels = print("L"))
#-- cut-breaks-missing-x-forced
cut(print(1), right = print(TRUE))
#-- cut-x-missing
cut()
#-- cut-x-missing-breaks-given
cut(breaks = 2)
#-- cut-na-not-numeric
cut(NA)
#-- cut-logical-not-numeric
cut(TRUE, 2)
#-- cut-character-not-numeric
cut("a")
#-- cut-factor-not-numeric
cut(factor(1:3), 2)
#-- cut-list-not-numeric
cut(list(1), 2)
#-- cut-null-not-numeric
cut(NULL, 2)
#-- cut-complex-not-numeric
cut(1+2i, 2)
#-- cut-data-frame-not-numeric
cut(data.frame(a = 1), 2)
#-- cut-breaks-not-unique-call
cut(1:3, c(1, 1))
#-- cut-still-works
cut(c(1, 5, 9), c(0, 5, 10))
