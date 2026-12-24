# Rill corpus: cor(), cov() and var() of a matrix or data frame with missing values, use = "complete.obs" or
# "na.or.complete": the rows without a missing value (R's help page of cor, Details), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_22.out.json (run.py --regen).
#-- complete-rows
m <- cbind(a = c(1, 2, 4, NA, 7), b = c(NA, 1, 5, 2, 3), c = c(3, 9, 1, 2, 2)); rownames(m) <- letters[1:5]
cor(m, use = "complete.obs"); cov(m, use = "na.or.complete"); cor(as.data.frame(m), use = "complete.obs"); all.equal(cor(m, use = "c"), cor(m[c(2, 3, 5), ]))
#-- complete-rows-var
m <- cbind(a = c(1, NaN, 4, 7), b = c(2L, 1L, 5L, NA)); var(m, na.rm = TRUE); var(as.data.frame(m), use = "complete.obs"); var(rbind(m, 1:2), na.rm = TRUE)
#-- complete-rows-airquality
cor(airquality[1:4], use = "complete.obs"); cov(airquality[, c("Ozone", "Wind")], use = "na.or.complete"); var(airquality[1:2], na.rm = TRUE)
#-- complete-rows-one-left
m <- cbind(a = c(1, NA, 4), b = c(2, 1, NA)); cor(m, use = "complete.obs"); cov(as.data.frame(m), use = "na.or.complete"); cor(m[2:3, ], use = "na.or.complete")
#-- complete-rows-none-left
cov(cbind(a = c(1, NA), b = c(NA, 1)), use = "complete.obs")
#-- complete-rows-constant
m <- cbind(a = c(1, NA, 1), b = c(2, 1, 9), c = c(5, 5, 6)); cor(m[, 2:3], use = "complete.obs"); cor(m, use = "complete.obs"); cov(m, use = "complete.obs")
#-- complete-rows-infinite
cor(cbind(c(1, NA, 3, 4), c(3, Inf, 3, 8)), use = "complete.obs"); cor(cbind(c(1, NA, Inf, 4), c(3, 1, 3, 8), c(3, 5, 6, 9)), use = "complete.obs")
#-- complete-rows-logical
cor(cbind(x = c(TRUE, NA, FALSE), y = c(TRUE, FALSE, FALSE)), use = "complete.obs"); cor(data.frame(x = c(TRUE, NA, FALSE, TRUE), y = c(4, 5, 5, 6)), use = "na.or.complete")
