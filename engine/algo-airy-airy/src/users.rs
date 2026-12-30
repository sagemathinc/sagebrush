//! The functions with the arguments and special values of SciPy and MATLAB. The status is dropped here: where a value could not be
//! found to its bound the result is NaN.
use crate::{Complex, Real, Scale, Status, C64};

fn real(r: Real) -> f64 {
    if r.status == Status::Uncertain { f64::NAN } else { r.value }
}
fn complex(c: Complex) -> C64 {
    if c.status != Status::Uncertain {
        return c.value;
    }
    let one = |v: f64, e: f64| if e <= v.abs() * 2.3e-16 { v } else { f64::NAN };
    C64::new(one(c.value.re, c.err.re), one(c.value.im, c.err.im))
}

/// `scipy.special`
pub mod scipy {
    use super::*;
    use crate::{Error, ZeroOf};

    const N: C64 = C64::new(f64::NAN, f64::NAN);

    /// (Ai, Ai', Bi, Bi'). NaN at an infinite x, as there.
    pub fn airy(x: f64) -> [f64; 4] {
        if x.is_infinite() { [f64::NAN; 4] } else { crate::airy_real(x, Scale::None).array().map(real) }
    }
    /// The same, scaled; the first two are NaN for x < 0.
    pub fn airye(x: f64) -> [f64; 4] {
        if x.is_infinite() { [f64::NAN; 4] } else { crate::airy_real(x, Scale::Exp).array().map(real) }
    }
    fn both(z: C64, scale: Scale) -> [C64; 4] {
        if z.re.is_infinite() || z.im.is_infinite() { [N; 4] } else { crate::airy(z, scale).array().map(complex) }
    }
    pub fn airy_c(z: C64) -> [C64; 4] {
        both(z, Scale::None)
    }
    pub fn airye_c(z: C64) -> [C64; 4] {
        both(z, Scale::Exp)
    }
    /// (int_0^x Ai, int_0^x Bi, int_0^x Ai(-t), int_0^x Bi(-t)); at an infinite x only the first is a number (at -inf the third), as there.
    pub fn itairy(x: f64) -> [f64; 4] {
        let v = crate::integrals(x);
        let n = f64::NAN;
        if x == f64::INFINITY {
            [v.ai.value, n, n, n]
        } else if x == f64::NEG_INFINITY {
            [n, n, v.ai_neg.value, n]
        } else {
            [v.ai, v.bi, v.ai_neg, v.bi_neg].map(real)
        }
    }
    fn four(of: ZeroOf, prime: ZeroOf, nt: usize, stop: &dyn Fn() -> bool) -> Result<[Vec<f64>; 4], Error> {
        if nt == 0 {
            return Err(Error::Range);
        }
        // (no lists of `Zero` beside the results: at most four vectors of nt doubles)
        let one = |of: ZeroOf| -> Result<[Vec<f64>; 2], Error> {
            let (mut x, mut v) = (Vec::new(), Vec::new());
            crate::zeros::each(of, nt, stop, |z| {
                if x.is_empty() {
                    crate::zeros::room(&mut x, nt)?;
                    crate::zeros::room(&mut v, nt)?;
                }
                x.push(real(z.x));
                v.push(real(z.value));
                Ok(())
            })?;
            Ok([x, v])
        };
        let ([a, da], [b, fb]) = (one(of)?, one(prime)?);
        Ok([a, b, fb, da])
    }
    /// (a, a', Ai(a'), Ai'(a)) for the first nt >= 1 zeros. `stop` is asked before each zero.
    pub fn ai_zeros(nt: usize, stop: &dyn Fn() -> bool) -> Result<[Vec<f64>; 4], Error> {
        four(ZeroOf::Ai, ZeroOf::AiPrime, nt, stop)
    }
    /// (b, b', Bi(b'), Bi'(b))
    pub fn bi_zeros(nt: usize, stop: &dyn Fn() -> bool) -> Result<[Vec<f64>; 4], Error> {
        four(ZeroOf::Bi, ZeroOf::BiPrime, nt, stop)
    }
}

/// MATLAB's `airy(k, z)` and `airy(k, z, 1)`.
pub mod matlab {
    use super::*;
    /// k = 0, 1, 2, 3: Ai, Ai', Bi, Bi'. `scaled`: Ai, Ai' times e^zeta, Bi, Bi' times e^(-|Re zeta|). None for another k.
    pub fn airy(k: u32, z: C64, scaled: bool) -> Option<C64> {
        let v = crate::airy(z, if scaled { Scale::Exp } else { Scale::None }).array();
        v.get(k as usize).map(|c| complex(*c))
    }
}
