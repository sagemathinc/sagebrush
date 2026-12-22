# Rill corpus: factors among seq()'s arguments.
# Each case runs in a fresh R session; its recorded output is test_81.out.json (run.py --regen).
#-- seq-by-factor
tryCatch(suppressWarnings(seq(1, 2, by = factor(1))), error = function(e) conditionMessage(e))
#-- seq-by-factor-other-ends
f <- function(e) tryCatch(suppressWarnings(e), error = function(e) cat("error:", conditionMessage(e), "\n"))
f(seq(1L, 2L, by = factor(1))); f(seq(1, 10, factor(2))); f(seq(2, 1, by = factor(1))); f(seq(5, by = factor(1)))
f(seq(by = factor(1), to = 5)); f(seq(1, 1, by = factor(1))); f(seq(1, 2, by = factor(NA)))
f(seq(1, 2, by = ordered(1)))
#-- seq-by-factor-in-a-function
f <- function(b) tryCatch(suppressWarnings(seq(1, 2, by = b)), error = function(e) conditionMessage(e)); f(factor(1))
#-- seq-by-factor-forwarded
f <- function(...) tryCatch(suppressWarnings(seq(...)), error = function(e) conditionMessage(e)); f(1, 2, by = factor(1))
#-- seq-by-factor-zero-ends
seq(0, 0, by = factor(1))
#-- seq-by-factor-length
seq(1, 2, by = factor(1:2))
#-- seq-from-factor-length
seq(factor(1:2), 3, by = 1)
#-- seq-by-factor-length-out-zero
seq(1, by = factor(1), length.out = 0)
#-- seq-factor-end-without-by
seq(factor(5), 3); seq(3, factor(5)); seq(factor(c("a", "b", "c"))); seq(factor(5), 5, length.out = 2)
#-- seq-along-with-factor
seq(along.with = factor(c("b", "a"))); seq(5, along.with = factor(1:3)); seq(1, 9, along.with = factor(1:3))
#-- seq-date-by-factor
seq(as.Date("2024-01-01"), by = factor("day"), length.out = 3)
#-- seq-date-by-date
seq(as.Date("2024-01-01"), by = as.Date("2024-01-02"), length.out = 2)
#-- seq-date-by-factor-number
seq(as.Date("2024-01-01"), as.Date("2024-01-03"), by = factor(1))
