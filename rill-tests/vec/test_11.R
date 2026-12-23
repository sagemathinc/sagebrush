# Rill corpus: seq, seq_len, sort and order where they used to return a value R doesn't (#2887).
# Each case runs in a fresh R session; its recorded output is test_11.out.json (run.py --regen).
#-- seq-by-tiny-span
seq(1, 1 + 2^-50, by = 1); seq(1, 1 - 2^-50, by = -1); seq(1, 1 + 2^-50, by = Inf); seq(1, 2, by = Inf)
seq(1, 1 + 2^-50, by = -1)
#-- seq-by-tiny-span-zero
seq(1, 1 + 2^-50, by = 0)
#-- seq-by-tiny-span-quotient-first
seq(1e-20, 1e-20 + 1e-35, by = -1e308); seq(1, 1 + 2^-50, by = -Inf)
seq(1, 1 + 2^-50, by = 2^-81)
#-- seq-by-tiny-span-quotient-infinite
seq(1e300, 1e300 + 1e285, by = 1e-300)
#-- seq-by-na
seq(1, 2, by = NA)
#-- seq-length-out-null
seq(length.out = NULL, along.with = NULL); seq(along.with = 1:2, length.out = NULL)
seq(1, 5, length.out = NULL)
#-- seq-length-out-zero-checks-ends
seq(1, by = NA, length.out = 0); seq(1, 2, length.out = 0)
seq(NA, 1, length.out = 0)
#-- seq-length-out-zero-other-ends
seq("1", "2", length.out = 0); seq(from = 1i, length.out = 0)
#-- seq-length-out-zero-to
seq(to = NA, length.out = 0)
#-- seq-len-strings
seq_len("0x2"); seq_len(" 2"); seq_len("1e1")
seq_len("1_0")
#-- seq-len-strings-first-element
seq_len(c(2, 3))
seq_len(c("1_0", "2"))
#-- seq-len-string-suffix
seq_len("2L")
#-- sort-decreasing-checked
sort(NULL, decreasing = NA); sort(NULL)
sort(NULL, decreasing = 1)
#-- sort-decreasing-before-method
sort(NULL, decreasing = 1, method = "shell")
#-- sort-decreasing-length
sort(1:2, decreasing = c(TRUE, FALSE))
#-- order-radix-complex
order(1:2, c(1i, 2i), method = "radix")
order(1i, method = "radix")
#-- order-radix-classed-complex
order(I(c(2i, 1i)), method = "radix"); order(I(c(2i, NA, 1i)), method = "radix", decreasing = TRUE)
#-- order-radix-lengths-first
order(1i, 1:2, method = "radix")
#-- order-radix-null-first
order(1i, NULL, method = "radix")
#-- order-radix-function-key
order(rank, method = "radix")
#-- order-non-vector-keys
f <- function(e) tryCatch(e, error = conditionMessage)
f(order(sum)); f(order(1:2, sum)); f(order(quote(x))); f(order(environment())); f(order(rank, method = "shell"))
#-- order-radix-list
order(list(1), method = "radix")
