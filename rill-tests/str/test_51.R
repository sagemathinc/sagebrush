# Rill corpus: str() of a data frame inside a list (R 4.5.3): its columns' lines give their extents, "int [1:2] 1 2",
# as a list's elements do, where a data frame at the top writes "int  1 2".  Each case runs in a fresh R session; its
# recorded output is test_51.out.json (run.py --regen).
#-- str-nested-data-frame
str(list(d = data.frame(x = 1:2, y = c("a", "b"), z = c(1.5, 2), f = factor(c("u", "v"))), 1))
#-- str-nested-data-frame-deep
str(list(list(k = data.frame(x = letters[1:7], y = 1:7 + 0.5, l = TRUE))))
#-- str-nested-data-frame-no-rows
d <- data.frame(x = integer(0), y = character(0)); str(list(d)); str(d)
