# Writes each named datasets-package object as one JSON line: its type, values and attributes, in the order
# attributes() gives them.  Run by scripts/rill-datasets.py on the R 4.5.3 oracle; R is used only as a black box
# (values are read back with typeof, attributes and format, nothing else).
args <- commandArgs(trailingOnly = TRUE)
str_ <- function(s) {
  if (is.na(s)) return("null")
  s <- enc2utf8(s)
  s <- gsub("\\", "\\\\", s, fixed = TRUE)
  s <- gsub("\"", "\\\"", s, fixed = TRUE)
  s <- gsub("\n", "\\n", s, fixed = TRUE)
  s <- gsub("\t", "\\t", s, fixed = TRUE)
  paste0("\"", s, "\"")
}
num_ <- function(x) {
  out <- sprintf("%.17g", x)
  out[is.nan(x)] <- "\"NaN\""
  out[is.na(x) & !is.nan(x)] <- "null"
  out[is.infinite(x) & x > 0] <- "\"Inf\""
  out[is.infinite(x) & x < 0] <- "\"-Inf\""
  out
}
value_ <- function(x) {
  t <- typeof(x)
  v <- switch(t,
    double = num_(as.vector(unclass(x))),
    integer = ifelse(is.na(x), "null", as.character(as.vector(unclass(x)))),
    logical = ifelse(is.na(x), "null", ifelse(x, "true", "false")),
    character = vapply(as.vector(x), str_, ""),
    list = vapply(unclass(x), value_, ""),
    stop("a value of type ", t))
  a <- attributes(x)
  pairs <- character()
  for (k in names(a)) {
    if (k == "row.names" && is.data.frame(x) && .row_names_info(x) < 0)
      pairs <- c(pairs, paste0("[\"row.names\",{\"t\":\"auto\",\"n\":", -.row_names_info(x), "}]"))
    else
      pairs <- c(pairs, paste0("[", str_(k), ",", value_(a[[k]]), "]"))
  }
  paste0("{\"t\":\"", t, "\",\"v\":[", paste(v, collapse = ","), "],\"a\":[", paste(pairs, collapse = ","), "]}")
}
for (n in args) cat(n, "\t", value_(get(n, pos = "package:datasets", inherits = FALSE)), "\n", sep = "")
