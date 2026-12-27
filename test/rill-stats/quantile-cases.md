# Recorded results
Each block: the program, then what R 4.5.3 printed. Errors and warnings are shown as R prints them; the call in the header is the program's own.

## quantile()

### 1
```r
quantile(c(3, 1, 4, 1, 5, 9, 2, 6))
```
```
  0%  25%  50%  75% 100%
1.00 1.75 3.50 5.25 9.00
```

### 2
```r
quantile(c(2, 4, 6, 8, 10, 12, 14), 0.9)
```
```
 90%
12.8
```

### 3
```r
quantile(1:10)
```
```
   0%   25%   50%   75%  100%
 1.00  3.25  5.50  7.75 10.00
```

### 4
```r
quantile(c(1.5, 2.5, 10, 7), probs = c(0.1, 0.9))
```
```
10% 90%
1.8 9.1
```

### 5
```r
quantile(1:10); quantile(c(1.5, 2.5, 10, 7), probs = c(0.1, 0.9)); quantile(c(TRUE, FALSE, TRUE))
```
```
   0%   25%   50%   75%  100%
 1.00  3.25  5.50  7.75 10.00
10% 90%
1.8 9.1
  0%  25%  50%  75% 100%
 0.0  0.5  1.0  1.0  1.0
```

### 6
```r
quantile(1:3, 0.5, names = FALSE, digits = 0); quantile(1:3, numeric(0), digits = 0); quantile(1:3, 1/3); quantile(1:3, c(NA, NaN, 1/3))
```
```
[1] 2
numeric(0)
33.33333%
 1.666667
                    33.33333%
       NA       NaN  1.666667
```

### 7
```r
quantile(numeric(0)); quantile(numeric(0), names = FALSE); quantile(NULL); quantile(c(1, NA), na.rm = TRUE)
```
```
  0%  25%  50%  75% 100%
  NA   NA   NA   NA   NA
[1] NA NA NA NA NA
  0%  25%  50%  75% 100%
  NA   NA   NA   NA   NA
  0%  25%  50%  75% 100%
   1    1    1    1    1
```

### 8
```r
quantile(c(-Inf, Inf), 0.5); quantile(c(-Inf, 1, Inf)); quantile(c(1, Inf, Inf), 0.75, type = 6)
```
```
50%
NaN
  0%  25%  50%  75% 100%
-Inf -Inf    1  Inf  Inf
75%
Inf
```

### 9
```r
quantile(c(a = 1, b = 5, c = 3)); quantile(matrix(1:6, 2))
```
```
  0%  25%  50%  75% 100%
   1    2    3    4    5
  0%  25%  50%  75% 100%
1.00 2.25 3.50 4.75 6.00
```

### 10
```r
p <- c(0, 1e-10, 1e-5, 0.0123456789, 1/3, 0.5, 2/3, 0.99999999, 1)
names(quantile(1:10, p)); names(quantile(1:10, p, digits = 3)); names(quantile(1:10, p, digits = 12))
```
```
[1] "0%"          "0.00000001%" "0.001%"      "1.234568%"   "33.33333%"
[6] "50%"         "66.66667%"   "100%"        "100%"
[1] "0%"          "0.00000001%" "0.001%"      "1.23%"       "33.3%"
[6] "50%"         "66.7%"       "100%"        "100%"
[1] "0%"             "0.00000001%"    "0.001%"         "1.23456789%"
[5] "33.3333333333%" "50%"            "66.6666666667%" "99.999999%"
[9] "100%"
```

### 11
```r
quantile(1:3, digits = 1); names(quantile(1:3, c(0.255, 0.995, 0.333, 0.05, 0.125, 0.9995, 0.0123), digits = 1)); names(quantile(1:3, c(0.255, 0.0123), digits = 2)); quantile(1:3, 0.5, digits = 2.5)
```
```
  0%  25%  50%  75% 100%
 1.0  1.5  2.0  2.5  3.0
[1] "26%"  "100%" "33%"  "5%"   "12%"  "100%" "1%"
[1] "26%"  "1.2%"
50%
  2
```

