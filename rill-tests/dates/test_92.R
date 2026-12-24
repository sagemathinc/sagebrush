# Two-digit years, time differences rounded to days, and calendar steps at the ends of an integer.
#-- short-year
as.Date(c("01/02/00", "01/02/67", "01/02/68", "01/02/69", "01/02/70", "01/02/99"), format = "%m/%d/%y")
#-- short-year-2
as.Date(c("68-1-1", "69-1-1"), "%y-%m-%d") - as.Date("2000-01-01")
#-- weeks
as.Date("2020-01-01") + as.difftime(c(1, 2, 0.5, -1), units = "weeks")
#-- hours
as.Date("2020-01-01") + as.difftime(c(24, 36, 12, 11.9, 12.1, -12), units = "hours")
#-- mins
as.Date("2020-01-01") - as.difftime(c(1440, 720, 719, 721, 2160), units = "mins")
#-- secs
as.Date("2020-01-01") + as.difftime(c(86400, 43200, 43199, 43201, 129600), units = "secs")
#-- weeks-half
as.Date("2020-01-01") + as.difftime(c(1/14, 0.0714, 0.0715, 3/14, 5/14), units = "weeks")
#-- step-1
d <- seq(as.Date("2020-01-31"), by = "715827882 quarters", length.out = 2); is.na(d)
#-- step-2
d <- seq(as.Date("2020-01-31"), by = "715827883 quarters", length.out = 2); is.na(d)
#-- step-3
d <- seq(as.Date("2020-01-31"), by = "2147483647 months", length.out = 2); is.na(d)
#-- step-4
d <- seq(as.Date("2020-02-29"), by = "2147483646 months", length.out = 2); is.na(d)
#-- step-6
d <- seq(as.Date("2020-02-29"), by = "2147483528 years", length.out = 2); is.na(d)
#-- step-7
d <- seq(as.Date("2020-02-29"), by = "-2147483647 years", length.out = 2); is.na(d)
#-- step-8
d <- seq(as.Date("2020-02-29"), by = "2147481627 years", length.out = 2); is.na(d); format(d, "%Y")
#-- step-9
d <- seq(as.Date("1890-02-28"), by = "-2147483637 years", length.out = 2); is.na(d)
#-- step-10
d <- seq(as.Date("1890-02-28"), by = "-2147483638 years", length.out = 2); is.na(d)
#-- step-11
d <- seq(as.Date("2020-02-29"), by = "2147483647 months", length.out = 2); is.na(d)
#-- step-12
d <- seq(as.Date("2020-02-29"), by = "2147481628 years", length.out = 2); is.na(d)
