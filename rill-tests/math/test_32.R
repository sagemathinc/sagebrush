#-- zapsmall-logarithm-not-rounded-down
zapsmall(c(5, 1e-7, 3e-8))
#-- zapsmall-infinite-largest
zapsmall(c(12.345, -Inf, 0.4))
#-- zapsmall-data-frame-refused
zapsmall(data.frame(a = c(1, 1e-20)))
