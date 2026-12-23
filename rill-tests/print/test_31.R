# Rill corpus: print, an NaN imaginary part among named complex numbers.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- complex-nan-named
c(a = 1 + 1.25i, b = complex(real = NaN, imaginary = NaN))
c(a = 1234.25 + 1000.25i, b = complex(real = 1, imaginary = NaN), c = 2i, longer.name = NA)
