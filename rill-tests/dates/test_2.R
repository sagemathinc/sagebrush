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
#-- seq-date-by-length-before-class
seq(as.Date("2020-01-01"), by = as.Date(c(1, 2)), length.out = 3)
#-- seq-date-by-date-mode
seq(as.Date("2020-01-01"), by = as.Date(1), length.out = 3)
#-- seq-date-by-factor-length
seq(as.Date("2020-01-01"), by = factor(c(1, 2)), length.out = 3)
#-- seq-by-date-never-used
seq(0, 0, by = as.Date(1)); seq(0L, 0L, by = as.Date(1)); seq(0, 0, by = as.Date(NA)); seq(0, 0, by = as.Date(c(1, 2)))
seq(1, by = as.Date(1), length.out = 0); seq(to = 1, by = as.Date(1), length.out = 0)
seq(3, by = as.Date(1), along.with = integer(0))
#-- seq-by-date-bad-length
seq(1, by = as.Date(1), length.out = -1)
#-- seq-by-date-too-many
seq(1, 2, by = as.Date(1), length.out = 2)
#-- mean-date
d <- as.Date(c("2020-01-01", "2020-01-04")); mean(d); mean(c(d, NA)); mean(c(d, NA), na.rm = TRUE); mean(as.Date(character(0)))
names(d) <- c("a", "b"); mean(d); class(mean(d)); typeof(mean(d))
mean(as.Date(c("2020-01-01", "2020-01-03", "2020-06-01")), trim = 0.4)
#-- mean-difftime
x <- as.Date("2020-01-05") - as.Date(c("2020-01-01", "2020-01-03")); mean(x); class(mean(x)); mean(x, na.rm = TRUE)
