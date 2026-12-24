#-- d2-names-nine-and-a-half
for (p in c(0.0949, 0.095, 0.0996, 0.09999, 0.1, 0.0095, 0.949, 0.95, 0.996)) cat(names(quantile(1:2, p, digits = 1)), "")
#-- d2-names-tie-default
names(quantile(1:2, c(0.99999994, 0.99999995, 0.99999996, 0.072037495)))
names(quantile(1:2, 0.999995, digits = 5)); names(quantile(1:2, 0.9999995, digits = 6))
#-- d2-names-power-15-16
names(quantile(1:2, 9.999999999999994e-08, digits = 14)); names(quantile(1:2, 9.999999999999994e-08, digits = 15))
for (d in 14:18) cat(names(quantile(1:2, 1e-7, digits = d)), "")
for (d in 14:18) cat(names(quantile(1:2, c(1e-3, 1e-5, 1e-8), digits = d)), "")
#-- d2-summary-frame-twelve
for (d in 11:14) print(summary(data.frame(x = 7.782719163855), digits = d))
#-- d2-type8-dates
tryCatch(print(quantile(as.Date("2024-01-01") + 0:20, 0.5, type = 8)), error = function(e, ...) cat("error:", conditionMessage(e), "\n"))
