#-- date-match-character
d <- as.Date("2024-01-01")
s <- c("2023-12-31", "2024-01-01")
d %in% s
match(d, s)
match("2024-01-01", as.Date(s))
"2024-01-01" %in% as.Date(s)
#-- date-match-literal
d <- as.Date(c(0, 1, NA, 1))
s <- c("1970-01-02", "0", "1970/01/01", "bad", NA, "1970-01-02")
match(d, s, nomatch = 0L)
match(s, d)
d %in% s
s %in% d
match(d, s, incomparables = "1970-01-02")
#-- date-match-factor
d <- as.Date(c(0, 1, NA))
f <- factor(c("1970-01-02", "0", NA))
match(d, f)
match(f, d)
d %in% f
f %in% d
#-- date-match-common-form
d <- as.Date(c(0, 0.5, 1, NA))
match(d, as.Date(0:1))
match(d, 0:1)
match(0:1, d)
duplicated(d)
#-- date-match-combine
d <- as.Date(c(0, 1, NA, 1))
x <- c(d, "1970-01-02")
y <- c("1970-01-02", d)
duplicated(x)
unique(x)
duplicated(y)
unique(y)
#-- date-match-edges
match(as.Date("2024-01-01"), "2024-01-03", nomatch = 0L, incomparables = c("2024-01-01", "2024-01-02"))
match(as.Date(784351576777), character(0), nomatch = -1L)
character(0) %in% as.Date(784351576777)
as.Date(784351576777) %in% character(0)
d <- as.Date(0) + 0i
match(d, d)
d %in% d
match(d, "1970-01-01")
match(as.Date(c(0, NA)), "1970-01-01", incomparables = c(NA, "x"))
