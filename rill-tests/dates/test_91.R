# Dates and time differences held in a list, and that list used whole or put in a data frame.
#-- loop-list-used-whole
t <- as.Date("2024-03-01") - as.Date(c("2024-02-01", "2024-02-20"))
x <- NULL
for (i in 1:2) x[[i]] <- t[i]
x
paste(x)
x > 15
as.numeric(x)
unlist(x)
#-- list-of-dates-compared-and-pasted
x <- list(as.Date("2024-01-05"), as.Date("2024-02-10"))
x == as.Date("2024-01-05")
paste("on", x)
sapply(x, class)
is.na(x)
#-- list-beside-a-date-string
list("2024-01-05") == as.Date("2024-01-05")
#-- ifelse-with-a-list-of-durations
t <- as.Date("2024-03-01") - as.Date("2024-02-01")
ifelse(c(TRUE, FALSE), list(t, 2), 0)
#-- ifelse-null-branch
ifelse(c(TRUE, FALSE), NULL, 1)
#-- joined-from-null
r <- NULL
r <- c(r, as.Date("2024-01-05"), list(2))
r
#-- joined-onto-a-date
c(as.Date("2024-01-05"), list(2))
#-- logic-on-a-list-and-a-date
list(TRUE) & as.Date("2024-01-05")
#-- data-frame-of-a-duration-list
t <- as.Date("2024-03-01") - as.Date(c("2024-02-01", "2024-02-20"))
data.frame(v = list(a = max(t), b = min(t)))
#-- data-frame-column-by-double-bracket
d <- as.Date(c("2024-01-05", "2024-02-10"))
df <- data.frame(w = d)
df[["w"]][2] <- as.Date("2025-01-01")
df[["l"]] <- list(d[1], 3)
dim(df)
df$w
#-- data-frame-column-wrong-rows
df <- data.frame(k = 1:4)
df[["v"]] <- as.Date(c("2024-01-05", "2024-02-10", "2024-03-01"))
#-- date-element-from-a-duration
d <- as.Date(c("2024-01-05", "2024-02-10"))
d[1] <- d[2] - d[1]
#-- as-date-of-a-list
x <- list(as.Date("2024-01-05"))
as.Date(x)
