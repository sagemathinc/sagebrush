# Rill corpus: dates, arithmetic on time differences: numbers, other units, Dates, rounding, comparison, units and c().
# Each case runs in a fresh R session; its recorded output is test_61.out.json (run.py --regen).
#-- times-number
d <- as.Date("2024-03-01") - as.Date("2024-02-01"); max(d) * 2; 2 * d; d / 7; d * c(1, NA, Inf, NaN); d * TRUE; d / 0; typeof(d * 2L)
#-- plus-number
d <- as.Date(c("2024-03-01", "2024-02-11")) - as.Date("2024-02-01"); d + 1; 1 + d; d - 1L; 1 - d; -d; +d; d + NA; d - TRUE; -d * 2 + 1
#-- names-kept
d <- as.difftime(c(a = 1.5, b = NA, c = Inf), units = "hours"); d * 2; d / c(x = 1, y = 2, z = 3); c(x = 1, y = 2, z = 3) * d
d + c(x = 1, y = 2, z = 3); c(x = 1, y = 2, z = 3) - d; as.difftime(1:2, units = "mins") + c(x = 1, y = 2)
#-- same-unit
i <- as.difftime(1:3, units = "days"); i + i; i - i[1]; i[2] - i; units(i + i); typeof(i + i)
#-- other-units
d <- as.difftime(2, units = "days"); h <- as.difftime(c(12, 36), units = "hours"); d + h; h - d; units(d + h)
as.difftime(1, units = "weeks") - as.difftime(90, units = "secs"); as.difftime(c(a = 1), units = "hours") + as.difftime(c(b = 1), units = "mins")
#-- zero-length
z <- as.difftime(numeric(0), units = "days"); z; z * 2; z + 1; -z; z - as.difftime(5, units = "hours"); units(z - as.difftime(5, units = "hours"))
d <- as.difftime(5, units = "mins"); d + NULL; d * numeric(0); NULL * d; round(z); format(z); z == 1
#-- date-plus-whole-days
d <- as.Date("2024-01-31"); d + as.difftime(2, units = "days"); as.difftime(2, units = "weeks") + d; d - as.difftime(48, units = "hours")
d + as.difftime(c(11, 12, 13, 35, 36, 37, 60), units = "hours"); d - as.difftime(c(12, 36, 60), units = "hours"); as.numeric(as.Date(0.3) + as.difftime(1.5, units = "days"))
d + as.difftime(c(43200, 43201, 129600), units = "secs"); d + as.difftime(c(720, 2160), units = "mins"); d + as.difftime(0.5, units = "weeks")
#-- date-plus-names
da <- as.Date(c(x = 0, y = 10)); da + as.difftime(c(a = 1, b = 2), units = "days"); as.Date(0) + as.difftime(c(a = 1, b = 2), units = "days")
as.Date(0) + as.difftime(c(NA, NaN, Inf), units = "hours"); as.Date(0:1) + as.difftime(numeric(0), units = "days")
#-- date-round-trip
a <- as.Date(c("2024-01-01", "2024-02-29")); b <- as.Date("2023-12-25"); b + (a - b); a - (a - b); (a - b) / 7; mean(a - b) * 2; diff(a) * 2
#-- rounding
d <- as.difftime(c(a = -1.567, b = NA, c = 2.5, d = Inf), units = "mins"); round(d); round(d, 1); signif(d, 2); floor(d); ceiling(d); trunc(d); abs(d); sign(d)
round(mean(as.Date(c(1, 2, 4)) - as.Date(0)), 1); round(as.difftime(2 / 3, units = "days"), c(0, 1, 2)); round(d, digits = 1)
#-- compare-other-units
d <- as.difftime(1:3, units = "days"); h <- as.difftime(c(12, 24, 80), units = "hours"); d == h; d < h; h >= d; d != h; d > h[2]
as.difftime(7, units = "days") == as.difftime(1, units = "weeks"); as.difftime(c(a = 60, b = NA), units = "secs") <= as.difftime(1, units = "mins")
#-- compare-text
d <- as.difftime(2, units = "days"); d == "2"; "2 days" == d; d == "a"; d < "10"; d == NULL; d == NA; d == TRUE; d == I(2)
#-- units-assign
d <- as.difftime(c(a = 1.5, b = NA, c = Inf), units = "days"); units(d) <- "hours"; d; units(d); units(d) <- "hours"; d; units(d) <- "weeks"; print(d, digits = 15)
x <- as.difftime(90, units = "secs"); units(x) <- "mins"; x; units(x) <- "secs"; x; `units<-`(x, "hours"); x
f <- function(a, b) { r <- b - a; units(r) <- "hours"; r }; f(as.Date(0), as.Date(2))
#-- as-difftime
as.difftime(5, units = "days"); as.difftime(5L, units = "hours"); typeof(as.difftime(5L, units = "hours")); as.difftime(c(a = 1, b = 2), units = "mins")
as.difftime(as.difftime(5, units = "days"), units = "hours"); as.difftime(matrix(1:4, 2), units = "secs"); as.difftime(5, "%X", "days"); class(as.difftime(1, units = "secs"))
#-- format
d <- as.difftime(c(a = 1.5, b = NA, c = Inf), units = "days"); format(d); format(d, nsmall = 2); format(d, width = 10); format(d / 9, digits = 3)
format(c(1.123456789, 100) * d[1]); format(1:3 * 10000 * d[1], big.mark = ","); format(max(as.difftime(c(3, 40), units = "secs"))); paste("took", format(d[1]))
#-- text
d <- as.difftime(c(1.5, NA, 1 / 3), units = "hours"); as.character(d); paste(d, units(d)); as.character(1e5 * d[1]); cat("took", format(d[1]), "\n"); cat(d[1], units(d), "\n")
#-- c-one-unit
d <- as.difftime(2, units = "days"); c(d, d * 3); c(d, 3, 1:2); c(d, NULL); c(a = d, b = d); c(d, c(k = 5)); c(d, NA_real_); c(3, d); c(NULL, d)
r <- as.difftime(numeric(0), units = "days"); for (k in 1:3) r <- c(r, k * d); r
#-- c-other-units
d <- as.difftime(2, units = "days"); h <- as.difftime(c(12, 36), units = "hours"); c(d, h); c(h, d); c(h[1], d, 5); c(x = d, y = h); units(c(d, h))
#-- c-units-named
d <- as.difftime(2, units = "days"); units(c(k = d, x = 4)); units(c(d, x = 4)); units(c(k = d, 4) * 2); units(d + c(k = d, 4)[1])
#-- subset
d <- as.difftime(c(a = 1, b = 5, c = 9), units = "days") * 2; d[2]; d["c"]; d[-1]; d[d > 5]; d[[2]]; d[["a"]]; d[5]; rev(d) * 2; head(d, 2); tail(d, 1)
#-- matrix
q <- matrix(1:4, 2) * as.difftime(2, units = "days"); q; q + 1; -q; q == 4; q + q[1]; format(q); as.Date(0) + q; round(q / 3, 1); sum(q); units(q) <- "hours"; q
#-- table-times
d <- as.difftime(2, units = "days"); table(c("a", "b", "a")) * d; d * I(2); I(2) + d; d + array(1:3, 3)
#-- difftime-units
d <- as.Date(c("2024-01-05", "2024-01-01")); difftime(d, d[2], units = NULL); difftime(d[1], d[2], units = "w"); difftime(as.Date(Inf), as.Date(0)); difftime(as.Date(c(Inf, 0.5)), as.Date(0))
difftime(as.Date(-Inf), as.Date(0)); difftime(as.Date(c(Inf, 5)), as.Date(0))
#-- as-date-named-na
as.Date(c(d = NA)); as.Date(c(d = NA, e = NA)); as.Date(c(d = NA_real_))
#-- seq-by-difftime
d <- as.Date("2024-01-01"); seq(d, by = as.difftime(2, units = "weeks"), length.out = 3); seq(d, by = as.difftime(36, units = "hours"), length.out = 4)
seq(d, d + 1, by = as.difftime(6, units = "hours")); seq(d + 9, d, by = as.difftime(-3, units = "days")); as.numeric(seq(as.Date(0), by = as.difftime(36, units = "hours"), length.out = 3))
typeof(seq(d, by = 2, length.out = 3)); typeof(seq(d, by = as.difftime(1, units = "weeks"), length.out = 2))
#-- incompatible-minus
as.difftime(2, units = "days") - as.Date(c(x = 0, y = 10))
#-- incompatible-times
as.Date(0:2) * as.difftime(1:3, units = "days")
#-- incompatible-divide
as.difftime(1:3, units = "hours") / as.Date(1:3)
#-- incompatible-compare
as.Date(c(x = 0, y = 2)) == as.difftime(48, units = "hours")
#-- error-messages
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); d <- as.difftime(2, units = "days"); h <- as.difftime(5, units = "hours")
m(d * h); m(d / h); m(2 / d); m(d / d); m(d^2); m(2^d); m(d %/% 2); m(d %% d); m(5 %% d); m(d & TRUE); m(TRUE | d); m(!d)
m(d * "a"); m("a" + d); m(d / list(1)); m(d + sum); m(sqrt(d)); m(exp(d)); m(log(d)); m(log(d, 2)); m(cos(d)); m(cumsum(d)); m(prod(d))
#-- error-messages-units
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); d <- as.difftime(2, units = "days")
m(units(d) <- "foo"); m(units(d) <- NULL); m(units(d) <- NA); m(units(d) <- c("days", "mins")); m(units(d) <- 3); x <- 1:2; m(units(x) <- "days"); x <- as.Date(0); m(units(x) <- "days")
m(units(2)); m(units(matrix("a"))); m(units(as.Date(0))); m(units(NULL)); m(units(list(1))); d
#-- error-messages-as-difftime
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); d <- as.difftime(2, units = "days")
m(as.difftime(5)); m(as.difftime(5, units = "foo")); m(as.difftime(5, units = "auto")); m(as.difftime(TRUE, units = "days")); m(as.difftime(5, units = NA)); m(as.difftime(5, units = NULL))
m(as.difftime(5, units = c("days", "mins"))); m(c(d, NA)); m(c(d, as.Date(0))); m(difftime(as.Date(1), as.Date(0), units = "foo")); m(difftime(as.Date(1), as.Date(0), units = NA)); m(difftime(as.Date(1), as.Date(0), units = c("days", "mins")))
#-- as-difftime-no-units
as.difftime(5)
#-- as-difftime-bad-units
f <- function(x) as.difftime(x, units = "fortnights"); f(5)
#-- unary-not
f <- function(x) !x; f(as.difftime(2, units = "days"))
#-- seq-by-two
seq(as.Date(0), by = as.difftime(1:2, units = "days"), length.out = 3)
#-- seq-by-na
seq(as.Date(0), by = as.difftime(NA_real_, units = "days"), length.out = 3)
#-- incompatible-in-function
f <- function(a, b) a == b; f(as.difftime(2, units = "days"), as.Date(2))
#-- header-power
as.difftime(2, units = "days")^2
#-- header-times-difftime
d <- as.difftime(2, units = "days"); d * d
#-- header-by-difftime
2 / as.difftime(2, units = "days")
#-- header-text-operand
f <- function(x) x + "a"; f(as.difftime(2, units = "days"))
#-- header-sqrt
sqrt(as.difftime(2, units = "days"))
#-- header-units-number
units(2)
#-- header-units-assign
d <- as.difftime(2, units = "days"); units(d) <- "foo"
#-- header-c-date
c(as.difftime(2, units = "days"), as.Date(0))
#-- header-difftime-units
difftime(as.Date(1), as.Date(0), units = "foo")
#-- header-recycled-plus
as.difftime(c(12, 36), units = "hours") + 1:3
#-- header-recycled-times
as.difftime(c(12, 36), units = "hours") * 1:3
#-- header-recycled-units
as.difftime(c(12, 36), units = "hours") - as.difftime(1:3, units = "days")
#-- header-recycled-date
as.Date(0:1) + as.difftime(1:3, units = "days")
#-- header-recycled-compare
as.difftime(c(12, 36), units = "hours") < as.difftime(1:3, units = "days")
#-- date-minus-factor-refused
as.difftime(2, units = "days") * factor("a")
#-- complex-refused
as.difftime(2, units = "days") * 1i
#-- as-difftime-text-refused
as.difftime("1:30:00")
