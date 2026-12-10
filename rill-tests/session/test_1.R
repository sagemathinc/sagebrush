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
