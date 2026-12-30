# test_polynomial_matrix_forms: deviations from Sage 10.10

All lines but these are Sage's.

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3441 | `QQ[t] 8 smith_form \| [5] in Univariate Polynomial Ring in t over Rational Field` | `QQ[t] 8 smith_form \| [1] in Univariate Polynomial Ring in t over Rational Field` |
| 3443 | `QQ[t] 8 elementary_divisors \| [5]` | `QQ[t] 8 elementary_divisors \| [1]` |
| 3637 | `QQ[X,Y] 8 smith_form \| [5] in Multivariate Polynomial Ring in X, Y over Rational Field` | `QQ[X,Y] 8 smith_form \| [1] in Multivariate Polynomial Ring in X, Y over Rational Field` |
| 3639 | `QQ[X,Y] 8 elementary_divisors \| [5]` | `QQ[X,Y] 8 elementary_divisors \| [1]` |
| 3760 | `K[p] 8 smith_form \| [5] in Univariate Polynomial Ring in p over Number Field in r with defining polynomial x^2 - 2 with r = 1.414213562373095?` | `K[p] 8 smith_form \| [1] in Univariate Polynomial Ring in p over Number Field in r with defining polynomial x^2 - 2 with r = 1.414213562373095?` |
| 3762 | `K[p] 8 elementary_divisors \| [5]` | `K[p] 8 elementary_divisors \| [1]` |
| 3888 | `GF(7)[g] 8 smith_form \| [5] in Univariate Polynomial Ring in g over Finite Field of size 7` | `GF(7)[g] 8 smith_form \| [1] in Univariate Polynomial Ring in g over Finite Field of size 7` |
| 3890 | `GF(7)[g] 8 elementary_divisors \| [5]` | `GF(7)[g] 8 elementary_divisors \| [1]` |
| 4016 | `QQ(t) 8 smith_form \| [5] in Fraction Field of Univariate Polynomial Ring in t over Rational Field` | `QQ(t) 8 smith_form \| [1] in Fraction Field of Univariate Polynomial Ring in t over Rational Field` |
| 4018 | `QQ(t) 8 elementary_divisors \| [5]` | `QQ(t) 8 elementary_divisors \| [1]` |
