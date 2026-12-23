# Rill corpus: dates, the mean of Dates and summaries of time differences, as.numeric(units =) and empty strings.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- mean-date
mean(as.Date(c("2024-01-01", "2024-01-06"))); mean(as.Date(0:3)); class(mean(as.Date(c(a = 0, b = 1))))
#-- mean-date-na
d <- as.Date(c(0, NA, 4)); mean(d); mean(d, na.rm = TRUE); mean(as.Date(integer(0))); mean(as.Date(c(0, Inf)))
#-- mean-date-trim
d <- as.Date(c(0, 1, 2, 100)); mean(d, trim = 0.25); mean(d, 0.5); typeof(mean(as.Date(0:2), trim = 0.5))
#-- mean-date-used
d <- as.Date(c(1, 8, 15)); mean(d) + 1; d - mean(d); format(mean(d), "%d %B"); seq(min(d), mean(d), by = "3 days")
#-- mean-difftime
d <- as.Date(c(1, 8, 16)) - as.Date(0); mean(d); mean(d, na.rm = TRUE); units(mean(d)); as.numeric(mean(d))
#-- mean-difftime-units
mean(difftime(as.Date(c(1, 2)), as.Date(0), units = "hours")); mean(as.Date(integer(0)) - as.Date(0))
#-- sapply-date-results
sapply(list(a = as.Date(0:3), b = as.Date(5:6)), mean); sapply(1:2, function(i) as.Date(i) - as.Date(0))
sapply(list(as.Date(0:3), as.Date(5:6)), range); unlist(list(a = as.Date(0:1), as.Date(c(k = 3)), "x"))
#-- difftime-as-numeric-units
d <- as.Date(c(1, 8, NA)) - as.Date(0)
for (u in c("secs", "mins", "hours", "days", "weeks", "auto")) print(as.numeric(d, units = u), digits = 15)
#-- difftime-as-numeric-forms
d <- as.Date(c(1, 8)) - as.Date(0); as.numeric(d, "hours"); as.double(d, units = "weeks"); as.numeric(d, un = "mins")
f <- function(x, ...) as.numeric(x, ...); f(d, units = "hours"); as.numeric(d, "days", units = "hours")
do.call("as.numeric", list(d, units = "hours")); as.integer(d, units = "hours")
#-- difftime-as-numeric-from-units
d <- as.Date(c(1, 2, 3)); o <- as.Date(0.1)
print(as.numeric(difftime(d, o, units = "weeks"), units = "mins"), digits = 17)
print(as.numeric(difftime(d, o, units = "hours"), units = "days"), digits = 17)
#-- difftime-as-numeric-names
as.numeric(as.Date(c(a = 1, b = 8)) - as.Date(0), units = "hours")
#-- difftime-as-numeric-bad-unit
as.numeric(as.Date(1) - as.Date(0), units = "week")
#-- difftime-as-numeric-null-unit
as.numeric(as.Date(1) - as.Date(0), units = NULL)
#-- difftime-as-numeric-na-unit
as.numeric(as.Date(1) - as.Date(0), units = NA)
#-- difftime-as-numeric-two-units
as.numeric(as.Date(1) - as.Date(0), units = c("days", "hours"))
#-- difftime-sum-max-min-range
d <- as.Date(c(1, 8, 15)) - as.Date(0); sum(d); max(d); min(d); range(d); sum(d, d)
#-- difftime-summary-na
d <- as.Date(c(1, NA, 15)) - as.Date(0); sum(d); max(d); sum(d, na.rm = TRUE); min(na.rm = TRUE, d); range(d, na.rm = TRUE)
#-- difftime-summary-mixed-units
d <- as.Date(c(1, 8)) - as.Date(0); h <- difftime(as.Date(3.7), as.Date(0.2), units = "weeks")
sum(d, h); max(h, d); print(range(h, d), digits = 15); sum(h)
#-- difftime-summary-of-diff
d <- diff(as.Date(c("2024-01-01", "2024-01-08", "2024-02-01"))); max(d); sum(d); mean(d); max(d) > 7; d[d > mean(d)]
#-- difftime-max-empty
max(as.Date(integer(0)) - as.Date(0))
#-- difftime-min-no-values
min(as.Date(c(NA, NA)) - as.Date(0), na.rm = TRUE)
#-- difftime-max-number
d <- as.Date(c(1, 8, 15)) - as.Date(0); max(d, 40)
#-- difftime-sum-null
f <- function(...) sum(...); f(as.Date(1) - as.Date(0), NULL)
#-- difftime-prod
prod(as.Date(c(1, 8, 15)) - as.Date(0))
#-- difftime-any
any(x = as.Date(c(1, 8)) - as.Date(0), 1, na.rm = TRUE)
#-- difftime-all
all(as.Date(0:3) + matrix(0, 2, 2) - as.Date(0))
#-- difftime-cumsum
d <- as.Date(c(1, 8, 15)) - as.Date(0); cumsum(d)
#-- difftime-cummax
f <- function(x) cummax(x); f(as.Date(1) - as.Date(0))
#-- date-sum
sum(as.Date(c(1, 8, 15)))
#-- date-sum-integer
f <- function(x) sum(x); f(as.Date(0:100))
#-- date-prod-arguments
prod(as.Date(c(1.5, NA)), NULL, "a", as.Date(1) - as.Date(0))
#-- date-any-named
any(as.Date(c(a = 1, b = NA)))
#-- date-all-missing
all(as.Date(c(NA, NA)), na.rm = TRUE)
#-- date-cumsum
cumsum(as.Date(0:3))
#-- date-cumprod
cumprod(x = as.Date(0:3))
#-- date-cummin
cummin(as.Date(integer(0)))
#-- date-abs
d <- as.Date(0:3); abs(d)
#-- difftime-compare
d <- as.Date(c(a = 1, b = 8, c = NA)) - as.Date(0); d > 3; 1 == d; d == max(d, na.rm = TRUE); as.Date(1) - as.Date(0) < NULL
#-- as-date-empty-string
as.Date(""); as.Date(c("", NA, "2024/01/02")); as.Date(c(a = "")); as.Date(0) == ""
