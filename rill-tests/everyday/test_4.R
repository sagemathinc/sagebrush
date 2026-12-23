#-- missing-1
tryCatch({ modifyList(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-2
tryCatch({ modifyList(val = stop('v')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-3
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-4
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-5
tryCatch({ modifyList(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-6
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(val = s('v', list(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-7
tryCatch({ modifyList(keep.null = stop('k')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-8
tryCatch({ modifyList(val = stop('v'), x = stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-9
tryCatch({ modifyList() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-10
tryCatch({ modifyList(list(a = 1), stop('v'), stop('k')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-11
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list(a = 1)), s('v', list(a = 2)), s('k', TRUE))$a }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-12
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list()), s('v', list()), s('k', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-13
tryCatch({ combn(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-14
tryCatch({ combn(m = stop('m')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-15
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(s('x', 4)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-16
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(m = s('m', 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-17
tryCatch({ combn() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-18
tryCatch({ combn(FUN = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-19
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(m = s('m', 2), x = s('x', 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-20
tryCatch({ combn(4, 5, stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-21
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(s('x', 'a'), s('m', -1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-22
tryCatch({ combn('a', stop('m')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-23
tryCatch({ upper.tri() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-24
tryCatch({ upper.tri(diag = stop('d')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-25
s <- function(n, v) { cat(n, ""); v }
tryCatch({ upper.tri(diag = s('d', TRUE), x = s('x', matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-26
s <- function(n, v) { cat(n, ""); v }
tryCatch({ lower.tri(diag = s('d', 'q')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-27
s <- function(n, v) { cat(n, ""); v }
tryCatch({ lower.tri(s('x', 1), s('d', NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-28
tryCatch({ row() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-29
tryCatch({ row(as.factor = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-30
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(as.factor = s('f', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-31
s <- function(n, v) { cat(n, ""); v }
tryCatch({ col(as.factor = s('f', FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-32
tryCatch({ col() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-33
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(s('x', 1:3), s('f', FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-34
tryCatch({ make.names() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-35
tryCatch({ make.names(unique = stop('u')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-36
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(unique = s('u', TRUE), names = s('n', c('a', 'a'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-37
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(allow_ = s('a', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-38
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(s('n', 'a b'), allow_ = s('a', FALSE), unique = s('u', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-39
tryCatch({ file.path() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-40
tryCatch({ file.path(fsep = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-41
s <- function(n, v) { cat(n, ""); v }
tryCatch({ file.path(s('a', 'a'), s('b', 'b'), fsep = s('f', ':')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-42
s <- function(n, v) { cat(n, ""); v }
tryCatch({ file.path(fsep = s('f', ':'), s('a', 'a'), s('b', 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-43
tryCatch({ file.path(stop('a'), fsep = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-44
tryCatch({ rle() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-45
tryCatch({ rle(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-46
tryCatch({ inverse.rle() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-47
tryCatch({ inverse.rle(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-48
s <- function(n, v) { cat(n, ""); v }
tryCatch({ inverse.rle(s('x', 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-49
tryCatch({ inverse.rle(rle(c(1, 1)), stop('d')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-1
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(as.factor = s('f', NA), 1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-2
tryCatch({ row(as.factor = 'a', 1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-3
tryCatch({ row(as.factor = c(TRUE, FALSE), matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-4
tryCatch({ row(as.factor = NULL, matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-5
tryCatch({ row(as.factor = 1, matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-6
tryCatch({ row(as.factor = 'TRUE', matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-7
tryCatch({ row(as.factor = 'q', matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-8
tryCatch({ row(as.factor = list(TRUE), matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-9
tryCatch({ row(1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-10
tryCatch({ row(NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-11
tryCatch({ row(data.frame(a = 1:2, b = 1:2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-12
tryCatch({ row(table(c('a', 'b'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-13
tryCatch({ row(table(c('a', 'b'), c('u', 'v'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-14
tryCatch({ row(I(matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-15
tryCatch({ row(factor(c('a', 'b'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-16
tryCatch({ row(as.Date(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-17
tryCatch({ row(list(1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-18
tryCatch({ row(mean) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-19
tryCatch({ row(array(1:3, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-20
tryCatch({ row(array(1:8, c(2, 2, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-21
tryCatch({ row(matrix(1:4, 2, dimnames = list(c('a', 'b'), NULL)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-22
tryCatch({ col(matrix(1:4, 2, dimnames = list(c('a', 'b'), NULL)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-23
tryCatch({ do.call(row, list(matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-24
tryCatch({ do.call('col', list(matrix(1:4, 2), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-25
tryCatch({ row(matrix(0, 0, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-26
tryCatch({ f <- function(x) row(x); f() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-27
tryCatch({ f <- function(x, y) modifyList(x, y); f(list(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-28
tryCatch({ f <- function(x, y) combn(x, y); f(3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-29
tryCatch({ col(array(1:3, 3), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-30
tryCatch({ row(array(1:3, 3, list(c('a', 'b', 'c'))), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-31
tryCatch({ row(table(c('a', 'b')), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-32
tryCatch({ col(array(1:8, c(2, 2, 2), list(1:2, 3:4, 5:6)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-33
tryCatch({ row(1:3, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-1
tryCatch({ str(modifyList(x = list(' ' = 1), va = list(b = list(c = NULL)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-2
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-3
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(array(1:8, c(2, 2, 2)), s('a', c(TRUE, FALSE)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-4
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(1i, 1i, 2), m = s('m', 2), FUN = s('F', 'sum'), sim = c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-5
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(c('a', 'a', 'b', NA, NA), 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-6
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(1:3, unique = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-7
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = c(TRUE, TRUE, NA), m = 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-8
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = array(1:3, 3, list(c('a', 'b', 'c')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-9
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(c(2, 2, NA, 1), s('d', 'false'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-10
tryCatch({ str(modifyList(list(b = list(c = 5, e = 6), z = 1:3), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-11
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', 2), x = c(2, 2, NA, 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-12
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-13
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 0), m = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-14
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(c(1i, 1i, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-15
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(table(c('a', 'b', 'b'), c('u', 'v', 'v')), as.factor = s('a', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-16
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(x = list(b = 3, a = 'q'), val = s('v', NULL), keep.null = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-17
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(s('x', array(1:3, 3, list(c('a', 'b', 'c')))), diag = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-18
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(' ' = 1)), list(b = 3, a = 'q'), keep.null = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-19
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', noquote(c('a', 'a', 'b'))), '2')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-20
tryCatch({ str(modifyList(c(a = 1), structure(list(a = 1), foo = 'k'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-21
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', array(c(1, 1, 2), 3)), FUN = s('F', function(v) if (v[1] > 1) 'a' else 2L), m = 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-22
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(diag(2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-23
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(Inf)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-24
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 2, values = D(1, 1, 1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-25
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('v', list(b = list(c = NULL))), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-26
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = s('n', 4L), unique = s('u', 'x'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-27
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = c(NaN, NA, NA, 0.1 + 0.2, 0.3), diag = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-28
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(matrix(0, 0, 2), s('a', 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-29
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', c(a = 1)), list(b = 3, a = 'q'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-30
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = '2', simplify = NA, factor(c('b', 'a', 'b'), levels = c('b', 'a'), ordered = TRUE), FUN = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-31
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(x = s('x', c('a.b', '1a', '_x', '.1b', 'TRUE', 'NA', '', 'e f', 'e f')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-32
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = c(NaN, NA, NA, 0.1 + 0.2, 0.3), m = s('m', 1), FUN = s('F', function(v) if (v[1] > 1) 'a' else 2L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-33
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(table(c('a', 'b', 'b')), m = s('m', '2'), FUN = s('F', length))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-34
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-35
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(table(c('a', 'b', 'b')), s('a', 'x'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-36
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(array(c(1, 1, 2), 3), s('m', c(1, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-37
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', NULL), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-38
tryCatch({ str(modifyList(val = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-39
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(array(1:8, c(2, 2, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-40
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(x = s('x', data.frame(a = 1:2, b = c('x', 'y'))), diag = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-41
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-42
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(F = s('F', 3), m = s('m', c(1, 2)), x = list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-43
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(array(c(1, 1, 2), 3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-44
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list()), s('v', list(a = c(x = 1), 7)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-45
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = character(0), m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-46
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(mean, NA, FUN = s('F', rev))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-47
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(4, m = -1, FUN = function(v) if (v[1] > 1) 'a' else 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-48
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(x = NULL, val = s('v', structure(list(a = 1), foo = 'k')), keep.null = s('k', TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-49
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = s('x', diag(2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-50
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(1:4, 2, dimnames = list(NULL, c('u', 'u')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-51
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ x <- rle(T(1, 1, 2)); str(x); print(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-52
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(1i, 1i, 2), m = s('m', 1), simp = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-53
tryCatch({ str(modifyList(list(' ' = 1), list(b = list(c = 5, e = 6), z = 1:3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-54
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(2, c(a = 1, b = 2, c = 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-55
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(0, m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-56
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = s('x', table(c('a', 'b', 'b'), c('u', 'v', 'v'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-57
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = NULL, values = 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-58
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', NA), table(c('a', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-59
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = s('n', array(1:3, 3, list(c('a', 'b', 'c')))), unique = FALSE, allow_ = 'T')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-60
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(Inf, allow_ = s('a', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-61
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = s('x', matrix(0, 0, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-62
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', array(1:3, 3, list(c('a', 'b', 'c')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-63
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', list(1, 'a', 1)), as.fa = s('a', FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-64
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(fsep = ':', 'a', c('a', 'a', 'b', NA, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-65
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle('x y'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-66
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', c(NaN, NA, NA, 0.1 + 0.2, 0.3)), s('m', 0), s('F', function(v) c(p = v[1], q = 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-67
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(' ' = 1)), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-68
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-69
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(1, 2)), list(a = 1), 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-70
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', c(1i, 1i, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-71
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(1, list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-72
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', NULL), s('v', c(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-73
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(TRUE, TRUE, NA), s('m', 2.7), simplify = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-74
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(1:3, 'b', fsep = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-75
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(0, diag(2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-76
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 0), 1, simplify = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-77
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row('x', factor(c('b', 'a', 'b'), levels = c('b', 'a'), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-78
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-79
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = 2.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-80
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(1:3, 'b', fsep = ':')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-81
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(fsep = ':', 'a', 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-82
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(0, 0, 2)), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-83
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-84
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-85
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(diag = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-86
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(array(1:8, c(2, 2, 2)), c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-87
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = noquote(c('a', 'a', 'b'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-88
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(table(c('a', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-89
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', matrix(c('a', 'b', NA, 'a'), 2)), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-90
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', Inf), c(1, 2), s('F', length), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-91
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(s('n', 'if'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-92
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', 3), m = s('m', 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-93
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-94
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(val = NULL, s('x', list(a = NULL)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-95
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(data.frame(a = 1:2, b = c('x', 'y')), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-96
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', list(a = 1, b = 2)), m = -1, simp = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-97
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(b = 3, a = 'q')), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-98
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = c(TRUE, TRUE, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-99
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', 1:3), FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-100
tryCatch({ str(modifyList(list(b = 3, a = 'q'), list(b = list(c = NULL)), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-101
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(ke = s('k', 'x'), val = list(a = 1, a = 2), s('x', NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-102
tryCatch({ str(modifyList(val = list(' ' = 1), x = list(b = 3, a = 'q'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-103
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-104
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(4L, 2, s('F', paste), simplify = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-105
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = array(c(1, 1, 2), 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-106
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', 0), x = c(2, 2, NA, 1), simplif = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-107
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-108
tryCatch({ x <- rle(matrix(1:4, 2, dimnames = list(NULL, c('u', 'u')))); str(x); print(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-109
tryCatch({ str(modifyList(list(1, 2), data.frame(a = 1:2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-110
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-111
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = 3, x = s('x', 4))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-112
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-113
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = c(1, 2), values = c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-114
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(3, m = c(1, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-115
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(c(1i, 1i, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-116
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('m', NULL), s('x', 3), s('F', 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-117
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(diag(2), s('d', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-118
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = '2', c(TRUE, TRUE, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-119
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', factor(c('u', 'u', 'v'))), 2.7, simplify = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-120
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', factor(c('u', 'u', 'v'))), 3, simplify = s('s', NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-121
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(0, 0, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-122
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', I(c(2, 2, 1))), as.factor = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-123
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(a = c(x = 1), 7)), list(b = list(c = 5, e = 6), z = 1:3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-124
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn('if', 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-125
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(s('n', -1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-126
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(TRUE, TRUE, NA), m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-127
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(c(1i, 1i, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-128
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-129
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(D(1, 1, 1.5), 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-130
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-131
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = c(a = 1, b = 2), values = numeric(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-132
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(D(1, 1, 1.5), diag = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-133
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(val = s('v', list()), keep.null = s('k', 'x'), list(' ' = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-134
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn('x y', m = s('m', 1), simplify = s('s', FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-135
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(matrix(1:6, 2), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-136
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(matrix(1:6, 2), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-137
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path('a', factor(c('u', 'u', 'v')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-138
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = 'x y', m = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-139
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(D(1, 1, 1.5), 'b', fsep = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-140
tryCatch({ str(modifyList(val = list(1, 2), x = list(a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-141
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', matrix(0, 0, 2)), c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-142
tryCatch({ str(modifyList(list(b = list(c = 5, e = 6), z = 1:3), val = list(a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-143
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', 'x y'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-144
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(list(b = list(c = NULL)), val = s('v', list(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-145
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(a = c(x = 1), 7)), va = list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-146
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(list(a = 1), s('v', list(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-147
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(x = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-148
tryCatch({ str(modifyList(x = list(a = c(x = 1), 7), val = list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-149
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-150
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 4), 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-151
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v'))), as.factor = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-152
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(table(c('a', 'b', 'b'), c('u', 'v', 'v')), 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
