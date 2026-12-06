# Rill corpus: the first hour of R (design/rill.md section 15). What a newcomer types in an introductory course's
# first hour, one case per item, recorded from R 4.5.3 (test_1.out.json, run.py --regen). Item 0 is the webR demo
# script; items 1-99 follow the list's order. Not in SCOPE.json: rill-tests/coverage.py reports the parses / runs /
# exact tiers that every Rill PR body quotes.
#-- fh-000-webr-demo
head(mtcars)
summary(mtcars)
plot(mtcars$wt, mtcars$mpg, xlab="Weight (1000 lbs)", ylab="Miles per Gallon", main="Fuel Efficiency vs Vehicle Weight", pch=19)
trend <- lm(mpg ~ wt, data=mtcars)
abline(trend, col="red", lwd=2)
cor(mtcars$mpg, mtcars$wt)
model <- lm(mpg ~ wt + hp + cyl, data=mtcars)
summary(model)
#-- fh-001-arithmetic
1 + 2
7 / 2
7 %/% 2
7 %% 2
2^10
#-- fh-002-precedence
2 + 3 * 4
(2 + 3) * 4
-2^2
#-- fh-003-assign
x <- 5
x
y = 3
x * y
#-- fh-004-print-and-cat
x <- 3.14159
print(x)
cat("x is", x, "\n")
#-- fh-005-math-functions
sqrt(16)
exp(1)
log(100)
log10(1000)
log(8, base = 2)
abs(-3)
#-- fh-006-rounding
round(3.14159, 2)
signif(123456, 2)
floor(2.7)
ceiling(2.1)
trunc(-2.7)
#-- fh-007-c-vector
v <- c(3, 1, 4, 1, 5, 9)
v
length(v)
#-- fh-008-vector-arithmetic
v <- c(1, 2, 3)
v * 2
v + c(10, 20, 30)
v^2
#-- fh-009-sum-mean
v <- c(3, 1, 4, 1, 5, 9)
sum(v)
mean(v)
median(v)
#-- fh-010-min-max-range
v <- c(3, 1, 4, 1, 5, 9)
min(v)
max(v)
range(v)
#-- fh-011-sd-var
v <- c(2, 4, 4, 4, 5, 5, 7, 9)
sd(v)
var(v)
#-- fh-012-summary-vector
summary(c(3, 1, 4, 1, 5, 9, 2, 6))
#-- fh-013-quantile
quantile(c(3, 1, 4, 1, 5, 9, 2, 6))
#-- fh-014-colon-seq
1:10
10:1
seq(0, 1, by = 0.25)
seq(1, 10, length.out = 4)
#-- fh-015-rep
rep(1, 5)
rep(c(1, 2), times = 3)
rep(c(1, 2), each = 2)
#-- fh-016-index-positive
v <- c(10, 20, 30, 40, 50)
v[2]
v[c(1, 3)]
v[2:4]
#-- fh-017-index-negative
v <- c(10, 20, 30, 40, 50)
v[-1]
v[-c(1, 2)]
#-- fh-018-index-logical
v <- c(10, 20, 30, 40, 50)
v[v > 25]
v > 25
which(v > 25)
#-- fh-019-assign-into
v <- c(10, 20, 30)
v[2] <- 99
v
v[5] <- 1
v
#-- fh-020-names
v <- c(a = 1, b = 2, c = 3)
v
names(v)
v["b"]
#-- fh-021-sort-order
v <- c(3, 1, 4, 1, 5)
sort(v)
sort(v, decreasing = TRUE)
order(v)
rev(v)
#-- fh-022-unique-table
v <- c("a", "b", "a", "c", "a")
unique(v)
table(v)
#-- fh-023-cumulative
cumsum(1:5)
cumprod(1:5)
diff(c(1, 4, 9, 16))
#-- fh-024-logical-ops
TRUE & FALSE
TRUE | FALSE
!TRUE
c(TRUE, FALSE) & c(TRUE, TRUE)
#-- fh-025-comparison
3 == 3
3 != 4
"a" < "b"
#-- fh-026-any-all
v <- c(1, 5, 9)
any(v > 8)
all(v > 0)
sum(v > 2)
#-- fh-027-na
v <- c(1, NA, 3)
is.na(v)
mean(v)
mean(v, na.rm = TRUE)
#-- fh-028-types
class(1)
class(1L)
class("a")
class(TRUE)
typeof(1)
#-- fh-029-conversion
as.numeric("3.5")
as.character(42)
as.integer(3.9)
as.logical("TRUE")
#-- fh-030-strings
s <- "Hello, World"
nchar(s)
toupper(s)
tolower(s)
substr(s, 1, 5)
#-- fh-031-paste
paste("a", "b")
paste0("x", 1:3)
paste("a", "b", sep = "-")
paste(c("a", "b"), collapse = "+")
#-- fh-032-sprintf
sprintf("%.2f", pi)
sprintf("%d items", 5L)
sprintf("%5s|", "ab")
#-- fh-033-strsplit-grepl
strsplit("a,b,c", ",")
grepl("an", c("banana", "apple"))
sub("a", "A", "banana")
gsub("a", "A", "banana")
#-- fh-034-factor
f <- factor(c("low", "high", "low", "medium"))
f
levels(f)
table(f)
#-- fh-035-factor-levels
f <- factor(c("low", "high", "low"), levels = c("low", "medium", "high"))
f
as.integer(f)
nlevels(f)
#-- fh-036-list
l <- list(name = "Ann", age = 30, scores = c(90, 85))
l
l$name
l[["scores"]]
#-- fh-037-list-modify
l <- list(a = 1, b = "x")
l$c <- TRUE
names(l)
length(l)
str(l)
#-- fh-038-matrix
m <- matrix(1:6, nrow = 2)
m
dim(m)
t(m)
#-- fh-039-matrix-index
m <- matrix(1:6, nrow = 2)
m[1, ]
m[, 2]
m[2, 3]
#-- fh-040-matrix-arith
m <- matrix(1:4, nrow = 2)
m * 2
m + m
m %*% m
#-- fh-041-cbind-rbind
cbind(1:3, 4:6)
rbind(a = 1:2, b = 3:4)
#-- fh-042-solve-det
m <- matrix(c(2, 1, 1, 3), nrow = 2)
det(m)
solve(m)
#-- fh-043-apply
m <- matrix(1:6, nrow = 2)
apply(m, 1, sum)
apply(m, 2, mean)
rowSums(m)
colMeans(m)
#-- fh-044-data-frame
df <- data.frame(name = c("Ann", "Bob", "Cy"), age = c(28, 35, 42))
df
nrow(df)
ncol(df)
names(df)
#-- fh-045-df-columns
df <- data.frame(name = c("Ann", "Bob", "Cy"), age = c(28, 35, 42))
df$age
df[["name"]]
mean(df$age)
#-- fh-046-df-rows
df <- data.frame(name = c("Ann", "Bob", "Cy"), age = c(28, 35, 42))
df[2, ]
df[df$age > 30, ]
df[order(df$age, decreasing = TRUE), ]
#-- fh-047-df-new-column
df <- data.frame(x = 1:3)
df$y <- df$x^2
df
#-- fh-048-str-summary-df
df <- data.frame(x = c(1.5, 2.5, 3.5), g = factor(c("a", "b", "a")))
str(df)
summary(df)
#-- fh-049-head-tail
head(1:20)
tail(1:20, 3)
#-- fh-050-iris
head(iris)
dim(iris)
table(iris$Species)
#-- fh-051-mtcars-subset
mtcars[mtcars$cyl == 4, c("mpg", "hp")]
#-- fh-052-tapply-aggregate
tapply(mtcars$mpg, mtcars$cyl, mean)
aggregate(mpg ~ cyl, data = mtcars, FUN = mean)
#-- fh-053-with
with(mtcars, mean(mpg[am == 1]))
#-- fh-054-if-else
x <- 7
if (x > 5) {
  print("big")
} else {
  print("small")
}
#-- fh-055-ifelse
ifelse(c(1, 6, 3) > 2, "yes", "no")
#-- fh-056-for
for (i in 1:3) {
  print(i^2)
}
#-- fh-057-for-accumulate
total <- 0
for (v in c(2, 4, 6)) total <- total + v
total
#-- fh-058-while
i <- 1
while (i < 20) i <- i * 2
i
#-- fh-059-function
square <- function(x) x^2
square(4)
square(1:3)
#-- fh-060-function-defaults
greet <- function(name, greeting = "Hello") paste(greeting, name)
greet("Ann")
greet("Bob", greeting = "Hi")
#-- fh-061-function-return
f <- function(x) {
  if (x < 0) return("negative")
  "non-negative"
}
f(-1)
f(2)
#-- fh-062-sapply-lapply
sapply(1:4, function(i) i * 10)
lapply(1:2, function(i) i + 0.5)
#-- fh-063-vapply-map
vapply(c(1, 4, 9), sqrt, numeric(1))
Map(function(a, b) a + b, 1:2, 3:4)
#-- fh-064-switch
f <- function(x) switch(x, a = "apple", b = "banana", "other")
f("a")
f("z")
#-- fh-065-seq-along
v <- c("x", "y", "z")
for (i in seq_along(v)) cat(i, v[i], "\n")
#-- fh-066-repeat-break
i <- 0
repeat {
  i <- i + 1
  if (i >= 3) break
}
i
#-- fh-067-stop-trycatch
r <- tryCatch(stop("boom"), error = function(e) conditionMessage(e))
r
#-- fh-068-warning
as.integer("x")
#-- fh-069-error
log(-1)
sqrt("a")
#-- fh-070-set-seed-runif
set.seed(42)
runif(3)
#-- fh-071-rnorm-sample
set.seed(1)
rnorm(3)
sample(1:10, 3)
#-- fh-072-distributions
dnorm(0)
pnorm(1.96)
qnorm(0.975)
pbinom(3, 10, 0.5)
dpois(2, 3)
#-- fh-073-t-test
t.test(mtcars$mpg[mtcars$am == 0], mtcars$mpg[mtcars$am == 1])
#-- fh-074-cor-cov
cor(mtcars$mpg, mtcars$hp)
cov(1:5, c(2, 4, 6, 8, 10))
#-- fh-075-lm-simple
fit <- lm(mpg ~ wt, data = mtcars)
fit
coef(fit)
#-- fh-076-lm-summary
fit <- lm(mpg ~ am, data = mtcars)
summary(fit)
#-- fh-077-predict
fit <- lm(mpg ~ wt, data = mtcars)
predict(fit, newdata = data.frame(wt = c(2.5, 3.5)))
#-- fh-078-residuals
fit <- lm(dist ~ speed, data = cars)
head(residuals(fit))
head(fitted(fit))
#-- fh-079-anova
fit <- lm(weight ~ group, data = PlantGrowth)
anova(fit)
#-- fh-080-chisq
chisq.test(table(mtcars$cyl, mtcars$am))
#-- fh-081-cut
cut(c(1, 5, 9), breaks = c(0, 3, 6, 10))
#-- fh-082-round-trip-numbers
1/3
100000
1e-5
123456789
0.1 + 0.2 == 0.3
isTRUE(all.equal(0.1 + 0.2, 0.3))
#-- fh-083-integer-overflow-big
.Machine$integer.max
2147483647L + 1L
#-- fh-084-special-values
1/0
-1/0
0/0
is.nan(0/0)
#-- fh-085-ls-rm
x <- 1; y <- 2
ls()
rm(x)
exists("x")
#-- fh-086-nchar-rev-string
paste(rev(strsplit("hello", "")[[1]]), collapse = "")
#-- fh-087-which-max
v <- c(3, 9, 2)
which.max(v)
which.min(v)
#-- fh-088-percent-in
3 %in% c(1, 2, 3)
match(c("b", "z"), c("a", "b"))
#-- fh-089-seq-len-numeric
seq_len(4)
numeric(3)
character(2)
logical(2)
#-- fh-090-matrix-dimnames
m <- matrix(1:4, 2, dimnames = list(c("r1", "r2"), c("c1", "c2")))
m
m["r2", "c1"]
#-- fh-091-outer
outer(1:3, 1:3)
#-- fh-092-do-call
do.call(sum, list(1, 2, 3))
#-- fh-093-mapply
mapply(rep, 1:3, 3:1)
#-- fh-094-format
format(3.14159, nsmall = 2)
format(1234567.891, big.mark = ",")
format(TRUE)
#-- fh-095-round-print-digits
print(pi, digits = 3)
options(digits = 4)
pi
#-- fh-096-dates
d <- as.Date("2024-03-15")
d
d + 30
format(d, "%d/%m/%Y")
#-- fh-097-read-csv-text
df <- read.csv(text = "a,b\n1,x\n2,y")
df
str(df)
#-- fh-098-table-two-way
table(mtcars$cyl, mtcars$gear)
#-- fh-099-boxplot-hist
hist(mtcars$mpg)$counts
boxplot(mpg ~ cyl, data = mtcars)$stats
