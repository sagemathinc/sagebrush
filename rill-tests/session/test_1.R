#-- r-version-fields
print(R.version.string); print(R.version$major); print(R.version$minor); print(version$nickname)
print(R.version$language); print(R.version[["svn rev"]]); print(names(R.version)); print(class(R.version))
print(paste(R.version$major, R.version$minor, sep = ".")); print(R.version$nope)
#-- r-version-function
x <- R.Version(); print(class(x)); print(x$version.string); print(length(x)); print(x$year)
#-- platform-names
print(names(.Platform)); print(.Platform$file.sep); print(.Platform$OS.type); print(.Platform$path.sep)
#-- interactive-and-args
print(interactive()); print(commandArgs(trailingOnly = TRUE))
#-- locale
print(l10n_info()); print(Sys.getlocale()); print(Sys.getlocale("LC_COLLATE")); print(Sys.getlocale("LC_NUMERIC"))
#-- getenv-unset
print(Sys.getenv("RILL_TEST_NOT_SET")); print(Sys.getenv("RILL_TEST_NOT_SET", unset = NA)); print(Sys.getenv("RILL_TEST_NOT_SET", unset = "x"))
#-- setenv-getenv-unsetenv
print(Sys.setenv(RILL_A = "1", RILL_B = 2)); print(Sys.getenv(c("RILL_A", "RILL_B"))); print(Sys.getenv("RILL_A"))
print(Sys.unsetenv("RILL_A")); print(Sys.getenv("RILL_A")); Sys.setenv(RILL_Q = "z"); print(Sys.getenv("RILL_Q", names = TRUE))
#-- setenv-unnamed-error
Sys.setenv("x")
#-- capabilities-names
print(names(capabilities())); print(is.logical(capabilities("png"))); print(names(capabilities(c("png", "jpeg"))))
#-- getenv-unset-coerced
print(Sys.getenv("RILL_TEST_NOT_SET", unset = TRUE)); print(Sys.getenv("RILL_TEST_NOT_SET", unset = FALSE))
print(Sys.getenv("RILL_TEST_NOT_SET", unset = NA)); print(is.na(Sys.getenv("RILL_TEST_NOT_SET", unset = NA)))
#-- setenv-value-strings
Sys.setenv(RILL_V1 = NA_character_, RILL_V2 = NA, RILL_V3 = NA_integer_, RILL_V4 = TRUE, RILL_V5 = FALSE, RILL_V6 = 100000, RILL_V7 = 1/3, RILL_V8 = 5L)
print(Sys.getenv(paste0("RILL_V", 1:8))); print(is.na(Sys.getenv("RILL_V1")))
#-- setenv-na-name
Sys.setenv(`NA` = "rill_na_name"); print(Sys.getenv(NA_character_, unset = "missing")); print(Sys.getenv(c(NA, "RILL_TEST_NOT_SET")))
print(Sys.unsetenv(NA_character_)); print(Sys.getenv("NA", unset = "gone"))
#-- setenv-invalid-name
print(Sys.setenv("RILL_BAD=NAME" = "v", RILL_OK = "w")); print(Sys.getenv(c("RILL_BAD=NAME", "RILL_OK"), unset = "not-set"))
#-- setenv-no-arguments
Sys.setenv()
#-- r-home-follows-the-environment
p <- R.home(); Sys.setenv(R_HOME = "/rill/synthetic/home"); print(R.home() == p); print(R.home())
Sys.setenv(R_HOME = ""); print(R.home())
Sys.unsetenv("R_HOME"); R.home()
#-- setenv-values-combined
Sys.setenv(RILL_W1 = TRUE, RILL_W2 = 2.5, RILL_W3 = NA, RILL_W4 = 7L); print(Sys.getenv(paste0("RILL_W", 1:4)))
Sys.setenv(RILL_W5 = TRUE, RILL_W6 = 3L); print(Sys.getenv(c("RILL_W5", "RILL_W6"))); Sys.setenv(RILL_W7 = FALSE); print(Sys.getenv("RILL_W7"))
#-- setenv-values-promoted
Sys.setenv(RILL_P1 = 100000L, RILL_P2 = 2.5, RILL_P3 = TRUE); print(Sys.getenv(c("RILL_P1", "RILL_P2", "RILL_P3")))
Sys.setenv(RILL_P4 = 100000L, RILL_P5 = TRUE); print(Sys.getenv(c("RILL_P4", "RILL_P5")))
Sys.setenv(RILL_P6 = 1e15, RILL_P7 = 100000L, RILL_P8 = "x"); print(Sys.getenv(c("RILL_P6", "RILL_P7")))
#-- session-setenv-factors-and-classes
Sys.setenv(RILL_A = factor("blue"), RILL_B = factor("red")); print(Sys.getenv(c("RILL_A", "RILL_B")))
Sys.setenv(RILL_C = factor("blue"), RILL_D = 3.5); print(Sys.getenv(c("RILL_C", "RILL_D")))
Sys.setenv(RILL_E = factor("blue"), RILL_F = "x"); print(Sys.getenv(c("RILL_E", "RILL_F")))
Sys.setenv(RILL_G = factor(c("z", "blue"))[2]); print(Sys.getenv("RILL_G")); Sys.setenv(RILL_H = as.Date("2020-01-01")); print(Sys.getenv("RILL_H"))
Sys.setenv(RILL_I = factor(NA)); print(Sys.getenv("RILL_I"))
#-- session-getenv-no-names
x <- Sys.getenv(character(0)); print(class(x)); print(is.null(names(x))); print(length(x) > 0)
#-- session-getlocale-categories
for (k in c("LC_ALL", "LC_COLLATE", "LC_CTYPE", "LC_MONETARY", "LC_NUMERIC", "LC_TIME", "LC_MESSAGES", "LC_PAPER", "LC_MEASUREMENT")) print(Sys.getlocale(k))
#-- session-getlocale-lc-name
Sys.getlocale("LC_NAME")
#-- session-getlocale-lc-address
Sys.getlocale("LC_ADDRESS")
#-- session-getlocale-lc-telephone
Sys.getlocale("LC_TELEPHONE")
#-- session-getlocale-lc-identification
Sys.getlocale("LC_IDENTIFICATION")
#-- session-getlocale-bogus
Sys.getlocale("bogus")
#-- session-getlocale-number
Sys.getlocale(1)
#-- session-getenv-no-names-names-true
print(is.null(names(Sys.getenv(character(0), names = TRUE)))); print(all(is.na(names(Sys.getenv(character(0), names = TRUE)))))
#-- session-getenv-no-names-order
Sys.setenv(RILL_Z = "z", RILL_A = "a"); x <- Sys.getenv(character(0)); print(x[x %in% c("RILL_Z=z", "RILL_A=a")])
#-- session-getenv-no-names-update-keeps-place
Sys.setenv(RILL_Z = "z", RILL_A = "a"); Sys.setenv(RILL_Z = "zz"); x <- Sys.getenv(character(0)); print(x[x %in% c("RILL_Z=zz", "RILL_A=a")])
#-- session-getenv-no-names-unset-reappends
Sys.setenv(RILL_Z = "z", RILL_A = "a"); Sys.unsetenv("RILL_Z"); Sys.setenv(RILL_Z = "z2"); x <- Sys.getenv(character(0)); print(x[x %in% c("RILL_Z=z2", "RILL_A=a")])
#-- session-getlocale-factor-category
print(Sys.getlocale(factor("LC_NUMERIC"))); print(Sys.getlocale(ordered("LC_CTYPE")))
