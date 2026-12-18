# R 4.5.3's deterministic results at inputs where the mathematical reference differs.
# These are compatibility witnesses, not claims of correctly rounded mathematics.
# Each result is recorded only by the black-box oracle runner.

#-- r-matched-dexp-10
options(digits = 17)
dexp(1.1049841243078112e-297, 6.696928794914171e+299, log = FALSE)

#-- r-matched-dnorm-9
options(digits = 17)
dnorm(4.732208744667099e-270, 0.0, 1.1830521861667747e-271, log = FALSE)

#-- r-matched-punif-46
options(digits = 17)
punif(0.9999999999999999, -1.0, 1.0, lower.tail = TRUE, log.p = TRUE)

#-- r-matched-punif-48
options(digits = 17)
punif(5.357543035931336e+300, -1.0715086071862673e+301, 5.357543035931337e+300, lower.tail = TRUE, log.p = TRUE)

#-- r-matched-punif-49
options(digits = 17)
punif(-1.0000000000000002, -5.0, -1.0, lower.tail = TRUE, log.p = TRUE)

#-- r-matched-punif-110
options(digits = 17)
punif(-0.9999999999999999, -1.0, 1.0, lower.tail = FALSE, log.p = TRUE)

#-- r-matched-punif-112
options(digits = 17)
punif(-1.0715086071862672e+301, -1.0715086071862673e+301, 5.357543035931337e+300, lower.tail = FALSE, log.p = TRUE)

#-- r-matched-qexp-35
options(digits = 17)
qexp(-1000.0, 1.4932217896051502e-300, lower.tail = TRUE, log.p = TRUE)

#-- r-matched-qpois-10
options(digits = 17)
qpois(0.9999999999999999, 1024.0, lower.tail = TRUE, log.p = FALSE)

#-- r-matched-qpois-78
options(digits = 17)
qpois(0.9999999999999999, 1024.0, lower.tail = FALSE, log.p = FALSE)
