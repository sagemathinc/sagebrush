# Writes test/ld80-modulo-oracle.json: R's own %% and %/% (R 4.5.3, x86-64 Linux) on 20,000 pairs of doubles
# (a / b finite: the domain mod and intdiv take; R's other cases are the caller's) made by an exact formula that test/ld80.test.ts makes again bit for bit (powers of two, a few exact
# fractions, one correctly rounded division each), kept as the MD5 of the results' little-endian bytes,
# and a list of edge rows in hex. Rscript test/ld80_modulo_oracle.R > test/ld80-modulo-oracle.json
N <- 20000
i <- 0:(N - 1)
a <- ifelse(i %% 2 == 0, 1, -1) * (1 + ((i * 7919) %% 4096) / 4096) * 2^(((i * 31) %% 120) - 60)
# the quotient's binade: tiny (to 2^-940), the middle, the band around 2^53 to 2^66, and past 2^63
eq <- ifelse(i %% 3 == 0, 50 + (i %% 17), ((i * 37) %% 1100) - 940)
b <- ifelse((i %/% 2) %% 2 == 0, 1, -1) * a / (2^eq * (1 + ((i * 104729) %% 4096) / 4096))
q <- suppressWarnings(a %/% b); m <- suppressWarnings(a %% b)
f <- tempfile(); writeBin(as.vector(rbind(q, m)), f, size = 8, endian = "little")
h <- function(x) ifelse(x == 0 & 1 / x < 0, "-0x0p+0", sprintf("%a", x))
E <- list(c(-0, 2), c(0, -2), c(0.3, -2), c(-0.3, 2), c(0.3, 2), c(-0.3, -2), c(6, 3), c(-6, 3), c(1e-300, -1e300),
  c(-0, 1e300), c(-0, 2^70), c(3, 2^70), c(-3, 2^70), c(0, -2^70), c(24, -0x1.7c754fc3ed935p-571),
  c(0x1.2749ba5e353f8p+5, -0x1.4a8f574d5cc8ap-49), c(2^63 * 3, 3), c(2^63 * 3 * (1 + 2^-52), 3),
  c(5e-324, -1), c(7, 2^63 + 2^11), c(-7, 2^63 + 2^11), c(5.5, -0.25))
cat('{"n": ', N, ', "md5": "', unname(tools::md5sum(f)), '",\n "rows": [\n', sep = "")
for (k in seq_along(E)) { x <- E[[k]][1]; y <- E[[k]][2]
  cat(sprintf('  ["%s","%s","%s","%s"]%s\n', h(x), h(y), h(suppressWarnings(x %/% y)), h(suppressWarnings(x %% y)), if (k < length(E)) "," else "")) }
cat(" ]}\n")
