#-- arg-name-empty-string-list
list("" = 1)
#-- arg-name-empty-string-c
c("" = 1)
#-- arg-name-empty-backtick
c(`` = 1)
#-- arg-name-empty-string-call
sum("" = 1)
#-- arg-name-empty-string-missing-value
sum("" = )
#-- arg-name-empty-after-statement
print(1)
c("" = 1)
#-- unlist-empty-named-leaves
names(unlist(list(a = integer(0)))); names(unlist(list(a = list(b = character(0))))); names(unlist(list(a = integer(0), b = 1)))
unlist(list(a = integer(0), b = logical(0))); unlist(list(a = character(0)))
#-- format-fixed-sign-width
c(1.25, 2147483647, -2); c(1.25, 2147483647); c(-1.5, 100); c(-123456, 0.5); c(-1e5, 1.5); c(-1, 2.5e9, 0.001)
c(-0.5, 12345678); c(-12345678, 0.5); c(-1234567, 0.25)
#-- cat-sep-newline-final
cat(c("a", "b"), sep = "\n"); cat(c("a", "b"), sep = "|"); cat("z\n"); cat("a", "b", sep = "x\n")
