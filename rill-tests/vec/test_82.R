# Rill corpus: order(method = "radix") with a complex key after the first.
# Each case runs in a fresh R session; its recorded output is test_82.out.json (run.py --regen).
#-- order-radix-second-key-complex
tryCatch(order(c(1, 1), c(2i, 1i), method = "radix"), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-second-key-complex-decreasing
tryCatch(order(c(1, 1), c(2i, 1i), method = "radix", decreasing = TRUE), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-third-key-complex
tryCatch(order(c(1, 1, 1), c(2, 1, 1), c(3i, 2i, 1i), method = "radix"), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-two-complex-keys
tryCatch(order(c("b", "b") == "b", c(2i, 1i), c(3i, 1i), method = "radix"), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-complex-key-partial-method
tryCatch(order(c(1, 1), c(2i, 1i), method = "r"), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-complex-key-forwarded
f <- function(...) order(...); f(c(1, 1), c(2i, 1i), method = "radix")
#-- order-radix-complex-key-not-reached
order(c(2, 1), c(2i, 1i), method = "radix"); order(c(1, 1), c(2, 1), c(2i, 1i), method = "radix")
order(c(2, 1), c(2i, 1i), method = "radix", decreasing = TRUE); order(1, 1i, method = "radix")
order(numeric(0), complex(0), method = "radix")
#-- order-radix-complex-key-na-dropped
tryCatch(order(c(1, 2), c(2i, 1i), method = "radix", na.last = NA), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-radix-first-key-complex
tryCatch(order(c(2i, 1i), c(1, 1), method = "radix"), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-complex-keys-other-methods
x <- c(1, 1); y <- c(2i, 1i)
order(x, y); order(x, y, decreasing = TRUE); order(x, y, method = "shell"); order(x, y, method = "auto")
order(y); order(y, decreasing = TRUE); order(x, I(y), method = "radix"); sort(y); sort(y, decreasing = TRUE)
#-- order-radix-lengths-before-complex-key
tryCatch(order(c(1, 1), c(2i, 1i, 3i), method = "radix"), error = function(e) cat(conditionMessage(e), "\n"))
