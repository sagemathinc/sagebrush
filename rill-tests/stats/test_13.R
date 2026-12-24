# Rill corpus: the numbers of cor(), cov(), var() and sd(), against R 4.5.3: Rill's are the doubles nearest to the exact
# values, sd() the root of var() (lib/_rill/stats.py, "the numbers of var, sd, cov and cor"); the cases where R's aren't
# are in KNOWN.json.
# Each case runs in a fresh R session; its recorded output is test_13.out.json (run.py --regen).
#-- cor-proportional
x <- c(1, 2, 4, 8); cor(x, x) == 1; cor(x, -x) == -1; cor(x, 2 * x) == 1; cor(x, 3 * x + 1) == 1; cor(cbind(x, -x, x / 7))
cor(mtcars$mpg, mtcars$mpg * 2); cor(mtcars$mpg, -mtcars$mpg); all(diag(cor(mtcars)) == 1)
#-- cor-cov-var-sd-plain
x <- c(2, 4, 4, 4, 5, 5, 7, 9); y <- c(1, 3, 2, 5, 4, 6, 8, 7); var(x); sd(x); cov(x, y); cor(x, y); cor(x, y, use = "pairwise")
var(mtcars$mpg); sd(mtcars$hp); cov(mtcars$mpg, mtcars$wt); cor(mtcars$mpg, mtcars$wt, method = "spearman"); cor(mtcars$mpg, mtcars$wt, method = "kendall")
#-- cor-constant-and-infinite
x <- c(Inf, 1, 2); var(x); sd(x); cov(x, 1:3); cor(x, 1:3); cor(cbind(x, 1:3)); cor(c(0.1, 0.1, 0.1), x)
#-- cor-constant-pairwise
cor(c(0.1, 0.1, 0.1), 1:3, use = "pairwise"); var(c(0.1, 0.1, 0.1)); sd(c(0.1, 0.1, 0.1))
#-- cor-matrix-no-rows-one-row
cor(matrix(numeric(0), 0, 2)); cov(matrix(numeric(0), 0, 2)); cor(matrix(1, 1, 2, dimnames = list(NULL, c("a", "b"))), use = "complete.obs")
#-- cor-largest-double
x <- c(5, 0x1.fffffffffffffp+1023, 0x1.fffffffffffffp+1023); cov(x, x); cov(x, 1:3); cor(x, 1:3)
#-- cor-itself
sapply(2:40, function(n) { x <- sqrt(1:n); cor(x, x) == 1 })
#-- cor-large-mean
x <- 1e16 + c(0, 2, 2); sprintf("%.17g", c(cor(x, 1:3), cor(x, 1:3, use = "pairwise"), cov(x, x), cov(x, x, use = "pairwise"), var(x), sd(x)))
#-- cor-tiny-and-huge
x <- c(1e-200, 3e-200, 2e-200); y <- c(1e200, 2e200, 4e200); cor(x, x); cor(y, y); cor(x, y); sd(x); sd(y); cor(cbind(x, y))
cor(c(0, 4.9406564584124654e-324), c(1, 2))
#-- cor-largest-and-least-together
x <- c(1e308, 4.9406564584124654e-324, 1, 2); y <- c(3, 1, 2, 5); cor(x, y); cor(x, x); cov(x, y); var(x); sd(x); cor(cbind(x, y))
#-- sd-root-of-var
all(sapply(iris[1:4], sd) == sqrt(sapply(iris[1:4], var))); all(sapply(mtcars, sd) == sqrt(sapply(mtcars, var)))
all(sapply(3:60, function(n) { x <- (1:n * 37) %% 101 / 10; sd(x) == sqrt(var(x)) })); sapply(iris[1:4], sd)
