# Rill corpus: math, zapsmall() of nothing.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- zapsmall-empty
zapsmall(NULL); zapsmall(character(0)); zapsmall(list()); zapsmall(NULL, 3)
