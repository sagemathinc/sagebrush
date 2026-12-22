# Rill corpus: order(method = "radix") with a complex key after the first.
# Each case runs in a fresh R session; its recorded output is test_82.out.json (run.py --regen).
#-- order-radix-second-key-complex
order(c(1, 1), c(2i, 1i), method = "radix")
#-- order-radix-second-key-complex-decreasing
order(c(1, 1), c(2i, 1i), method = "radix", decreasing = TRUE)
#-- order-radix-third-key-complex
order(c(1, 1, 1), c(2, 1, 1), c(3i, 2i, 1i), method = "radix")
#-- order-radix-two-complex-keys
order(c("b", "b") == "b", c(2i, 1i), c(3i, 1i), method = "radix")
#-- order-radix-complex-key-partial-method
order(c(1, 1), c(2i, 1i), method = "r")
#-- order-radix-complex-key-forwarded
f <- function(...) order(...); f(c(1, 1), c(2i, 1i), method = "radix")
#-- order-radix-complex-key-not-reached
order(c(2, 1), c(2i, 1i), method = "radix"); order(c(1, 1), c(2, 1), c(2i, 1i), method = "radix")
order(c(2, 1), c(2i, 1i), method = "radix", decreasing = TRUE); order(1, 1i, method = "radix")
order(numeric(0), complex(0), method = "radix")
#-- order-radix-complex-key-na-dropped
order(c(1, 2), c(2i, 1i), method = "radix", na.last = NA)
#-- order-radix-first-key-complex
order(c(2i, 1i), c(1, 1), method = "radix")
#-- order-complex-keys-other-methods
x <- c(1, 1); y <- c(2i, 1i)
order(x, y); order(x, y, decreasing = TRUE); order(x, y, method = "shell"); order(x, y, method = "auto")
order(y); order(y, decreasing = TRUE); order(x, I(y), method = "radix"); sort(y); sort(y, decreasing = TRUE)
#-- order-radix-lengths-before-complex-key
order(c(1, 1), c(2i, 1i, 3i), method = "radix")
