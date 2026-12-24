#-- quant-11
# (the smallest k is 2^53 + 1, which rounds to 2^53, then 2^53 + 2)
sprintf("%.17g", c(qpois(0.989155331390253, 9007199472623452, lower.tail = FALSE), qpois(0.2924250313467272, 9007199306589622), qpois(0.2924250349675362, 9007199306589622)))
#-- quant-12
sprintf("%.17g", qbinom(c(0.9862777717355096, 0.9862777712128447), 18014398805450516, 0.5, lower.tail = FALSE))
