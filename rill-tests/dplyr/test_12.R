# Rill corpus: functions named with their package, dplyr::mutate(d, ...) and stats::sd(x), whether or not the package is
# attached: base's, stats', utils' and dplyr's; what the verbs find when dplyr isn't attached; and the names messages show.
#-- qualified-base
stats::sd(1:5); base::paste("a", 1); utils::head(1:10, 2); base::sum(1, 2); base::`+`(1, 2); "stats"::"sd"(1:3); datasets::mtcars$mpg[1:2]; base::pi
f <- stats::sd; f(1:3); sapply(list(1:3, 4:6), stats::median); do.call(stats::sd, list(1:3)); Map(base::max, 1:2, 3:4); (stats::sd)(1:3); (function(f) f(2:4))(stats::median)
mean <- function(x) 9; base::mean(1:3); mean(1:3); sd <- function(x) "mine"; stats::sd(1:3); g <- function(sd) stats::sd(1:3); g(1); y <- list(f = stats::sd); y$f(1:3)
f <- function(x) base::missing(x); f(); f(1); f <- function(...) base::list(...); f(1, b = 2); base::ifelse(TRUE, 1, 2); base::switch("a", a = 5); base::quote(a + b); base::suppressWarnings(as.numeric("a"))
base::print(3); base::invisible(3); base::data.frame(a = 1); base::do.call(base::sum, list(1, 2)); base::Reduce(`+`, 1:3); stats::quantile(1:5); quote(dplyr::mutate(d))
#-- qualified-dplyr-not-attached
d <- data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, 1, 4))
dplyr::mutate(d, k = x * 2); dplyr::filter(d, x > 1); d |> dplyr::group_by(g) |> dplyr::summarise(m = mean(x)); dplyr::count(d, g) |> dplyr::rename(m = n)
dplyr::arrange(d, dplyr::desc(x)); dplyr::arrange(d, desc(x)); dplyr::select(d, dplyr::starts_with("x")); dplyr::select(d, where(is.numeric)); dplyr::select(d, dplyr::everything(), -g)
dplyr::mutate(d, across(x, ~ .x + 1)); dplyr::filter(d, if_any(c(x, y), ~ .x > 3)); dplyr::mutate(d, k = rowSums(pick(x, y))); dplyr::group_by(d, across(g)); dplyr::mutate(d, k = dplyr::row_number())
dplyr::summarise(dplyr::group_by(d, g), dplyr::across(c(x, y), list(m = base::mean, s = stats::sd))); dplyr::summarise(d, dplyr::n(), stats::sd(x)); dplyr::tibble(a = 1:2); tibble::tibble(a = 1:2)
search()[2]; exists("mutate"); suppressPackageStartupMessages(library(dplyr)); dplyr::filter(d, x > 2); filter(d, x > 2)
#-- qualified-dplyr-errors
d <- data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, 1, 4)); m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
m(dplyr::mutate(d, k = n())); m(dplyr::mutate(d, k = row_number())); m(dplyr::mutate(d, k = across(x, ~ .x + 1))); m(dplyr::arrange(d, across(x))); m(dplyr::filter(d, if_all(c(x, y), ~ .x > 1) & x > 2))
m(dplyr::arrange(d, dplyr::desc(nosuch))); m(dplyr::mutate(d, k = dplyr::if_else(x > 1, 1, "b"))); m(dplyr::mutate(d, k = dplyr::nth(x, "a"))); m(dplyr::mutate(d, k = stats::sd(nosuch))); m(dplyr::mutate(d, k = base::stop("boom")))
m(stats::mean(1)); m(utils::sd(1)); m(base::sd(1)); m(base::nosuch); m(stats::nosuch); m(nosuchpkg::f(1)); m(nosuchpkg::f)
#-- qualified-names-shown
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, 1, 4))
r <- dplyr::mutate(d, k = base::log(-1))
r <- dplyr::mutate(d, k = stats::median(as.numeric(g)))
r <- mutate(d, k = base::round(as.numeric(g)))
f <- function(v) base::log(v); r <- mutate(d, k = f(-1))
m <- mutate; r <- m(d, k = as.numeric(g))
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); i <- if_else; e(mutate(d, k = i(x > 1, 1, "a")))
arrange(d, dplyr::desc(as.numeric(g)))
#-- qualified-stop
base::stop("boom")
