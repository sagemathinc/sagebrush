//! MATLAB's and R's functions where they differ from SciPy's.

/// MATLAB: `nchoosek(n, k)` for scalars and `factorial(n)`, class double.
pub mod matlab {
    use crate::{ints, scipy, Error};

    /// `nchoosek(n, k)` for integers 0 <= k <= n, and whether MATLAB's documentation has it warn that the
    /// result may not be exact: here, whether the result is above flintmax = 2^53. The value is correctly rounded.
    pub fn nchoosek(n: f64, k: f64) -> Result<(f64, bool), Error> {
        if n.fract() != 0.0 || k.fract() != 0.0 {
            return Err(Error::NotInteger);
        }
        if n < 0.0 || k < 0.0 || k > n {
            return Err(Error::Domain);
        }
        let c = ints::comb(n, k);
        Ok((c, c > 9007199254740992.0))
    }
    /// `factorial(n)` for integers n >= 0; Inf from 171 on.
    pub fn factorial(n: f64) -> Result<f64, Error> {
        if n.fract() != 0.0 {
            return Err(Error::NotInteger);
        }
        if n < 0.0 { Err(Error::Domain) } else { Ok(scipy::gamma1(n)) }
    }
}

/// R: `choose(n, k)` and `factorial(x)`, each with the warning that R gives. NA is the caller's.
pub mod r {
    use crate::{ints, real, scipy};

    /// What R warns of.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub enum Warning {
        /// 'k' must be integer, rounded
        KRounded,
        /// NaNs produced
        NaNsProduced,
    }

    /// `choose(n, k)`: n(n-1)...(n-k+1)/k! for real n and k rounded to an integer; 0 for k < 0.
    pub fn choose(n: f64, k: f64) -> (f64, Option<Warning>) {
        if n.is_nan() || k.is_nan() {
            return (f64::NAN, None);
        }
        let j = k.round_ties_even();
        let warn = (k.is_finite() && (k - j).abs() > 1e-7).then_some(Warning::KRounded);
        let v = value(n, j);
        (v, if v.is_nan() { Some(Warning::NaNsProduced) } else { warn })
    }
    fn value(n: f64, k: f64) -> f64 {
        if k < 0.0 {
            return 0.0;
        }
        if k == 0.0 {
            return 1.0;
        }
        let sign = |v: f64| if k % 2.0 == 1.0 { -v } else { v };
        if k == f64::INFINITY {
            return if n > -1.0 && n < f64::INFINITY { 0.0 } else { f64::NAN };
        }
        if n.is_infinite() {
            return if n > 0.0 { n } else { sign(f64::INFINITY) };
        }
        if n.fract() == 0.0 {
            return if n < 0.0 {
                // (-1)^k C(k-n-1, k)
                sign(ints::repetition(-n, k))
            } else if k > n {
                0.0
            } else {
                ints::comb(n, k)
            };
        }
        real::binom(n, k)
    }
    /// `factorial(x)` = Gamma(x+1) for real x.
    pub fn factorial(x: f64) -> (f64, Option<Warning>) {
        let v = scipy::factorial_extended(x);
        (v, (v.is_nan() && !x.is_nan()).then_some(Warning::NaNsProduced))
    }
}
