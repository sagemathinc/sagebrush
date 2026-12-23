# Factors holding NA as a level (exclude = NULL): printing, levels, codes, is.na, str, summary, table, `[`, assignment,
# dropping levels, extremes, data frames and model matrices (R 4.5.3).
#-- nalev-print
factor(c("b", NA, "a", NA, "b"), exclude = NULL); factor(c("lo", NA, "hi"), levels = c("lo", NA, "hi"), exclude = NULL, ordered = TRUE)
factor(c(p = 1, q = NA, r = 3), exclude = NULL); factor(c("NA", NA, "x"), exclude = NULL); factor(NA, exclude = NULL)
factor(character(0), levels = NA, exclude = NULL); factor(rep(c("alpha", NA, "gamma"), 14), exclude = NULL)
factor(c(1, 2), labels = c("x", NA)); factor(c("a", "q", NA), levels = c(NA, "a"), exclude = NULL)
#-- nalev-levels-codes
f <- factor(c("b", NA, "a", "zz"), levels = c("a", NA, "b"), exclude = NULL)
levels(f); nlevels(f); as.integer(f); is.na(f); is.na(levels(f)); as.character(f); is.na(as.character(f)); as.vector(f); length(f)
levels(f)[f]; for (e in f) print(e); paste(f); f %in% NA; match(NA, f); match(f, levels(f)); duplicated(f); unique(f); sort(f); order(f); rev(f); rep(f, 2)
#-- nalev-str-summary
f <- factor(c("b", NA, "a", "zz"), levels = c("a", NA, "b"), exclude = NULL)
str(f); summary(f); is.na(names(summary(f))); summary(f, maxsum = 2); str(data.frame(f = f)); summary(data.frame(f = f, n = 1:4))
summary(data.frame(f = factor(c("NA", NA, "NA"), exclude = NULL)))
#-- nalev-table
f <- factor(c("b", NA, "a", "zz"), levels = c("a", NA, "b"), exclude = NULL); g <- factor(c("b", NA, NA), exclude = NULL)
table(f); table(f, useNA = "ifany"); table(f, useNA = "always"); table(f, useNA = "no"); table(f, exclude = NULL)
table(g); table(g, g); table(g, 1:3, useNA = "always"); names(table(g)); prop.table(table(g)); table(factor("a", levels = c("a", NA), exclude = NULL))
#-- nalev-table-text-nan
table(c("NaN", "a", NA)); table(c("NaN", "a", NA), useNA = "ifany"); table(c("NaN", "a"), exclude = NA); table(c("NaN", "a"), c("x", "NaN")); table(factor(c("NaN", "a")))
#-- nalev-refactor
f <- factor(c("a", "q", NA), levels = c(NA, "a"), exclude = NULL)
q <- function(g) { print(g); print(as.integer(g)) }
q(factor(f)); q(factor(f, exclude = NULL)); q(factor(f[1:2], exclude = NULL)); q(factor(f, exclude = "a")); q(factor(f, labels = "L", exclude = NULL))
q(droplevels(f)); q(droplevels(f[2])); q(f[1, drop = TRUE]); q(f[2, drop = TRUE]); q(f[c(3, NA)]); q(f[is.na(f)]); q(ordered(f, exclude = NULL))
#-- nalev-assign
q <- function(g) { print(g); print(as.integer(g)) }
f <- factor(c("b", NA, "a"), exclude = NULL)
g <- f; g[1] <- NA; q(g); g <- f; g[[3]] <- NA; q(g); g <- f; g[2] <- "a"; q(g); g <- f; g[5] <- "b"; q(g); g <- f; g[1] <- f[2]; q(g)
#-- nalev-extremes
o <- factor(c("lo", NA, "hi"), levels = c("lo", NA, "hi"), exclude = NULL, ordered = TRUE)
q <- function(g) { print(g); print(as.integer(g)) }
q(max(o)); q(min(o)); q(range(o)); q(max(o[1:2])); q(range(o[1:2], na.rm = TRUE)); q(min(o[2]))
#-- nalev-frames-models
f <- factor(c("b", NA, "a", NA), exclude = NULL); d <- data.frame(f = f, n = 1:4)
d; d[order(d$f), ]; subset(d, is.na(f)); aggregate(n ~ f, data = d, FUN = sum); aggregate(d$n, by = list(g = f), FUN = sum)
model.matrix(~ f); model.matrix(~ f - 1)
#-- nalev-verbs
f <- factor(c("b", NA, "a", NA), exclude = NULL); o <- factor(c("b", NA, "a"), levels = c(NA, "b", "a"), exclude = NULL, ordered = TRUE)
sort(f); sort(f, decreasing = TRUE); order(f); order(f, decreasing = TRUE); rev(f); rep(f, 2); rep(o, each = 2)
head(f, 2); tail(f, 1); unique(f); duplicated(f); match(NA, f); match(f, c("b", NA)); f %in% NA; paste(f, "k")
table(f); table(o, useNA = "always"); summary(f); str(o); seq_along(f); identical(f, factor(f, exclude = NULL))
#-- nalev-text-numbers
f <- factor(c("b", NA, "a", NA), exclude = NULL); t <- function(e) tryCatch(print(e), error = function(e) cat("error\n"))
as.numeric(f); as.double(f); is.numeric(f); is.character(f); is.vector(f); is.list(f); inherits(f, "factor"); dim(f); is.finite(f)
toupper(f); tolower(f); substr(f, 1, 1); paste0(f, 1); sprintf("%s|", f); format(f); cat(f, "\n"); tabulate(f); rank(f)
names(f) <- c("p", "q", "r", "s"); f; suppressWarnings(f + 1); t(nchar(f)); t(median(f)); suppressWarnings(mean(f)); t(f$a)
split(1:4, f, drop = TRUE); split(1:4, f)
#-- nalev-drop-order
q <- function(g) { print(levels(g)); print(as.integer(g)) }
f <- factor(c("a", "q", NA), levels = c(NA, "a"), exclude = NULL)
q(droplevels(f[1:2])); q(f[1:2, drop = TRUE]); q(droplevels(f)); q(f[2:3, drop = TRUE]); q(droplevels(f[c(1, 3)]))
o <- ordered(c("a", "q"), levels = c(NA, "a"), exclude = NULL)
max(droplevels(o)); max(o); range(o[1:2, drop = TRUE])
#-- nalev-droplevels-exclude
q <- function(g) { print(levels(g)); print(as.integer(g)) }
droplevels(factor(c("a", NA, "b")), exclude = "a"); droplevels(factor(c(1, 2, 3, 2), exclude = 2), exclude = "a")
q(droplevels(factor(c("a", NA, "b")), exclude = "a")); q(droplevels(factor(c(x = NA, y = "b")), exclude = "none"))
q(droplevels(factor(c("a", "b")), exclude = "a")); q(droplevels(factor(c(NA, NA), levels = "a"), exclude = "a"))
q(droplevels(factor(c("a", NA, "b"), levels = c(NA, "b", "a"), exclude = NULL), exclude = "a"))
q(droplevels(ordered(c("a", NA, "b")), exclude = "b")); q(factor(c("a", NA, "b"))[1:2, drop = TRUE])
q(droplevels(factor(c("a", NA, "b"))))
droplevels(data.frame(f = factor(c("a", NA, "b")), n = 1:3), exclude = "a")$f
#-- nalev-droplevels-exclude-ordered
v <- c("low", "high", NA)
for (f in list(ordered(v, levels = unique(v)), ordered(v, levels = unique(v), exclude = NULL), factor(v, levels = unique(v), exclude = NULL), factor(c("a", "b", NA)))) {
  g <- droplevels(f, exclude = c("high", "b"))
  print(levels(g)); print(as.integer(g)); print(is.na(g)); print(g)
}
o <- ordered(v, levels = unique(v))
max(droplevels(o, exclude = "high"), na.rm = TRUE); min(droplevels(o, exclude = "high"), na.rm = TRUE)
d <- droplevels(data.frame(o = o, f = factor(c("a", "b", NA)), n = 1:3), exclude = c("high", "b"))
levels(d$o); as.integer(d$o); levels(d$f); as.integer(d$f); max(d$o, na.rm = TRUE); d
