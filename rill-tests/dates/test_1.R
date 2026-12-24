# Date values, calendar operations and deterministic printing under C.UTF-8 and UTC.
#-- date-iso
as.Date(c("1970-01-01", "1969-12-31", "2000-02-29"))
#-- date-slash
as.Date(c("2024/2/9", "2024/12/31"))
#-- date-mixed
as.Date(c(NA, "2024-01-01", "2024/01/02", "bad"))
#-- date-empty
as.Date(character(0))
#-- date-missing
as.Date(c(NA, NA))
#-- date-na-character
as.Date(NA_character_)
#-- date-invalid-default
as.Date("no date")
#-- date-invalid-leap
as.Date(c("2024-02-29", "1900-02-29", "2023-04-31", "2023-02-29"))
#-- date-year-padding
as.Date(c("0001-01-01", "0099-02-03", "1000-12-31"))
#-- date-trailing
as.Date(c("2024-02-29T23:00:00Z", "2024-03-01 XX"))
#-- date-custom
as.Date(c("28/02/2020", "29/02/2020", "01/03/2020"), "%d/%m/%Y")
#-- date-custom-locale
as.Date(c("13 Dec 1999", "1 january 2000", "bad"), format = "%d %b %Y")
#-- date-custom-year
as.Date(c("01/02/68", "01/02/69"), format = "%m/%d/%y")
#-- date-custom-yearday
as.Date(c("2020-060", "2019-060"), "%Y-%j")
#-- date-custom-recycle
as.Date(c("2024-02-29", "01/03/2024", "2024-03-02"), c("%Y-%m-%d", "%d/%m/%Y"))
#-- date-custom-incomplete
length(as.Date("06-15", "%m-%d"))
#-- date-custom-tryformats
as.Date(c("20240301", "20240302"), tryFormats = "%Y%m%d")
#-- date-optional
as.Date(c("bad", "2024-02-29"), optional = TRUE)
#-- date-origin
as.Date(c(-1, 0, 1, NA), origin = "2000-02-29")
#-- date-origin-date
as.Date(2, origin = as.Date("2000-02-28"))
#-- date-origin-default
as.Date(c(-2, 0, 2))
#-- date-origin-invalid
as.Date(1, origin = "bad")
#-- date-fractional
x <- as.Date(c(-1.9, -0.1, 0.9, 1.9))
print(x)
as.numeric(x)
#-- date-nonfinite
as.Date(c(NA, NaN, Inf, -Inf))
#-- date-identity
as.Date(as.Date("2024-01-02"))
#-- date-input-names
x <- as.Date(c(a = "2024-02-29", b = NA))
print(x)
names(x)
#-- date-print-names
x <- as.Date(c("2024-02-29", NA))
names(x) <- c("leap", "missing")
print(x)
#-- date-print-wrap
as.Date(c(0:12, NA))
#-- date-format-default
format(as.Date(c("2020-02-29", NA)))
#-- date-format-positional
format(as.Date("2020-02-29"), "%d/%m/%y")
#-- date-format-codes
format(as.Date("2000-02-29"), "%a %A %b %B %h %C %d %e %F %j %m %u %w %y %Y %%")
#-- date-format-week
format(as.Date(c("2016-01-01", "2017-01-01", "2020-12-31", "2021-01-01")), "%G %g %V %U %W")
#-- date-format-composites
format(as.Date("2024-02-29"), "%c | %x | %X | %D | %r | %T | %R | %p | %P")
#-- date-format-zone
format(as.Date("2024-02-29"), "%s %Z %z %H %I %M %S")
#-- date-format-recycle
format(as.Date(c("2024-02-29", "2024-03-01", "2024-03-02")), format = c("%A", "%d"))
#-- date-format-longer
format(as.Date("2024-02-29"), format = c("%Y", "%m", "%d"))
#-- date-format-empty
format(as.Date(numeric(0)), "%B")
#-- date-format-names
x <- as.Date(c("2024-02-29", NA))
names(x) <- c("a", "b")
format(x)
#-- date-format-method
format.Date(as.Date("2024-02-29"), "%G-W%V")
#-- date-strftime
strftime(as.Date(c("1970-01-01", "1969-12-31", NA)), "%F %T %z %Z %s", tz = "UTC")
#-- date-strftime-default
strftime(as.Date("2024-02-29"))
#-- date-strftime-zone
strftime(as.Date("2024-02-29"), "%F %T %Z", tz = "America/New_York")
#-- date-add
as.Date("2000-02-28") + c(0, 1, NA, 2)
#-- date-add-right
2 + as.Date("1999-12-31")
#-- date-sub-number
as.Date("2000-03-01") - c(1, 2)
#-- date-minus-date
as.Date(c("2024-03-01", NA, "2024-02-28")) - as.Date("2024-02-29")
#-- date-difftime-units
d <- as.Date("2024-03-01") - as.Date("2024-02-29")
units(d)
#-- date-difftime-units-hours
d <- difftime(as.Date("2024-03-01"), as.Date("2024-02-29"), units = "hours")
print(d)
units(d)
#-- date-difftime-auto
difftime(as.Date(c("2024-02-29", "2024-03-02")), as.Date("2024-02-29"))
#-- date-difftime-empty
as.Date(character(0)) - as.Date("2000-01-01")
#-- date-add-date
as.Date(0) + as.Date(1)
#-- date-sub-reversed
0 - as.Date(1)
#-- date-recycling
as.Date(0:2) + c(1, 2)
#-- date-compare
as.Date(c(0, NA, 2)) < as.Date(1)
#-- date-character
as.character(as.Date(c("2024-02-29", NA)))
#-- date-seq-day
seq(as.Date("2024-02-28"), as.Date("2024-03-02"), by = "day")
#-- date-seq-week
seq(as.Date("2024-01-01"), as.Date("2024-02-01"), by = "2 weeks")
#-- date-seq-reverse
seq(as.Date("2024-03-02"), as.Date("2024-02-28"), by = "-2 days")
#-- date-seq-numeric
seq(as.Date(0), as.Date(8), by = 2.5)
#-- date-seq-month
seq(as.Date("2024-01-31"), by = "month", length.out = 5)
#-- date-seq-month-to
seq(as.Date("2024-01-31"), as.Date("2024-04-30"), by = "month")
#-- date-seq-year
seq(as.Date("2020-02-29"), by = "year", length.out = 6)
#-- date-seq-negative-year
seq(as.Date("2024-02-29"), by = "-1 year", length.out = 5)
#-- date-seq-length
seq(as.Date(0), as.Date(5), length.out = 4)
#-- date-seq-length-one
seq(as.Date(0), as.Date(5), length.out = 1)
#-- date-seq-length-ceil
seq(as.Date(0), by = 2, length.out = 2.1)
#-- date-seq-length-default
seq(as.Date(0), length.out = 4)
#-- date-seq-end-only
seq(to = as.Date(0), by = "day", length.out = 3)
#-- date-seq-zero
seq(as.Date(0), by = "week", length.out = 0)
#-- date-seq-sign
seq(as.Date(0), as.Date(3), by = "-1 day")
#-- date-seq-invalid-unit
seq(as.Date(0), as.Date(3), by = "hour")
#-- date-weekdays
weekdays(as.Date(c("2024-02-29", "2024-03-03", NA)))
#-- date-weekdays-abbrev
weekdays(as.Date(0:6), abbreviate = TRUE)
#-- date-months
months(as.Date(c("2024-02-29", "2024-03-03", NA)))
#-- date-months-abbrev
months(as.Date(c("2024-02-29", "2024-03-03")), TRUE)
#-- date-julian
julian(as.Date(c("1969-12-31", "1970-01-01", "2000-01-01", NA)))
#-- date-julian-origin
julian(as.Date(c("2024-02-29", "2024-03-01")), origin = as.Date("2024-02-28"))
#-- date-diff
diff(as.Date(c(0, 1, 4, NA, 16)))
#-- date-diff-lag
diff(as.Date(c(0, 1, 4, 9, 16)), lag = 2, differences = 2)
#-- date-diff-empty
diff(as.Date(0))
#-- date-range
range(as.Date(c(2, NA, 0, 1)))
#-- date-range-na-rm
range(as.Date(c(2, NA, 0)), as.Date(-1), na.rm = TRUE)
#-- date-range-empty
range(as.Date(c(NA, NA)), na.rm = TRUE)
#-- date-rev
rev(as.Date(c(2, NA, 0)))
#-- date-sort
sort(as.Date(c(2, 1, NA, 0, 2)))
#-- date-sort-last
sort(as.Date(c(2, NA, 0, 1)), decreasing = TRUE, na.last = TRUE)
#-- date-sort-first
sort(as.Date(c(2, NA, 0, 1)), na.last = FALSE)
#-- date-order-names
x <- as.Date(c(2, NA, 0))
names(x) <- c("two", "missing", "zero")
print(rev(x))
print(sort(x))
#-- date-index
as.Date(0:2)[c(3, 1, 9)]
#-- date-combine
c(first = as.Date(0), as.Date(c(1, NA)))
#-- date-clock-day
length(Sys.Date())
#-- date-clock-time
length(Sys.time())
#-- date-null
as.Date(NULL)
#-- date-storage
typeof(as.Date(0L))
#-- date-storage-arith
typeof(as.Date(0L) + 1L)
#-- date-format-flags
format(as.Date("0001-02-03"), "%Y|%F|%G|%_d|%-d|%0d|%4Y|%04Y|%^B|%#A|%Ec|%Od")
#-- date-format-fractional
format(as.Date(c(-0.25, 0.25, 1.25)), "%F %H:%M:%OS3 %s")
#-- date-format-blank
format(as.Date(c(0, 1)), c("", "%d"))
#-- date-format-recycled-names
format(c(a = as.Date(0), b = as.Date(1)), c("%d", "%m", "%Y"))
#-- date-format-literal
format(as.Date(0), "literal %% %q %")
#-- date-parse-unknown-format
as.Date("2024-01-01 2024-01-1", "%F %G-%V-%u")
#-- date-parse-missing-format
as.Date(c("2024-02-29", "2024-03-01"), c(NA, "%Y-%m-%d"))
#-- date-parse-time
as.Date(c("2024-01-31 23:59:60", "2024-01-31 24:00:00", "2024-01-31 24:00:01"), "%F %T")
#-- date-parse-offset
as.Date(c("2024-01-31 00:00 -0100", "2024-01-31 00:00 +0100"), "%F %R %z")
#-- date-parse-weekday
as.Date(c("Wed 2024-02-29", "Thu 2024-02-29"), "%a %F")
#-- date-parse-yearday-warning
as.Date(c("1900-366", "2000-366", "2000-000"), "%Y-%j")
#-- date-seq-implicit-fractions
as.numeric(seq(as.Date(0.8), as.Date(2.5), length.out = 4))
#-- date-seq-explicit-fractions
as.numeric(seq(as.Date(-0.1), by = "day", length.out = 3))
#-- date-seq-calendar-end
seq(to = as.Date("2024-03-31"), by = "month", length.out = 4)
#-- date-seq-calendar-descending
seq(as.Date("2024-03-31"), as.Date("2023-12-31"), by = "-1 month")
#-- date-seq-calendar-fraction
as.numeric(seq(as.Date(-0.1), by = "month", length.out = 3))
#-- date-seq-default-both
seq(as.Date(2), as.Date(0))
#-- date-seq-alone
seq(as.Date(0))
#-- date-difftime-fractional
as.Date(1.8) - as.Date(0.9)
#-- date-difftime-named
c(test = as.Date(1)) - as.Date(0)
#-- date-difftime-unit-prefix
difftime(as.Date(2), as.Date(0), units = "h")
#-- date-range-finite
range(as.Date(c(-Inf, 1, Inf, 0)), finite = TRUE)
#-- date-range-nan
range(as.Date(c(NaN, 1)))
#-- date-strftime-nonfinite
strftime(as.Date(c(NA, NaN, Inf, -Inf)))
#-- date-mixed-combine-first
c(as.Date(0), "1970-01-02", 2L, NA)
#-- date-mixed-combine-plain
c(3, as.Date(0))
#-- date-mixed-range-first
range(as.Date(0), "1970-01-02", NA, na.rm = TRUE)
#-- date-mixed-range-plain
range(2, as.Date(0))
#-- date-print-unquoted
print(as.Date(c(0, NA)), quote = FALSE)
#-- date-year-bounds
format(as.Date(c(1e12, -1e12, 1e10)), "%Y-%m-%d")
#-- date-diff-storage
typeof(diff(as.Date(1:3)))
#-- date-julian-storage
typeof(julian(as.Date(1L), origin = 0L))
#-- date-difftime-fraction
x <- as.Date(20000); difftime(x + 1/1440, x); difftime(x + 1/86400, x); as.numeric((x + 1/1440) - x) * 86400 - 60
difftime(x + 0.5, x); difftime(x + 1/24, x)
#-- date-diff-doubles
diff(as.Date(c(-1073741824L, 0L, -1073741824L)), differences = 2)
as.numeric(diff(as.Date(c(20000, 20000 + 1/1440)))) * 86400 - 60
#-- date-julian-origin-length
julian(as.Date(0:2), origin = as.Date(0:1))
#-- date-seq-month-descending
seq(as.Date("2024-03-31"), as.Date("2024-03-01"), by = "-1 month")
seq(as.Date("2024-05-31"), as.Date("2024-01-01"), by = "-1 month")
seq(as.Date("2024-01-31"), as.Date("2024-05-01"), by = "month")
#-- date-seq-fractional-step
as.numeric(seq(as.Date(0), by = "1.5 days", length.out = 4)); as.numeric(seq(as.Date(0), by = "2.7 weeks", length.out = 3))
as.numeric(seq(as.Date(0), by = "-1.5 days", length.out = 3)); seq(as.Date(0), by = "0.5 days", length.out = 3)
seq(as.Date(0), by = "1.5 months", length.out = 3)
#-- date-format-text-width
format(as.Date(0), c("%4%", "%-4%", "%_4%", "%04%", "%^4%", "%#4%", "%1%", "%%", "a%3%b"))
format(as.Date(0), c("%5a", "%5b", "%-5a", "%05a", "%5p", "%5Z", "%5A"))
#-- date-is-numeric
x <- as.Date(0); d <- difftime(as.Date(1), x); c(is.numeric(x), is.numeric(d), is.double(x), is.integer(as.Date(1L)), is.numeric(as.Date(1L)))
#-- date-seq-step-past-integer
b <- paste0(paste(rep("9", 310), collapse = ""), " days"); seq(as.Date(0), by = b, length.out = 3)
#-- date-seq-step-past-integer-weeks
seq(as.Date(0), by = "3000000000 weeks", length.out = 2)
#-- date-seq-weeks-overflow
seq(as.Date(0), by = "306783379 weeks", length.out = 2)
#-- date-seq-weeks-largest
seq(as.Date(0), by = "306783378 weeks", length.out = 2)
#-- date-c-use-names-refused
as.numeric(c(as.Date(0), use.names = 1))
#-- date-matrix-ops-keep-dim
d <- as.Date(0:3) + matrix(1:4, 2, 2)
dim(d); dim(d + 1); dim(1 + d); dim(d - 1); dim(d + 1:4)
dim(d - as.Date(1)); dim(as.Date(1) - d)
d > as.Date(2)
#-- date-matrix-dimnames-kept
m <- matrix(1:4, 2, 2, dimnames = list(c("a", "b"), NULL))
as.Date(0:3) + m + 1
print(as.Date(0:3) - (as.Date(0:3) + m))
#-- difftime-matrix-prints-matrix
d <- as.Date(0:3) + matrix(1:4, 2, 2)
d - as.Date(1)
#-- date-compare-non-conformable
d <- as.Date(0:3) + matrix(1:4, 2, 2)
d != matrix(1:6, 3)
#-- date-compare-dims-error
as.Date(0:1) < matrix(1L)
#-- date-compare-dims-error-right
matrix(1L) > as.Date(0:1)
#-- date-compare-recycling-warning
as.Date(0:2) < 1:2
as.Date(0:2) == as.Date(0:1)
#-- date-arith-recycling-warnings
as.Date(0:2) - 1:2
as.Date(0:2) + 1:2
as.Date(0:2) - as.Date(0:1)
#-- date-minus-non-conformable
d <- as.Date(0:3) + matrix(1:4, 2, 2)
d - matrix(1:6, 3)
#-- date-plus-non-conformable
d <- as.Date(0:3) + matrix(1:4, 2, 2)
matrix(1:6, 3) + d
#-- date-plus-dims-error
as.Date(0:2) + matrix(1:2)
#-- date-minus-dims-error
as.Date(0:2) - matrix(1:2)
#-- date-difference-non-conformable
d <- as.Date(0:3) + matrix(1:4, 2, 2)
d - (as.Date(0:5) + matrix(1:6, 3))
#-- date-difference-dims-error
as.Date(0:2) - (as.Date(0) + matrix(1:2))
#-- difftime-non-conformable
d <- as.Date(0:3) + matrix(1:4, 2, 2)
difftime(d, as.Date(0:5) + matrix(1:6, 3))
#-- difftime-dims-error
difftime(as.Date(0:2), as.Date(0) + matrix(1:2))
#-- date-times-error
as.Date(0) * 2
#-- date-times-error-left
2 * as.Date(0)
#-- date-intdiv-error
as.Date(0) %/% 2
#-- date-unary-plus
+as.Date(0)
d <- as.Date(0:3) + matrix(1:4, 2, 2); dim(+d)
#-- format-asis-date-refused
format(I(as.Date(0:1)), format = "%Y")
#-- difftime-one-cell-matrix-print
(as.Date(0) + matrix(1)) - as.Date(0)
as.Date(0) - as.Date(-1)
#-- date-recycled-cell-no-names
v <- c(a = 1L, b = 2L); w <- as.Date(c(a = 0L, b = 1L)); m <- as.Date(0L) + matrix(1L); n1 <- matrix(1L)
names(v + m)
names(c(a = 1L, b = 2L) + m)
names(w + n1)
names(w - n1)
names(w - m)
names(m - w)
names(w + 1)
#-- date-recycled-cell-complex-names
w <- as.Date(c(a = 0L, b = 1L)); wd <- as.Date(c(a = 0, b = 1))
names(w + matrix(1i))
names(w - matrix(1i))
names(matrix(1i) + w)
names(wd + matrix(1i))
#-- date-minus-table-error
t <- table(c("a", "b", "b"))
as.Date(0) - t
#-- date-minus-asis-error
as.Date(0:1) - I(1)
#-- date-plus-table-labels
t <- table(c("a", "b", "b"))
as.Date(0) + t
t + as.Date(0)
as.Date(c(0, 1)) + t
#-- date-factor-arith-refused
as.Date(0) - factor("a")
#-- pretty-date-refused
pretty(as.Date(c("2021-01-01", "2024-01-01")), n = 3)
#-- pretty-difftime-numeric
x <- pretty(as.Date(0:1) - as.Date(0)); x; class(x)
#-- ifelse-date-test-error
tryCatch(ifelse(as.Date(0:1), "yes", "no"), error = function(e) conditionMessage(e))
ifelse(as.Date(0:1), "yes", "no")
#-- date-print-max-fits
options(max.print = 2)
as.Date(0:1)
as.Date(0:1) - as.Date(0)
#-- date-print-max-refused
options(max.print = 2)
as.Date(0:4)
#-- plot-date-refused
plot(as.Date(c("2024-01-01", "2024-04-01")), 1:2, xlab = "Date")
#-- difftime-julian-print-max-one-more
options(max.print = 2)
as.Date(0:2) - as.Date(0)
julian(as.Date(0:2))
#-- ifelse-julian-test
ifelse(julian(as.Date(0:1)), 1, 0)
ifelse(julian(as.Date(0:1)), "a", "b")
#-- julian-matrix-kept
d <- as.Date(0:3) + matrix(0, 2, 2)
j <- julian(d)
dim(j)
j
y <- ifelse(julian(d), 1, 0)
y
dim(y)
x <- as.Date(0:1); names(x) <- c("a", "b")
julian(x)
m <- as.Date(0:3) + matrix(0, 2, 2, dimnames = list(c("r", "s"), c("u", "v")))
julian(m)
#-- matrix-labels-escaped
m <- matrix(0, 2, 2, dimnames = list(c("line 1\nline 2", "single"), c("A\tB", "C")))
m
julian(as.Date(0:3) + m)
m2 <- matrix(1:4, 2, dimnames = list(c("a\"b", "c\\d"), c("x", NA)))
m2
#-- date-named-array-refused
d <- as.Date(0:3) + matrix(0, 2, 2)
names(d) <- letters[1:4]
names(julian(d))
#-- date-strings-dispatch
d <- as.Date(c(0, NA, 1)); names(d) <- c("a", "b", "c")
paste(d); paste0("x", d); paste(d, collapse = "+"); toupper(d); substr(d, 1, 4); substring(d, 6); trimws(d)
sprintf("%s|", d); sprintf("%d", as.Date(1:2)); nchar(d); paste(d - as.Date(0))
x <- as.Date(0) + table(c("a", "b", "b")); paste(x); toupper(x); substr(x, 6, 7)
#-- range-use-names-plain
range(1, 5, use.names = FALSE)
range(2, (as.Date(3) - as.Date(1)), as.Date(4), use.names = FALSE)
range(2, as.Date(4), use.names = TRUE)
x <- range(use.names = NA, as.Date(4), na.rm = TRUE); class(x); x + 1
range(as.Date(4), use.names = NA)
#-- range-difftime-date-refused
range(as.Date(3) - as.Date(1), as.Date(4))
#-- range-finite-first-date
range(finite = TRUE, as.Date(c(0, NA, 3, Inf)))
range(finite = FALSE, as.Date(c(0, NA, 3, Inf)), na.rm = TRUE)
range(finite = FALSE, as.Date(c(0, NA, 3)))
range(finite = TRUE, as.Date(c(0, 3)), as.Date(c(NA, 10, Inf)))
range(finite = c(yes = TRUE), as.Date(c(0, NA, 3)), na.rm = matrix(FALSE))
tryCatch(range(finite = TRUE, as.Date(0), "invalid date"), error = function(e) 99L)
#-- format-date-table-names
x <- as.Date(0) + table(c("a", "b", "b")); format(x)
#-- range-use-names-twice-refused
range(1, 5, use.names = TRUE, use.names = FALSE)
#-- date-strings-past-last-year
paste(as.Date(1e12)); sprintf("%s", as.Date(1e12)); toupper(as.Date(1e12))
x <- as.Date(c(a = 0, b = 1e12, c = NA, d = -1e12)); paste(x); toupper(x); sprintf("%s", x)
#-- date-strings-error-window-refused
paste(as.Date(784351576777))
#-- range-use-names-date
range(use.names = as.Date(1:2))
range(finite = FALSE, use.names = as.Date(1:2))
range(use.names = as.Date(1:2), na.rm = TRUE)
range(5, use.names = as.Date(1)); range(as.Date(5), use.names = as.Date(1))
#-- date-strings-year-before-first
paste(as.Date(c(0, -784352321872, 1e12)))
x <- as.Date(c(-784352321872, -784352321507, -784352321506, -784352321873, -784352321872.5)); paste(x); toupper(x); sprintf("%s", x)
#-- as-character-date-format-warns
as.character(as.Date(0), format = "%Y")
as.character(as.Date(c(0, NA, 1e5)), format = "%d", tz = "UTC")
as.character(as.Date(numeric(0)), format = NULL)
f <- function(d) as.character(d, format = NA); f(as.Date(1))
#-- as-character-date-no-format-quiet
as.character(as.Date(0), tz = "UTC")
as.character(as.Date(0), form = "%Y")
as.character(as.Date(0), format.x = "%Y")
#-- as-character-date-digits-twice
as.character(as.Date(0), digits = 1, digits = 2, format = "%Y")
#-- as-character-date-digits-twice-dots
f <- function(...) as.character(as.Date(0), digits = 1, ...); f(digits = 2, format = "%Y")
#-- as-character-date-outdec-twice
as.character(as.Date(0), OutDec = ".", OutDec = ".", format = "%Y")
#-- as-character-date-digits-partial-twice
as.character(as.Date(0), dig = 1, di = 2, format = "%Y")
#-- as-character-date-digits-once
as.character(as.Date(0), dig = 1, digits = 2, format = "%Y")
as.character(as.Date(0), tz = 1, tz = 2)
as.character(as.Date(0), digits = 1, OutDec = ".", d = 2)
#-- subassign-keeps-date
x <- as.Date(1:3); x[2] <- NA; x; class(x)
x <- as.Date(((1:10 * 53) %% 1000)); x[c(4, 9)] <- as.Date(NA); x
d <- as.Date(c(1, 2, 3)); d[2] <- "1971-01-01"; d
d <- as.Date(c(1, 2, 3)); d[2:3] <- c("1971-01-01", NA); d
d <- as.Date(c(1, 2, 3)); d[2] <- 100; d
d <- as.Date(c(1, 2, 3)); d[5] <- as.Date(10); d
d <- as.Date(c(a = 1, b = 2)); d["c"] <- as.Date(3); d
d <- as.Date(c(1, 2, 3)); d[[2]] <- as.Date(50); d
d <- as.Date(c(a = 1, b = 2)); d[["b"]] <- as.Date(30); d
x <- 1:3; x[2] <- as.Date(5); x; class(x)
#-- subassign-keeps-difftime
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[1] <- 10; dt
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[2] <- as.Date(3) - as.Date(1); dt
#-- subassign-date-other-values
d <- as.Date(c(1, 2, 3)); d[2:3] <- factor(c("1971-01-01", NA)); d
d <- as.Date(c(1, 2, 3)); d[2] <- factor("1971-01-01"); d
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); w <- difftime(as.Date(15), as.Date(1), units = "weeks"); dt[1] <- w; dt
dt <- difftime(as.Date(15), as.Date(1), units = "weeks"); dt[1] <- as.Date(3) - as.Date(1); dt
dt <- difftime(as.Date(c(15, 22)), as.Date(1), units = "hours"); dt[2] <- difftime(as.Date(2), as.Date(1), units = "mins"); dt
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[1] <- factor("3"); dt
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[1] <- as.Date(3); dt
#-- subassign-date-bad-string-refused
d <- as.Date(c(1, 2, 3)); d[2] <- "nonsense"; d
#-- subassign-date-unconvertible-refused
d <- as.Date(c(1, 2, 3)); d[2] <- TRUE; d
#-- subassign-difftime-string-refused
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[1] <- "x"; dt
#-- subassign2-date-difftime-unconverted
d <- as.Date(1:2); d[[1]] <- factor("1970-01-04"); as.integer(d); class(d)
d <- as.Date(1:2); d[[1]] <- as.Date(10); d
d <- as.Date(1:2); d[[1]] <- 7; d
d <- difftime(as.Date(5:6), as.Date(1), units = "mins"); d[[1]] <- difftime(as.Date(3), as.Date(1), units = "hours"); as.numeric(d); d
d <- difftime(as.Date(5:6), as.Date(1), units = "mins"); d[[1]] <- 3; d
#-- subassign2-date-string-refused
d <- as.Date(1:2); d[[1]] <- "1971-01-01"; d
#-- subassign-date-by-name-refused
d <- as.Date(1:2); `[<-`(d, 2, 5)
#-- subassign2-date-difftime-by-name
d <- as.Date(1:2); as.integer(`[[<-`(d, 1, 9)); `[[<-`(d, 1, 9)
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); `[[<-`(dt, 1, 9)
d <- as.Date(1:2); `[<-`(d, 2, value = 5)
#-- difftime-assign-units-overflow
x <- difftime(as.Date(1), as.Date(0), units = "days"); y <- difftime(as.Date(1), as.Date(0), units = "hours")
y[[1]] <- 1e308; x[1] <- y; as.numeric(x)
#-- difftime-assign-units-every-pair
u <- c("secs", "mins", "hours", "days", "weeks")
for (fr in u) for (to in u) if (fr != to) for (v in c(1e308, 0.1, 1/3, 123456.789, 7)) {
  x <- difftime(as.Date(1), as.Date(0), units = to); y <- difftime(as.Date(1), as.Date(0), units = fr)
  y[[1]] <- v; x[1] <- y; cat(fr, to, sprintf("%.17g", as.numeric(x)), "\n")
}
#-- seq-date-years-count-from-year-difference
print(seq(as.Date("2020-02-29"), as.Date("2014-03-01"), by = "-3 years"))
print(seq(as.Date("2020-02-29"), as.Date("2014-02-28"), by = "-3 years"))
print(seq(as.Date("2020-02-29"), as.Date("2019-03-01"), by = "-1 year"))
print(seq(as.Date("2020-02-29"), as.Date("2019-03-01"), by = "-12 months"))
print(seq(as.Date("2020-03-15"), as.Date("2019-03-20"), by = "-1 year"))
print(seq(as.Date("2020-02-29"), as.Date("2026-03-01"), by = "3 years"))
#-- seq-date-years-largest-step
print(as.numeric(seq(as.Date("2020-01-31"), by = "2147481627 years", length.out = 2)))
print(as.numeric(seq(as.Date("2020-01-31"), by = "-2147481628 years", length.out = 2)))
print(as.numeric(seq(as.Date("2020-01-31"), by = "1000000000 years", length.out = 2)))
#-- seq-date-calendar-fractional-to
print(as.numeric(seq(as.Date("2020-02-29"), as.Date(17956.25), by = "-1 year")))
print(as.numeric(seq(as.Date("2020-02-29"), as.Date(17956.99), by = "-1 year")))
print(as.numeric(seq(as.Date(-100), as.Date(-830.5), by = "-1 year")))
print(as.numeric(seq(as.Date("2019-03-01"), as.Date(18321.5), by = "1 year")))
print(as.numeric(seq(as.Date("2020-03-31"), as.Date(18321.5), by = "-1 month")))
#-- seq-date-by-quarter
print(seq(as.Date("2020-01-15"), as.Date("2021-01-15"), by = "quarter"))
print(seq(as.Date("2020-01-15"), by = "2 quarters", length.out = 4))
print(seq(as.Date("2020-01-31"), by = "quarter", length.out = 5))
print(seq(as.Date("2021-01-15"), as.Date("2020-01-15"), by = "-1 quarter"))
print(seq(as.Date("2020-01-15"), by = "1.5 quarters", length.out = 3))
print(seq(as.Date("2020-01-15"), as.Date("2020-12-31"), by = "quarters"))
print(seq(to = as.Date("2020-01-15"), by = "quarter", length.out = 3))
#-- seq-date-large-calendar-steps
print(as.numeric(seq(as.Date("2020-01-31"), by = "715827882 quarters", length.out = 2)))
print(seq(as.Date("2020-12-31"), by = "-715827882 quarters", length.out = 2))
print(seq(to = as.Date("2020-01-31"), by = "715827882 quarters", length.out = 2))
print(seq(as.Date("2020-01-31"), by = "178956970 years", length.out = 2))
#-- seq-date-large-calendar-steps-to
print(as.numeric(seq(as.Date("2020-01-31"), to = as.Date(65362709589, origin = "1970-01-01"), by = "715827882 quarters")))
print(seq(as.Date("2020-01-31"), to = as.Date("2030-01-01"), by = "3 years"))
