# Rill corpus: documented deviations where R 4.5.3's own numeric conversion is inexact and Rill stays correctly
# rounded (design/rill.md section 14). Each case is KNOWN with class r-inexact. Each case runs in a fresh R session;
# its recorded output is test_3.out.json (run.py --regen).
#-- decimal-literal-correctly-rounded
2.374371854141803e175 == 0x1.7fffffffffffep582
#-- as-character-15-digits-correctly-rounded
as.character(8.0383074817840944e-11)
