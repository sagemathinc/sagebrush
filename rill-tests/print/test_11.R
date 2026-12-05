# Table printing controls: preserve the track/r method dispatch.
#-- table-print-quote-false
print(table("a"), quote = FALSE)
#-- table-print-max-fits
print(table("a"), max = 1)
#-- table-print-gap
print(table("a"), print.gap = 1)
#-- table-print-na-label
print(table("a"), na.print = "NA")
#-- table-print-two-way-controls
x <- table(c("a", "b"), c("x", "y"))
print(x, quote = FALSE, max = 4, print.gap = 1, na.print = "NA")
#-- table-print-max-small-method
print(table(c("a", "b")), max = 1)
#-- table-print-zero-max-method
print(table("a"), max = 0)
#-- table-print-character-neighbor
print(c("a", "b"), quote = TRUE)