### 12
```r
quantile(1:10, c(NA, 0.5, NaN)); quantile(1:5, probs = numeric(0)); quantile(1:5, probs = NULL)
```
```
    50%
 NA 5.5 NaN
numeric(0)
numeric(0)
```

### 13
```r
quantile(1:5, -2.2e-14); quantile(1:5, 1 + 2.2e-14)
```
```
0%
 1
100%
   5
```

### 14
```r
quantile(c("b", "a", "d", "c"), type = 1); quantile(c("b", "a", NA), c(0.5, NA, NaN), type = 3, na.rm = TRUE); quantile(character(0), c(0.5, NaN), type = 1)
```
```
  0%  25%  50%  75% 100%
 "a"  "a"  "b"  "c"  "d"
  50%
  "a"    NA "NaN"
  50%
   NA "NaN"
```

### 15
```r
x <- c(2, 4, 4, 5, 7, 9, 10, 12, 15); p <- c(0.1, 0.25, 0.5, 0.75, 0.9)
quantile(x, p, type = 1); quantile(x, p, type = 2); quantile(x, p, type = 3); quantile(x, p, type = 4); quantile(x, p, type = 5)
quantile(x, p, type = 6); quantile(x, p, type = 7); quantile(x, p, type = 8); quantile(x, p, type = 9)
```
```
10% 25% 50% 75% 90%
  2   4   7  10  15
10% 25% 50% 75% 90%
  2   4   7  10  15
10% 25% 50% 75% 90%
  2   4   5  10  12
  10%   25%   50%   75%   90%
 2.00  4.00  6.00  9.75 12.30
 10%  25%  50%  75%  90%
 2.8  4.0  7.0 10.5 13.8
10% 25% 50% 75% 90%
  2   4   7  11  15
 10%  25%  50%  75%  90%
 3.6  4.0  7.0 10.0 12.6
      10%       25%       50%       75%       90%
 2.533333  4.000000  7.000000 10.666667 14.200000
   10%    25%    50%    75%    90%
 2.600  4.000  7.000 10.625 14.100
```

### 16
```r
x <- c(-3.5, 0.25, 1, 1, 8); p <- c(0, 0.2, 0.3, 0.5, 0.8, 1)
quantile(x, p, 1, names = FALSE); quantile(x, p, 2, names = FALSE); quantile(x, p, 3, names = FALSE); quantile(x, p, 4, names = FALSE)
quantile(x, p, 5, names = FALSE); quantile(x, p, 6, names = FALSE); quantile(x, p, 7, names = FALSE); quantile(x, p, 8, names = FALSE)
quantile(x, p, 9, names = FALSE)
```
```
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
[1] -3.5 -0.5  0.4  1.0  2.4  8.0
```

## IQR()

### 17
```r
f <- factor(c("b", "a", "b"))
IQR(f)
```
```
[1] 0.5
```

### 18
```r
o <- factor(c("lo", "hi", "lo"), levels = c("lo", "hi"), ordered = TRUE)
IQR(o)
```
```
[1] 0.5
```

### 19
```r
IQR(1:10); IQR(c(1, NA, 5), na.rm = TRUE); IQR(1:10, type = 1); IQR(numeric(0)); IQR(c(TRUE, FALSE)); IQR(factor(1:3))
```
```
[1] 4.5
[1] 2
[1] 5
[1] NA
[1] 0.5
[1] 1
```

## summary(), which takes its quartiles from your function

### 20
```r
summary(c(3, 1, 4, 1, 5, 9, 2, 6))
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
  1.000   1.750   3.500   3.875   5.250   9.000
```

### 21
```r
summary(c(1.5, Inf)); summary(c(-Inf, Inf, NaN, 1))
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
    1.5     Inf     Inf     Inf     Inf     Inf
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
   -Inf    -Inf       1     NaN     Inf     Inf       1
```

### 22
```r
summary(c(TRUE, FALSE, TRUE, NA))
```
```
   Mode   FALSE    TRUE    NA's
logical       1       2       1
```

### 23
```r
summary(5)
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
      5       5       5       5       5       5
```

