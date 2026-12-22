# df$name <- value (R 4.5.3): a column replaced or added, recycled, removed by NULL; R's errors.
#-- dfset-new-column
df <- data.frame(x = 1:3)
df$y <- df$x^2
df
#-- dfset-replace-type
df <- data.frame(x = 1:3, y = c(1, 4, 9))
df$x <- c("a", "b", "c")
df
str(df)
#-- dfset-recycle-one
df <- data.frame(x = 1:3)
df$z <- 0
df$q <- TRUE
df
#-- dfset-recycle-multiple
d <- data.frame(a = 1:4)
d$b <- 1:2
d
str(d)
#-- dfset-remove
df <- data.frame(x = 1:3, y = 4:6, z = 7:9)
df$y <- NULL
df
names(df)
df$nothere <- NULL
names(df)
#-- dfset-factor
df <- data.frame(x = 1:3)
df$w <- factor(c("u", "v", "u"))
str(df)
df
#-- dfset-named-value
d <- data.frame(a = 1:4)
d$e <- c(x = 1, y = 2, z = 3, w = 4)
d
names(d$e)
#-- dfset-copy-on-modify
df <- data.frame(x = 1:3)
df2 <- df
df2$x <- 9L
df$x
df2$x
#-- dfset-nonsyntactic-name
d <- data.frame(a = 1:2)
d$`a b` <- 1
d
names(d)
d$"c" <- 2
names(d)
#-- dfset-row-names-kept
r <- data.frame(a = 1:2, row.names = c("p", "q"))
r$b <- 3:4
r
#-- dfset-exact-name
d <- data.frame(abc = 1:2)
d$ab <- 5:6
names(d)
#-- dfset-then-use
df <- data.frame(x = 1:3)
df$y <- df$x * 10
mean(df$y)
nrow(df)
ncol(df)
#-- dfset-wrong-rows
d <- data.frame(a = 1:3)
d$b <- 1:2
#-- dfset-zero-rows
d <- data.frame(a = 1:3)
d$b <- integer(0)
#-- dfset-too-many
d <- data.frame(a = 1:3)
d$b <- 1:4
#-- dfset-wrong-rows-shown
d <- data.frame(a = 1:3)
v <- c(1L, 3L)
d$b <- v
#-- dfset-wrong-rows-doubles
d <- data.frame(a = 1:3)
d$b <- c(1.5, 2)
#-- dfset-wrong-rows-strings
d <- data.frame(a = 1:3)
d$b <- c("x", "y")
#-- dfset-wrong-rows-descending
d <- data.frame(a = 1:3)
d$b <- 5:4
#-- dfset-zero-rows-empty-value
d <- data.frame(a = integer(0))
d$b <- integer(0)
d
names(d)
str(d)
#-- dfset-zero-rows-one-value
d <- data.frame(a = integer(0))
d$b <- 1L
