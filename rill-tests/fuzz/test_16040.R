# Fuzz witness #16040 (R differential fuzzer, nightly run 1, 9 signatures, shrunk): a named complex vector pads NA to
# its column's width, names included, while other values keep the complex width (R 4.5.3).
#-- fuzz-16040-complex-na-named
z <- c(0i, NA_complex_)
z[c("x", "absent")] <- z
z
w <- NA_complex_
names(w) <- "a"
w
#-- fuzz-16040-complex-na-named-widths
z <- c(0i, NA_complex_); names(z) <- c("a", "b"); z
z <- c(0i, NA_complex_); names(z) <- c("a", "longname"); z
z <- c(12.5+3i, NA_complex_); names(z) <- c("a", "b"); z
z <- c(-1-1i, NA, 3+0i); names(z) <- c("p", "q", "r"); z
z <- c(NA_complex_, NA_complex_); names(z) <- c("a", "b"); z
z <- c(1e10+1i, NA); names(z) <- c("a", "b"); z
z <- c(0i, NA_complex_); names(z) <- c("", ""); z
z <- c(0i, NA_complex_); z
#-- fuzz-16040-complex-na-named-wrapped
z <- complex(real = 1:30, imaginary = 1); z[c(3, 17)] <- NA; names(z) <- paste0("nm", 1:30); z
#-- fuzz-16040-complex-na-named-cap
z <- c(0i, NA); names(z) <- c("a", paste(rep("n", 998), collapse = "")); z
z <- c(0i, NA); names(z) <- c("a", paste(rep("n", 1000), collapse = "")); z
z <- c(NA_complex_, 1+1i); names(z) <- c(paste(rep("m", 1500), collapse = ""), "b"); z
