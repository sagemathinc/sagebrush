#-- transform-recycles-in-turn
transform(data.frame(a = 1:4, b = letters[1:4]), a = c(10, 20))
#-- transform-is-visible
d <- data.frame(a = 1:2); transform(d, a = invisible(5))
#-- with-an-element-named-like-syntax
with(list(`(` = function(x) 99), (1))
#-- with-as-a-callback-in-a-model-frame
v <- 10; d <- data.frame(y = c(1, 3), v = 1:2); fr <- list(list(a = 1), list(a = 2))
model.frame(y ~ sapply(fr, with, a + v), data = d)[[2]]
#-- with-warning-inside-an-argument
mean(with(list(a = "x"), as.integer(a)))
