# exp() just past the largest double's logarithm, 709.7827..., is Inf (#8364).
#-- exp-edge-1
exp(709.79)
#-- exp-edge-2
exp(c(709.7, 709.75, 709.78, 709.782712893384, 709.7827128933841, 709.79, 709.7999, 709.8, 710, 1e308, Inf, -Inf, NA, -746, -745))
#-- exp-edge-3
exp(c(a = 709.79, b = 1)); exp(matrix(c(709.79, 1), 1)); d <- data.frame(x = c(709.79, 1)); exp(d$x); sapply(c(1, 709.79), exp)
#-- exp-edge-4
exp(709.79+0i); exp(709.79+1i); exp(complex(real = 709.79, imaginary = 0.5))
#-- exp-edge-5
expm1(709.79); expm1(c(709.75, 710)); 1/(1 + exp(-709.79)); 10^308.3; 2^1023.99999
#-- exp-edge-6
dexp(-1, 1); dexp(0, 1e308); pexp(1e308, 1e308); dnorm(0, 0, 1e-308); dnorm(0, sd = 1e-310); dpois(0, 1e-320); ppois(800, 709.79); dbinom(1, 2, 0.5)
#-- exp-edge-7
dbinom(1000, 2000, 0.5); dpois(170, 709.79); dpois(1000, 709.79); ppois(3, 709.79, lower.tail = FALSE); qexp(1 - 1e-16)
