//! `scipy.special`'s calls for real arguments: names and argument order of SciPy 1.18.1, plain doubles as results.
//! Differences are listed in SPEC.md.
use crate::{derivative, hankel_derivative, riccati, spherical, zeros, Error, Function, Kind};

/// (cut above MAX_DERIVATIVE, so that a large n is NaN also where usize has 32 bits)
fn order(n: i64) -> Result<usize, Error> {
    if n < 0 { Err(Error::Argument) } else { Ok(n.min(1 << 30) as usize) }
}
fn count(n: i64) -> Result<usize, Error> {
    if n < 0 { Err(Error::Argument) } else { usize::try_from(n).map_err(|_| Error::TooLarge) }
}
fn deriv(kind: Kind, v: f64, z: f64, n: i64) -> Result<f64, Error> {
    let n = order(n)?;
    // (SciPy: NaN at infinity, except for K)
    Ok(if z.is_infinite() && kind != Kind::K { f64::NAN } else { derivative(kind, v, z, n).value })
}
pub fn jvp(v: f64, z: f64, n: i64) -> Result<f64, Error> {
    deriv(Kind::J, v, z, n)
}
pub fn yvp(v: f64, z: f64, n: i64) -> Result<f64, Error> {
    deriv(Kind::Y, v, z, n)
}
pub fn ivp(v: f64, z: f64, n: i64) -> Result<f64, Error> {
    deriv(Kind::I, v, z, n)
}
pub fn kvp(v: f64, z: f64, n: i64) -> Result<f64, Error> {
    deriv(Kind::K, v, z, n)
}
fn hankel(second: bool, v: f64, z: f64, n: i64) -> Result<(f64, f64), Error> {
    let h = hankel_derivative(second, v, z, order(n)?);
    Ok(if z.is_infinite() || z == 0.0 { (f64::NAN, f64::NAN) } else { (h.re.value, h.im.value) })
}
/// (real part, imaginary part)
pub fn h1vp(v: f64, z: f64, n: i64) -> Result<(f64, f64), Error> {
    hankel(false, v, z, n)
}
/// (real part, imaginary part)
pub fn h2vp(v: f64, z: f64, n: i64) -> Result<(f64, f64), Error> {
    hankel(true, v, z, n)
}

fn list(f: Function, n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    if nt <= 0 {
        return Err(Error::Argument);
    }
    let nu = n.unsigned_abs();
    if nu as f64 > crate::MAX_ORDER {
        return Err(Error::TooLarge);
    }
    Ok(zeros(f, nu as f64, count(nt)?, stop)?.iter().map(|z| z.x).collect())
}
pub fn jn_zeros(n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    list(Function::J, n, nt, stop)
}
pub fn jnp_zeros(n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    list(Function::DJ, n, nt, stop)
}
pub fn yn_zeros(n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    list(Function::Y, n, nt, stop)
}
pub fn ynp_zeros(n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    list(Function::DY, n, nt, stop)
}
/// The zeros of J_n, J_n', Y_n, Y_n', in this order
pub fn jnyn_zeros(n: i64, nt: i64, stop: &dyn Fn() -> bool) -> Result<[Vec<f64>; 4], Error> {
    Ok([jn_zeros(n, nt, stop)?, jnp_zeros(n, nt, stop)?, yn_zeros(n, nt, stop)?, ynp_zeros(n, nt, stop)?])
}

fn sph(kind: Kind, n: i64, z: f64, derivative: bool) -> f64 {
    u64::try_from(n).map_or(f64::NAN, |n| spherical(kind, n, z, derivative).value)
}
pub fn spherical_jn(n: i64, z: f64, derivative: bool) -> f64 {
    sph(Kind::J, n, z, derivative)
}
pub fn spherical_yn(n: i64, z: f64, derivative: bool) -> f64 {
    sph(Kind::Y, n, z, derivative)
}
pub fn spherical_in(n: i64, z: f64, derivative: bool) -> f64 {
    sph(Kind::I, n, z, derivative)
}
pub fn spherical_kn(n: i64, z: f64, derivative: bool) -> f64 {
    sph(Kind::K, n, z, derivative)
}

/// (x j_k(x), its derivative) for k = 0..=n
pub fn riccati_jn(n: i64, x: f64, stop: &dyn Fn() -> bool) -> Result<(Vec<f64>, Vec<f64>), Error> {
    ric(false, n, x, stop)
}
/// (x y_k(x), its derivative) for k = 0..=n
pub fn riccati_yn(n: i64, x: f64, stop: &dyn Fn() -> bool) -> Result<(Vec<f64>, Vec<f64>), Error> {
    ric(true, n, x, stop)
}
fn ric(second: bool, n: i64, x: f64, stop: &dyn Fn() -> bool) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let (a, b) = riccati(second, count(n)?, x, stop)?;
    Ok((a.iter().map(|v| v.value).collect(), b.iter().map(|v| v.value).collect()))
}
