#-- af-formatc-table-one-way
print(tryCatch(formatC(table(c(1, 1, 2))), error = function(e, ...) conditionMessage(e)))
#-- af-formatc-table-width
print(tryCatch(formatC(table(c("a", "b", "b")), width = 6), error = function(e, ...) conditionMessage(e)))
#-- af-formatc-table-two-way
print(tryCatch(formatC(table(g = c("a", "b", "b"), h = c("u", "v", "v"))),
  error = function(e, ...) conditionMessage(e)))
#-- af-formatc-table-digits
print(tryCatch(formatC(prop.table(table(c("a", "b", "b"))), digits = 3, format = "f"),
  error = function(e, ...) conditionMessage(e)))
#-- af-formatc-table-flag
print(tryCatch(formatC(table(c(10, 10, 20)), width = 5, flag = "0"), error = function(e, ...) conditionMessage(e)))
#-- af-formatc-table-empty
print(tryCatch(formatC(table(character(0))), error = function(e, ...) conditionMessage(e)))
#-- af-formatc-array-one-extent
print(formatC(array(c(1.5, 22, 3), 3))); print(formatC(array(1:3, 3, list(c("a", "b", "c"))), width = 4, flag = "-"))
print(formatC(array(c("u", "vv"), 2, list(k = c("a", "b"))), width = 3)); x <- formatC(table(k = c(1, 1, 2)), big.mark = ","); print(dim(x)); print(names(dimnames(x)))
#-- af-formatc-table-what-next
x <- table(c("b", "a", "b")); y <- formatC(x, width = 3, flag = "0"); cat(y, "\n"); print(y["b"]); print(paste(names(x), y)); print(class(y)); print(is.character(y))
#-- af-formatc-table-named-arguments
x <- table(c("b", "a", "b")); print(formatC(width = 4, x = x)); print(formatC(x, format = "d", mode = "integer")); print(formatC(x / 3, digits = 2, format = "e"))
#-- af-formatc-cut-table
x <- c(1, 5, 9, 12, 20); print(formatC(table(cut(x, c(0, 10, 20))), width = 4)); print(formatC(tapply(x, c("a", "b", "a", "b", "b"), mean), digits = 1, format = "f"))
#-- af-formatc-array-three-extents
print(formatC(array(1:8, c(2, 2, 2)), width = 3)); print(formatC(table(c(1, 2), c(1, 1), c("a", "b")), flag = "0", width = 2))
#-- af-formatc-array-other-arguments
print(formatC(1:3, width = array(c(3, 5, 4)))); print(formatC(c(a = 1, b = 2), digits = table(c(1, 1, 1)), format = "f"))
#-- af-formatc-arrays-of-one
print(formatC(1, digits = array(3))); print(formatC(1:2, width = array(3))); print(formatC(1:2, digits = matrix(3))); print(formatC(c("a", "b"), width = array(5))); print(formatC(1:2, flag = array("0"), width = 5))
#-- af-formatc-array-width
print(formatC(1:3, width = array(c(3, 5, 4))))
