# Rill corpus: data frames, A3 (printing: cells, factor labels, column and row names escaped as print() escapes).
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- df-print-escape-newline
data.frame(x = "a\nb")
#-- df-print-escape-tab-backslash
data.frame(x = "t\tq", y = "a\\b")
#-- df-print-quote-unescaped
data.frame(x = "q\"r")
#-- df-print-escape-column-name
data.frame("a\nb" = 1, check.names = FALSE)
#-- df-print-escape-row-name
data.frame(x = 1, row.names = "r\n1")
#-- df-print-escape-factor
data.frame(f = factor("a", labels = "a\nb"))
#-- df-print-na-string
data.frame(x = c("a", NA))
#-- df-print-long-string
data.frame(x = "wwwwwwwwwwwwwwwwwwwwwwwwwwwwww", y = 1)
#-- df-dollar-empty-name
d <- data.frame(a = 1); d$""; d[[""]]
