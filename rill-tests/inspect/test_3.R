# Rill corpus: str(), A3 (shown values inside containers, nesting, wide lists, named and ordered factors, mixed non-finite numbers, scipen, the object argument).
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- str-chr-omitted-long
x <- c("a", paste(rep("b", 1000), collapse = "")); str(x)
#-- str-chr-in-list
str(list(s = letters))
#-- str-chr-in-frame
str(data.frame(s = letters))
#-- str-nested-names
str(list(a = c(x = 1)))
#-- str-nested-names-deeper
str(list(a = list(b = c(x = 1, y = 2))))
#-- str-list-99
str(list(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L, 10L, 11L, 12L, 13L, 14L, 15L, 16L, 17L, 18L, 19L, 20L, 21L, 22L, 23L, 24L, 25L, 26L, 27L, 28L, 29L, 30L, 31L, 32L, 33L, 34L, 35L, 36L, 37L, 38L, 39L, 40L, 41L, 42L, 43L, 44L, 45L, 46L, 47L, 48L, 49L, 50L, 51L, 52L, 53L, 54L, 55L, 56L, 57L, 58L, 59L, 60L, 61L, 62L, 63L, 64L, 65L, 66L, 67L, 68L, 69L, 70L, 71L, 72L, 73L, 74L, 75L, 76L, 77L, 78L, 79L, 80L, 81L, 82L, 83L, 84L, 85L, 86L, 87L, 88L, 89L, 90L, 91L, 92L, 93L, 94L, 95L, 96L, 97L, 98L, 99L))
#-- str-list-100
str(list(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L, 10L, 11L, 12L, 13L, 14L, 15L, 16L, 17L, 18L, 19L, 20L, 21L, 22L, 23L, 24L, 25L, 26L, 27L, 28L, 29L, 30L, 31L, 32L, 33L, 34L, 35L, 36L, 37L, 38L, 39L, 40L, 41L, 42L, 43L, 44L, 45L, 46L, 47L, 48L, 49L, 50L, 51L, 52L, 53L, 54L, 55L, 56L, 57L, 58L, 59L, 60L, 61L, 62L, 63L, 64L, 65L, 66L, 67L, 68L, 69L, 70L, 71L, 72L, 73L, 74L, 75L, 76L, 77L, 78L, 79L, 80L, 81L, 82L, 83L, 84L, 85L, 86L, 87L, 88L, 89L, 90L, 91L, 92L, 93L, 94L, 95L, 96L, 97L, 98L, 99L, 100L))
#-- str-list-100-nested
str(list(a = list(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L, 10L, 11L, 12L, 13L, 14L, 15L, 16L, 17L, 18L, 19L, 20L, 21L, 22L, 23L, 24L, 25L, 26L, 27L, 28L, 29L, 30L, 31L, 32L, 33L, 34L, 35L, 36L, 37L, 38L, 39L, 40L, 41L, 42L, 43L, 44L, 45L, 46L, 47L, 48L, 49L, 50L, 51L, 52L, 53L, 54L, 55L, 56L, 57L, 58L, 59L, 60L, 61L, 62L, 63L, 64L, 65L, 66L, 67L, 68L, 69L, 70L, 71L, 72L, 73L, 74L, 75L, 76L, 77L, 78L, 79L, 80L, 81L, 82L, 83L, 84L, 85L, 86L, 87L, 88L, 89L, 90L, 91L, 92L, 93L, 94L, 95L, 96L, 97L, 98L, 99L, 100L)))
#-- str-named-factor
x <- factor(c("a", "b")); names(x) <- c("x", "y"); str(x)
#-- str-ordered-levels
str(ordered(letters))
#-- str-factor-escaped-levels
str(factor(c("a\"b", "c\\d", "e\nf"), levels = c("a\"b", "c\\d", "e\nf")))
#-- str-num-almost-integer
str(c(1.0000000000001, 1:12))
#-- str-num-nonfinite
str(c(1e15, -1e15, NA_real_, NaN, Inf, -Inf)); str(c(NA, 1.5, -2))
#-- str-num-scipen
options(scipen = 10); str(c(1e10, 1))
#-- str-object-empty
str(object = )
#-- str-object-twice
str(object = 1:3, object = 4:5)
#-- str-extra-not-evaluated
str(1L, max.level = cat("sentinel"))
#-- str-num-near-three-digits
str(rep(1.230000000001, 12)); str(list(a = rep(1.230000000001, 12))); str(seq(0.1, 2, by = 0.1))
#-- str-chr-combining-width
str(c("a", paste(rep("é", 32), collapse = ""))); str(c("a", paste(rep("é", 32), collapse = ""))); str(c("a", paste(rep("é", 70), collapse = "")))
