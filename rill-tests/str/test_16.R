# Rill corpus: formatC()'s positional arguments: digits comes before width.
# Each case runs in a fresh R session; its recorded output is test_16.out.json (run.py --regen).
#-- formatC-digits-second
formatC(3.14159, 8)
formatC(c(1, 10, 100), 5)
formatC(42L, 8)
formatC("a", 5)
#-- formatC-width-third
formatC(3.14159, 3, 10)
formatC(3.14159, 10, 3)
formatC(3.14159, 8, 12, "f")
formatC(3.14159, 3, 12, "e", "-")
#-- formatC-positional-and-named
formatC(3.14159, 3, format = "f")
formatC(5, 3, flag = "0")
formatC(3.14159, width = 10, 3)
formatC(3.14159, digits = 3, 10)
formatC(3.14159, width = 10)
#-- formatC-in-a-call
sapply(c(1.5, 22.75), formatC, 3)
f <- function(x, ...) formatC(x, ...); f(2/3, 4)
