# Rill corpus: summary() of a vector longer than max.print (R 4.5.3): its first values, laid out alone, then a line
# counting the rest; and an error whose message ends with a newline.  Each case runs in a fresh R session; its
# recorded output is test_71.out.json (run.py --regen).
#-- summary-max-print
options(max.print = 3); summary(c(1, 2, 3)); summary(c(1.5, NA, 1000)); options(max.print = 5); summary(c(1, 2, 3))
#-- summary-print-max
for (n in c(0, 1, 2, 4, 5, 6)) print(summary(c(1, 2, 30000.5)), max = n); print(summary(c(TRUE, FALSE, NA)), max = 1)
#-- error-message-newline
f <- function() stop("a\n"); r <- try(f(), silent = TRUE); cat(r, "|\n"); f()
#-- error-message-newline-no-call
stop("a\nb\n")
