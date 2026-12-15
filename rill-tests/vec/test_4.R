#-- which
which(c(FALSE, TRUE, NA, TRUE)); which(c(a = TRUE, b = FALSE, c = TRUE)); which(logical(0)); which(c(1, 5, 3) > 2)
#-- which-error
which(1)
#-- which-max-min
which.max(c(3, 9, 2, 9)); which.min(c(3, 9, 2, 9)); which.max(c(a = 1, b = 5)); which.max(c(NA, 2, 1)); which.max(numeric(0)); which.max(c(TRUE, FALSE)); which.min(c(b = 3, a = 1))
#-- range
range(c(3, 9, 2)); range(c(3L, NA, 1L)); range(c(3L, NA, 1L), na.rm = TRUE); range(c("b", "a")); range(1:3, 10)
#-- cumsum-cumprod
cumsum(1:10); cumprod(1:6); cumsum(c(1, NA, 3)); cumsum(c(a = 1, b = 2)); cumsum(c(TRUE, TRUE)); cumprod(c(2, 0.5, 4))
#-- cum-extended-precision
print(cumsum(c(1, 1e-16, 1e-16, 1e-16, 1e-16)), digits = 17); print(cumsum(c(0.1, 0.2, 0.3)), digits = 17)
#-- cum-integer-overflow
cumsum(c(2147483647L, 1L, 5L))
#-- cummax-cummin
cummax(c(1, 3, 2, 5)); cummin(c(5, 3, 4, 1)); cummax(c(1, NA, 2)); cummax(c(2L, 1L, 3L)); cummin(c(x = 2, y = 1))
#-- diff
diff(c(1, 4, 9, 16)); diff(1:10, lag = 2); diff(c(1, 4, 9, 16), differences = 2); diff(5); diff(c(a = 1, b = 3, c = 6)); diff(integer(0)); diff(c(1, NA, 4))
#-- diff-error
diff(1:3, lag = 0)
#-- unique-duplicated
unique(c(3, 1, 3, 2, 1)); duplicated(c(3, 1, 3, 2, 1)); unique(c("b", "a", "b")); unique(c(NA, 1, NA)); unique(c(a = 1, b = 1)); duplicated(c(NA, NA)); unique(c("a", NA, "a", NA)); unique(NULL)
#-- any-all
any(c(1, 5) > 4); all(c(1, 5) > 4); any(c(NA, TRUE)); any(c(NA, FALSE)); all(c(NA, TRUE)); all(c(NA, FALSE)); any(); all(); any(c(NA, FALSE), na.rm = TRUE); all(logical(0)); all(1:2)
#-- any-coerce
any(1)
#-- in-match
5 %in% c(1, 5, 9); match(c("b", "z"), c("a", "b")); match(2, c(1, 2, 2)); match(NA, c(1, NA)); match(c(1, 2), c(2, 1), nomatch = 0); c(1, NA) %in% c(NA); match("1", 1); match(1L, 1.0); match(TRUE, c(0, 1)); c("a", "q") %in% c("q", "r")
#-- sort-order
x <- c(5, 3, 8, 1)
sort(x); order(x); sort(x, decreasing = TRUE); rev(sort(x))
#-- sort-na
sort(c(3, NA, 1)); sort(c(3, NA, 1), na.last = TRUE); order(c(3, NA, 1)); length(sort(c(NA, NA)))
#-- sort-names-ties
sort(c(b = 2, a = 1)); sort(c(b = 2, a = 1, c = 3), decreasing = TRUE); order(c(2, 1, 2, 1)); order(c(2, 1, 2, 1), decreasing = TRUE); order(c(1, 2), decreasing = TRUE)
#-- sort-types
sort(c(TRUE, FALSE, TRUE)); sort(integer(0)); typeof(sort(c(2L, 1L))); sort(c(3L, 1L, 2L)); sort(c("b", "a", "c"))
#-- order-keys
order(c(2, 1, 2), c(3, 2, 1)); order(c("b", "a", "b"), c(2, 9, 1))
#-- cumsum-nan-na
cumsum(c(1, NaN, 2)); cumsum(c(1, NA, 2)); cumsum(c(NaN, NA, 1)); cumsum(c(NA, NaN, 1)); cumsum(c(Inf, -Inf, 1)); cumsum(c(1, Inf, 2))
cumprod(c(2, NaN, 3)); cumprod(c(Inf, 0, 1)); cumprod(c(0, Inf)); cumprod(c(1, NA, NaN)); cumsum(c(TRUE, NA))
#-- cumulative-extended-range
cumsum(c(1e308, 1e308, -1e308)); cumprod(c(1e-300, 1e-300, 1e300)); print(cumprod(c(1e300, 1e300, 1e-300)), digits = 17); cumsum(c(1, 2^-60, -1)) == c(1, 1, 2^-60)
#-- cummax-nan-na
cummax(c(1, NaN, 2)); cummax(c(1, NA, 2)); cummax(c(NaN, NA, 1)); cummax(c(NA, NaN, 1)); cummin(c(3, NaN, 1)); cummax(c(TRUE, FALSE)); cummax(c(a = 1L, b = 3L, c = 2L))
#-- diff-edges
diff(c(1, NA, 3)); diff(c(1, NaN, 3)); diff(c(Inf, Inf)); diff(1:10, lag = 2, differences = 2); diff(c(TRUE, FALSE)); diff(TRUE)
diff(c(1, 2), lag = 3); typeof(diff(1:2, lag = 3)); diff(c(a = 1, b = 2), lag = 3); diff(c(a = 1, b = 4, c = 9))
#-- diff-integer-overflow
x <- diff(c(5L, NA, 2147483647L, -2147483647L)); x
#-- which-max-edges
which.max(c(1, NaN, 3)); which.max(c(NaN, NaN)); which.min(c(TRUE, FALSE)); which.max(c(-0, 0)); which.max(c(a = 1, b = 3, c = 3))
#-- range-edges
range(c(3, NA, 1)); range(c(3, NA, 1), na.rm = TRUE); range(c(NaN, 1)); range(c("b", "a")); range(1:3, 7)
#-- sort-na-names-types
sort(c(3, NA, 1)); sort(c(3, NA, 1), na.last = TRUE); sort(c(b = 2, a = 1, c = 2)); sort(c(b = 2, a = 1, c = 2), decreasing = TRUE); sort(c(TRUE, FALSE, NA)); sort(c("b", "A", "a", "B")); sort(c(NaN, 1, NA, -Inf)); sort(c(NaN, 1, NA), na.last = TRUE)
#-- order-na-keys
order(c(3, NA, 1)); order(c(3, NA, 1), decreasing = TRUE); order(c(2, 1, 2), c(1, 2, 0)); order(c("b", "a", "B")); order(c(NaN, NA, 1)); order(c(2, 2, 1), decreasing = TRUE)
#-- unique-duplicated-na-nan
unique(c(1, NA, 1, NaN, NA, NaN)); unique(c(a = 1, b = 1)); unique(c(-0, 0)); duplicated(c(1, NA, 1, NaN, NA)); unique(c("a", NA, "a")); unique(c(TRUE, NA, TRUE)); unique(integer(0))
#-- match-types-na
match(c(1, NA, NaN), c(NaN, NA, 1)); match("1", 1); match(1L, 1.0); match(c(2, 5), 1:3, nomatch = 0); NA %in% c(1, NA); NaN %in% NA; match(TRUE, 1); match(-0, 0); 1.5 %in% 1:2; match(NULL, 1:3); match(1:3, NULL)
#-- which-names-na
which(c(a = TRUE, b = FALSE, c = NA, d = TRUE)); which(logical(0)); which(NA); which(c(FALSE, FALSE))
#-- vecops-named-arguments
diff(lag = 2, x = 1:6); sort(decreasing = TRUE, x = c(2L, 1L, 3L)); match(table = c(2L, 1L), x = c(1L, 2L)); which(x = c(FALSE, TRUE)); unique(x = c(1, 1, 2))
#-- range-finite
range(c(2L, 4L), finite = FALSE); range(c(1, Inf), finite = TRUE); range(c(NA, 1, Inf, -Inf, NaN, 3), finite = TRUE); range(c(NA, 1), finite = FALSE); typeof(range(c(2L, 4L), finite = TRUE))
range(c("b", "a"), finite = TRUE); range(c(2L, NA), finite = TRUE); range(c("b", NA), finite = TRUE); range(9, 10, "5"); range(c(b = 3, a = 1))
#-- vecops-null
cumsum(NULL); cumprod(NULL); cummax(NULL); cummin(NULL); diff(NULL); which.max(NULL); which.min(NULL); unique(NULL); duplicated(NULL); sort(NULL); any(NULL); all(NULL); match(NULL, NULL); NULL %in% 1
#-- which-error-null
which(NULL)
#-- order-error-null
order(NULL)
#-- order-error-null-second
order(1:2, NULL)
#-- diff-lag-coercion
diff(1:6, lag = 1.5); diff(1:6, differences = 2.5); diff(1:6, lag = TRUE); diff(1:6, lag = Inf); diff(1:6, differences = Inf); diff(1:6, lag = 1e10)
#-- diff-error-lag-half
diff(1:6, lag = 0.5)
#-- diff-error-lag-length
diff(1:6, lag = c(1, 2))
#-- diff-na-nan
diff(c(NA_real_, NaN)); diff(c(NaN, NA_real_)); diff(c(1, NA, NaN, 2)); diff(c(NA, 1L))
#-- match-nomatch-coercion
match(2, 1, nomatch = NaN); match(2, 1, nomatch = 2.7); match(2, 1, nomatch = -2.7); match(2, 1, nomatch = TRUE); match(2, 1, nomatch = c(1, 2)); match(2, 1, nomatch = integer(0))
#-- match-nomatch-range
match(2, 1, nomatch = Inf)
#-- match-nomatch-large
match(2, 1, nomatch = 2147483648)
#-- match-complex-nan
match(NaN+1i, NaN+1i); duplicated(c(NaN+1i, NaN+1i)); length(unique(c(NaN+1i, NaN+1i))); match(c(NaN+1i, NaN+2i), c(NaN+2i, NaN+1i)); match(-0+0i, 0+0i)
#-- sort-complex-na
length(sort(c(NaN+1i, 2+0i))); sort(c(2+0i, NaN+1i, 1+0i)); order(c(2+0i, NaN+1i, 1+0i))
#-- cumulative-signed-zero
1/cumsum(-0); 1/cumsum(c(-0, -0)); 1/cumsum(c(0, -0)); 1/cumprod(c(1, -0)); 1/cumprod(-0)
1/cummin(c(-0, 0)); 1/cummin(c(0, -0)); 1/cummax(c(0, -0)); 1/cummax(c(-0, 0)); 1/cummax(c(-0, -1, 0)); 1/cummin(c(0, 1, -0))
#-- unique-duplicated-options
duplicated(c(1, 2, 1), fromLast = TRUE); unique(c(1, 2, 1), fromLast = TRUE); unique(c(a = 1, b = 2, c = 1), fromLast = TRUE); duplicated(c(NA, 1, NA), fromLast = TRUE)
unique(c(1, 2, 1), nmax = 5); unique(c(1, 2, 1), incomparables = 1); duplicated(c(1, 2, 1), incomparables = FALSE); duplicated(c(1, 1, 2, 2), incomparables = 2); unique(c(1, 2, 1), foo = 1)
#-- match-incomparables
match(1, 1:2, incomparables = NULL); match(1, 1:2, incomparables = 1); match(c(1, 2, 3), c(3, 2, 1), incomparables = c(2, 3)); match(1:3, 1:3, nomatch = 0L, incomparables = 2L)
#-- which-options
which(c(a = TRUE, b = FALSE, c = TRUE), useNames = FALSE); which(c(TRUE, FALSE), arr.ind = FALSE); which(c(a = TRUE), arr.ind = TRUE)
#-- order-na-last
order(c(2, NA, 1), na.last = FALSE); order(c(2, NA, 1), na.last = NA); order(c(2, NA, 1), na.last = TRUE); order(c(2, 1), method = "radix"); order(c(3, NA, 1, 2), decreasing = TRUE, na.last = FALSE)
#-- diff-extra-arguments
diff(1:5, foo = 1)
#-- incomparables-coercion
match(1L, 1:2, incomparables = 1.9); match(1, 1:2, incomparables = 1.9); match("1", c("1", "2"), incomparables = 1); match(1, 1:2, incomparables = TRUE); match(1, 1:2, incomparables = NA); match(c(1, NA), c(NA, 1), incomparables = NA)
unique(1:3, incomparables = NA); unique(c(1, NA, NA), incomparables = NA); unique(1:3, incomparables = TRUE); unique(c(1L, 1L), incomparables = 1.9); duplicated(c("a", "a"), incomparables = 1); unique(1:3, incomparables = NaN)
#-- unique-nmax
unique(1:3, nmax = NA); unique(c(1, 2, 1), nmax = 1)
#-- unique-error-nmax
unique(1:3, nmax = 0)
#-- duplicated-error-nmax
duplicated(1:3, nmax = -1)
#-- order-method
order(c(2, 1), method = "shell"); order(c(2, 1), method = "radix"); order(c(2, 1), method = "auto"); order(c("b", "a"), method = "shell")
#-- order-error-method
order(c(2, 1), method = "bogus")
#-- order-error-method-na
order(c(2, 1), method = NA)
#-- order-error-method-length
order(c(2, 1), method = c("radix", "shell"))
#-- incomparables-logical
match(TRUE, TRUE, incomparables = 0.5); unique(c(TRUE, TRUE), incomparables = 0.5); duplicated(c(FALSE, FALSE), incomparables = 0.5); duplicated(c(FALSE, FALSE), incomparables = 0)
#-- nmax-coercion
duplicated(1:3, nmax = -Inf); unique(c(1, 1), nmax = 1.5)
#-- unique-error-nmax-half
unique(1:3, nmax = 0.5)
#-- order-method-default
order(3:1, method = NULL); order(3:1, method = c("auto", "shell", "radix")); order(3:1, method = "rad")
#-- order-error-method-two
order(3:1, method = c("auto", "shell"))
#-- order-error-method-named-choices
order(3:1, method = c(x = "auto", y = "shell", z = "radix"))
#-- order-error-method-empty-names
m <- c("auto", "shell", "radix"); names(m) <- c("", "", ""); order(3:1, method = m)
#-- order-error-method-matrix
order(3:1, method = matrix(c("auto", "shell", "radix"), 1))
#-- order-method-matrix-one
order(3:1, method = matrix("shell", 1))
#-- order-method-named-scalar
order(3:1, method = c(x = "a"))
#-- kernel-plan-pins
unique(c(0, -0, NA, NaN, NA, NaN)); match(c(-0, NaN, NA), c(NA, 0, NaN)); order(c(2, 1, 2, 1), decreasing = TRUE); order(c(0, -0, NA, NaN, 1)); order(c(0, -0, NA, NaN, 1), na.last = FALSE)
cumsum(c(1, NaN, 2, NA, 3)); sum(c(2147483647L, 1L)); typeof(sum(c(2147483647L, 1L))); mean(c(NaN, NA)); mean(c(NA, NaN))
#-- order-str-punct
x <- c("a1", "a10", "a2", "a-1", "a 1", "_a", "a_", ".a"); x[order(x)]; order(x); order(x, decreasing = TRUE); sort(x); sort(x, decreasing = TRUE)
#-- order-str-punct-case
x <- c("B_", "b.", "A-", "a_", "b_", "a-"); order(x); sort(x); order(x, c(2, 1, 2, 1, 2, 1))
#-- range-str-punct
range(c("_a", ".a", "a-1", "a_")); max(c("_a", ".a")); min(c("a_", "a-1")); max("a_", "a-1", na.rm = TRUE)
#-- order-str-accents
order(c("e", "é", "f", "E", "è", "ê", "d"))
#-- order-str-accents-case
x <- c("Éa", "ea", "éa", "Ea", "eb"); x[order(x)]
#-- sort-str-accent
sort(c("é", "e"))
#-- max-str-accent
max(c("é", "e"))
#-- incomparables-na-and-nan
N <- complex(real = NaN, imaginary = 0); M <- complex(real = 0, imaginary = NaN); P <- complex(real = NA, imaginary = 1)
xs <- list(c(1, 1, NA, NA, NaN, NaN), c(NaN, NA, NaN, NA, 1), c(NA, NaN, NA, NaN))
incs <- list(c(NA, NaN), c(NaN, NA), c(NaN, NA, NaN), c(NA, 1, NaN))
for (x in xs) for (inc in incs) { print(duplicated(x, incomparables = inc)); print(duplicated(x, fromLast = TRUE, incomparables = inc)); print(unique(x, incomparables = inc)) }
cx <- c(NA_complex_, N, P, M, NA_complex_, N, P, M, 1i, 1i)
for (inc in list(c(NA, NaN), c(NaN, NA), c(N, M), c(M, N), c(NA_complex_, M))) print(duplicated(cx, incomparables = inc))
print(match(c(1, 2), c(2, 1), incomparables = c(NA, NaN))); print(match(c(1, 3, 4), c(3, NaN, NA, 1, 2), incomparables = c(NaN, NA, 2)))
print(match(1i, 1i, incomparables = c(N, M))); print(c(1, 2) %in% c(NA, NaN, 2))
