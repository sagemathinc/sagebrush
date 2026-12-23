# Rill corpus: dates, time differences and Dates in other functions: data frames, lists, matrices, str() and summary().
# Each case runs in a fresh R session; its recorded output is test_62.out.json (run.py --regen).
#-- running-totals
t <- as.Date(c("2024-01-05", "2024-01-20", "2024-03-01")) - as.Date("2024-01-01"); mean(t) / 7; x <- 1:2; x <- x + max(t); x
r <- c(); r <- c(r, max(t)); r <- c(r, max(t)); r; c(a = mean(t), b = max(t)); max(t) - min(t); min(t) + 0.5; if (max(t) * 2 > 100) "long" else "short"
#-- median-quantile
t <- as.difftime(c(1, 5, 9, 20), units = "days"); median(t); quantile(t); quantile(t, 0.9); quantile(t, c(0.1, 0.5), names = FALSE); sd(t); var(t); median(c(t, NA_real_)); median(as.Date(c(0, 10)))
#-- summary
t <- as.difftime(c(1, 5, 9), units = "days"); summary(t); summary(t[1]); summary(t / 7); summary(c(t, NA_real_)); class(summary(t)); s <- summary(t); s[["Mean"]]; s[4]; names(s)
#-- summary-dates
summary(as.Date(c("2024-01-01", "2024-01-11", "2024-02-01"))); class(summary(as.Date(0:4)))
#-- str
t <- as.difftime(c(1, 5, 9), units = "days"); str(t); str(t[1]); str(t / 7); str(as.difftime(1:20, units = "secs")); str(list(a = t[1], b = t)); str(as.difftime(c(1, NA), units = "mins"))
#-- str-five
str(as.difftime(1:4, units = "secs")); str(as.difftime(1:5, units = "secs")); str(as.difftime(c(1e10, 1e-10, 1e5, 123456.789), units = "secs"))
#-- list-print
t <- as.difftime(c(1, 5), units = "days"); list(mean(t)); list(a = t, b = list(as.Date(c(x = 0))), 3)
#-- as-vector
t <- as.difftime(c(a = 1.5, b = 5), units = "days"); as.vector(t); as.vector(t, "character"); as.vector(as.Date(c(a = 1, b = 5))); as.vector(as.Date(1), "character"); as.vector(t, "integer")
#-- as-list
as.list(as.difftime(c(a = 12, b = 36), units = "hours")); as.list(as.Date(0:1))
#-- apply-over
t <- as.difftime(c(a = 1.5, b = 5), units = "days"); sapply(t, function(x) x * 2); sapply(t, class); lapply(t, function(x) x * 2); vapply(t, function(x) x + 1, 0); sapply(as.Date(0:1), class); lapply(as.Date(0:1), function(x) x + 1)
#-- matrix-bind
t <- as.difftime(c(1, 5, 9), units = "days"); matrix(mean(t), 1); matrix(t, 3); rbind(mean(t), max(t)); rbind(a = min(t), b = max(t)); cbind(t, 1:3); cbind(1:2, as.Date(0:1)); matrix(as.Date(0:3), 2)
#-- outer
t <- as.difftime(c(a = 1.5, b = 5), units = "days"); outer(1:2, mean(as.Date(0:4))); 1:2 %o% mean(as.Date(0:4)); outer(t, 1:2); outer(as.Date(0:1), t)
#-- factor-table
t <- as.difftime(c(1, 5, 5, 1 / 3), units = "days"); factor(max(t)); factor(t); table(max(t)); table(t); table(t, t > 1); levels(factor(t, labels = c("a", "b", "c")))
#-- seq-to-difftime
t <- as.difftime(c(1, 5, 3), units = "days"); seq(0, max(t)); seq(max(t), 0); seq(0, max(t), length.out = 3); seq(max(t)); typeof(seq(0, max(t))); seq(0.5, max(t)); 1:max(t)
#-- frame
t <- as.difftime(c(1, 5, 9), units = "days"); data.frame(m = mean(t)); data.frame(k = 1:3, t = t / 2, d = as.Date(0:2)); data.frame(t = c(a = 1, b = 2) * t[1]); data.frame(as.Date(0:1))
#-- frame-assign
df <- data.frame(g = 1:3); t <- as.difftime(c(1, NA, 1000), units = "mins"); df$m <- mean(t, na.rm = TRUE); df; df$t <- t * 1.5; df; df[["d"]] <- as.Date(c(a = 1, b = 2, c = 3)); df; names(df$d)
df$t <- df$t * 2; df$t; df$m <- NULL; df; df$t[2] <- 7; df$t; units(df$t) <- "hours"; df
#-- frame-use
df <- data.frame(k = c(2, 1, 3), t = as.difftime(c(1.5, 3, 4.5), units = "days"), d = as.Date(5:7)); mean(df$t); max(df$t) * 2; df[df$t > 2, ]; df[order(-df$t), ]; df[2, "t"]; df$d - df$d[1]; df$k * df$t
df[df$d > as.Date(5), "d"]; head(df, 1); tail(df, 2); df[c("t", "d")]; with(df, d + t); df[["t"]][2]; subset(df, t > 2); df$t[2] + df$d[2]
#-- frame-recycled
df <- data.frame(k = 1:4); df$t <- as.difftime(1:2, units = "days"); df; data.frame(a = as.Date(1), b = 1:2)
#-- frame-not-recycled
data.frame(a = 1:2, b = as.difftime(1, units = "days"))