### 24
```r
summary(c(1e-10, 1, 2, NA)); summary(c(1.5, NA, NA)); summary(c(NA_real_, NA)); summary(c(NaN, 1)); summary(c(1, 3, NA, NaN))
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
    0.0     0.5     1.0     1.0     1.5     2.0       1
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
    1.5     1.5     1.5     1.5     1.5     1.5       2
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
     NA      NA      NA     NaN      NA      NA       2
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
      1       1       1       1       1       1       1
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.    NA's
    1.0     1.5     2.0     2.0     2.5     3.0       2
```

### 25
```r
summary(c(1, 2, 3, 4, 100)); summary(1:10); summary(c(1.23456789, 2)); summary(c(31.4159, 2.718, 1.414)); summary(c(10.5, 2000.25, 3))
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
      1       2       3      22       4     100
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
   1.00    3.25    5.50    5.50    7.75   10.00
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
  1.235   1.426   1.617   1.617   1.809   2.000
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
  1.414   2.066   2.718  11.849  17.067  31.416
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
   3.00    6.75   10.50  671.25 1005.38 2000.25
```

### 26
```r
summary(1:3, quantile.type = 1); summary(c(1, 2, 3, 4), quantile.type = 6)
```
```
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
      1       1       2       2       3       3
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
   1.00    1.25    2.50    2.50    3.75    4.00
```

### 27
```r
summary(data.frame(a = 1:4), quantile.type = 1); summary(data.frame(a = c(2, 9, 4, 7, 1), b = 1:5), quantile.type = 6)
```
```
       a
 Min.   :1.0
 1st Qu.:1.0
 Median :2.0
 Mean   :2.5
 3rd Qu.:3.0
 Max.   :4.0
       a             b
 Min.   :1.0   Min.   :1.0
 1st Qu.:1.5   1st Qu.:1.5
 Median :4.0   Median :3.0
 Mean   :4.6   Mean   :3.0
 3rd Qu.:8.0   3rd Qu.:4.5
 Max.   :9.0   Max.   :5.0
```

### 28
```r
summary(data.frame(x = 1:4, y = c(2.5, 3, 4, 10)))
```
```
       x              y
 Min.   :1.00   Min.   : 2.500
 1st Qu.:1.75   1st Qu.: 2.875
 Median :2.50   Median : 3.500
 Mean   :2.50   Mean   : 4.875
 3rd Qu.:3.25   3rd Qu.: 5.500
 Max.   :4.00   Max.   :10.000
```

### 29
```r
summary(data.frame(a = c(1, NA, 3))); summary(data.frame(a = c(1, 2, NA), b = c("x", "y", "z"), f = factor(c("u", "v", "u")), l = c(TRUE, NA, FALSE)))
```
```
       a
 Min.   :1.0
 1st Qu.:1.5
 Median :2.0
 Mean   :2.0
 3rd Qu.:2.5
 Max.   :3.0
 NA's   :1
       a             b             f         l
 Min.   :1.00   Length:3           u:2   Mode :logical
 1st Qu.:1.25   Class :character   v:1   FALSE:1
 Median :1.50   Mode  :character         TRUE :1
 Mean   :1.50                            NA's :1
 3rd Qu.:1.75
 Max.   :2.00
 NA's   :1
```

### 30
```r
m <- lm(mpg ~ wt, data = mtcars); m; summary(m)
```
```
Call:
lm(formula = mpg ~ wt, data = mtcars)

Coefficients:
(Intercept)           wt
     37.285       -5.344


Call:
lm(formula = mpg ~ wt, data = mtcars)

Residuals:
    Min      1Q  Median      3Q     Max
-4.5432 -2.3647 -0.1252  1.4096  6.8727

Coefficients:
            Estimate Std. Error t value Pr(>|t|)
(Intercept)  37.2851     1.8776  19.858  < 2e-16 ***
wt           -5.3445     0.5591  -9.559 1.29e-10 ***
---
Signif. codes:  0 ‘***’ 0.001 ‘**’ 0.01 ‘*’ 0.05 ‘.’ 0.1 ‘ ’ 1

Residual standard error: 3.046 on 30 degrees of freedom
Multiple R-squared:  0.7528,	Adjusted R-squared:  0.7446
F-statistic: 91.38 on 1 and 30 DF,  p-value: 1.294e-10
```
