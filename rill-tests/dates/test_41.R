# Rill corpus: seq() of Dates: by's checks and strings, names, storage, and the order of its errors.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- seq-date-by-inf
tryCatch(seq(as.Date("2020-01-15"), by = Inf, length.out = 3), error = function(e) conditionMessage(e))
tryCatch(seq(to = as.Date("2020-01-15"), by = -Inf, length.out = 3), error = function(e) conditionMessage(e))
#-- seq-date-by-inf-range
typeof(seq(as.Date("2020-01-15"), by = Inf, length.out = 0))
d <- c(a = as.Date("2020-01-15"))
seq(d, d, by = -Inf)
#-- seq-date-by-na
seq(as.Date("2020-01-15"), by = NA_real_, length.out = 3)
#-- seq-date-by-na-to
seq(to = as.Date("2020-01-15"), by = NA_integer_, length.out = 3)
#-- seq-date-by-nan
seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 40, by = NaN)
#-- seq-date-by-na-logical
seq(as.Date("2020-01-15"), by = NA, length.out = 3)
#-- seq-date-by-true
seq(as.Date("2020-01-15"), by = TRUE, length.out = 3)
#-- seq-date-by-true-range
seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 3, by = TRUE)
#-- seq-date-by-factor
seq(as.Date("2020-01-15"), by = factor("a"), length.out = 2)
#-- seq-date-by-two
seq(as.Date("2020-01-15"), by = c(1, 2), length.out = 0)
#-- seq-date-name-same-ends
d <- c(a = as.Date("2020-01-15"))
seq(d, d, by = "day")
seq(d, d, by = 1)
seq(d, d, by = 0)
seq(d, d, by = "-2 weeks")
seq(d, d, by = "month")
seq(d, d, by = "0 month")
#-- seq-date-name-calendar
d <- c(a = as.Date("2020-01-15"))
names(seq(d, by = "month", length.out = 3))
names(seq(to = d, by = "2 quarters", length.out = 2))
names(seq(d, d + 70, by = "month"))
names(seq(d, by = "year", length.out = 1))
names(seq(d, d + 70, by = "year"))
names(seq(d, d + 700, by = "year"))
#-- seq-date-unit-beginnings
seq(as.Date("2020-01-15"), by = "mon", length.out = 3)
seq(as.Date("2020-01-15"), by = "w", length.out = 2)
seq(as.Date("2020-01-15"), by = "-1 y", length.out = 2)
seq(as.Date("2020-01-15"), by = "2 q", length.out = 2)
seq(as.Date("2020-01-15"), by = "d", length.out = 2)
seq(as.Date("2020-01-15"), by = "2 day ", length.out = 2)
#-- seq-date-counts
seq(as.Date("2020-01-15"), by = "1e1 days", length.out = 2)
seq(as.Date("2020-01-15"), by = "0x2 weeks", length.out = 2)
seq(as.Date("2020-01-15"), by = "-0.5 day", length.out = 2)
#-- seq-date-count-spaces
seq(as.Date("2020-01-15"), by = "2  days", length.out = 2)
#-- seq-date-count-empty
seq(as.Date("2020-01-15"), by = " day", length.out = 2)
#-- seq-date-count-word
seq(as.Date("2020-01-15"), by = "a day", length.out = 2)
#-- seq-date-count-inf
tryCatch(suppressWarnings(seq(as.Date("2020-01-15"), by = "Inf months", length.out = 2)), error = function(e) conditionMessage(e))
tryCatch(suppressWarnings(seq(as.Date("2020-01-15"), by = "Inf days", length.out = 2)), error = function(e) conditionMessage(e))
#-- seq-date-unit-unknown
seq(as.Date("2020-01-15"), by = NA_character_, length.out = 2)
#-- seq-date-storage
typeof(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 3))
typeof(seq(as.Date("2020-01-15"), by = 2, length.out = 3))
typeof(seq(as.Date("2020-01-15"), by = "week", length.out = 3))
typeof(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 4, length.out = 3))
typeof(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 3, by = 1))
typeof(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 4, by = 2))
typeof(seq(as.Date("2020-01-15"), by = 2.5, length.out = 3))
typeof(seq(as.Date("2020-01-15"), by = "day", length.out = 0))
#-- seq-date-order-given
seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 5, by = "-1 day", length.out = NA)
#-- seq-date-order-by
seq(as.Date("2020-01-15"), by = "junk", length.out = NA)
#-- seq-date-order-by-na
seq(as.Date("2020-01-15"), by = NaN, length.out = NA)
#-- seq-date-length-fraction
length(seq(as.Date("2020-01-15"), by = 1, length.out = -0.5))
length(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 4, length.out = -0.5))
#-- seq-date-to-number
seq(as.Date(1), 5)
seq(as.Date(1), 5L, by = 2)
#-- seq-date-to-null
tryCatch(seq(as.Date("2020-01-15"), NULL), error = function(e) conditionMessage(e))
#-- seq-date-na-end
tryCatch(seq(as.Date(NA), as.Date("2020-01-15"), by = 1), error = function(e) conditionMessage(e))
tryCatch(seq(as.Date("2020-01-15"), as.Date(NA)), error = function(e) conditionMessage(e))
#-- seq-date-by-difftime
seq(as.Date("2020-01-15"), by = as.Date(7) - as.Date(5), length.out = 3)
seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 7, by = as.Date(7) - as.Date(5))
#-- seq-date-along
seq(as.Date("2020-01-15"), along.with = 1:3)
seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 4, along.with = c("a", "b", "c"))
seq(as.Date("2020-01-15"), along.with = 1:2, by = "month")
#-- seq-date-month-sign
tryCatch(seq(as.Date("2020-01-15") + 40, as.Date("2020-01-15"), by = "month"), error = function(e) conditionMessage(e))
tryCatch(seq(as.Date("2020-01-15"), as.Date("2020-01-15") + 400, by = "0 month"), error = function(e) conditionMessage(e))
