# Rill corpus: sums, products and means next to the largest double, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_91.out.json (run.py --regen).
#-- v91-sum-past-largest
# (the exact sum is above the largest double M, which is the double nearest to it: R's extended total becomes Inf)
M <- .Machine$double.xmax; v <- c(M, 2^960); sum(v); sum(-v); sum(c(2^959, 2^950, M)); sum(c(M, 2^969)); sum(c(M / 2, M / 2, 2^960)); sum(abs(v)); tapply(v, c(1, 1), sum)
#-- v91-sum-largest
M <- .Machine$double.xmax; sum(c(M, 2^959)); sum(c(M, 1)); sum(c(M, 2^960, -2^960)); sum(c(M, M, -M)); sum(c(M, 2^970)); sum(c(M, M)); sum(c(-M, -M)); sum(c(M, M, -M, -M)); sum(M, 2^960); sum(M, M, -M); sum(M, 2^970)
#-- v91-prod-past-largest
# (5 times the double M / 5 is above M by less than half the distance to the next)
M <- .Machine$double.xmax; prod(c(5, M / 5)); prod(c(M / 5, 5)); prod(c(-5, M / 5))
#-- v91-prod-largest
M <- .Machine$double.xmax; prod(5, M / 5); 5 * (M / 5); prod(c(M, 1 + 2^-52)); prod(c(3, M / 3)); prod(c(M, 2, 0.5)); prod(M, 2, 0.5); prod(c(2^1023, 2, 0.5)); prod(c(-M, 2))
#-- v91-mean-largest-three
M <- .Machine$double.xmax; mean(c(M, M, M))
#-- v91-mean-largest
M <- .Machine$double.xmax; mean(c(M, 2^960)); mean(c(M, M)); mean(c(M, M, -M)); mean(c(-M, -2^959)); mean(c(M, M, -M, -M))
#-- v91-cumsum-largest
M <- .Machine$double.xmax; cumsum(c(M, 2^960)); cumsum(c(M, 2^970)); cumsum(c(M, M, -M)); cumprod(c(2^1023, 2, 0.5)); cumprod(c(5, M / 5))
#-- v91-row-sums-largest
M <- .Machine$double.xmax; m <- matrix(c(M, 2^960), 1); rowSums(m); rowMeans(m); colSums(t(m)); colMeans(t(m)); rowSums(cbind(m, 2^970)); colSums(cbind(c(M, M), c(M, -M))); rowsum(c(M, 2^960), c(1, 1))
