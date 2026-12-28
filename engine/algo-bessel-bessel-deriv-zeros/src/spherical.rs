//! Spherical Bessel functions and Riccati-Bessel functions.
use crate::order::{shifted, Kind};
use crate::scaled::{T, U};
use crate::{finish, Error, Status, Value, MAX_DEGREE};
use Kind::*;

type Stop<'a> = &'a dyn Fn() -> bool;

/// j_n, i_n by DLMF 10.53.1, 10.53.3 for x^2 <= 2n + 3, where the terms fall by 1/2 or more from the start
fn series(kind: Kind, n: u64, x: f64, stop: Stop) -> T {
    let mut p = T::new(1.0, 0.0);
    for i in 1..=n {
        // (up to millions of quotients for a large x)
        if i % 4096 == 0 && stop() {
            return p;
        }
        p = p.mul(x, 0.0).div((2 * i + 1) as f64);
        if p.e < -5000 {
            // (below every double after all factors: only the sign counts)
            return T { err: p.m, ..p };
        }
    }
    let z = if kind == J { -x * x / 2.0 } else { x * x / 2.0 };
    let (mut t, mut s) = (1.0, 1.0);
    for i in 1..60u64 {
        t *= z / (i as f64 * (2 * (n + i) + 1) as f64);
        s += t;
        if t.abs() < 1e-18 {
            break;
        }
    }
    p.mul(s, 5.0)
}

/// The spherical function of degree n for 0 < x < infinity: sqrt(pi/(2x)) C_(n + 1/2)(x), DLMF 10.47.3-4, 10.47.7, 10.47.9
fn sph(kind: Kind, n: u64, x: f64, stop: Stop) -> T {
    let c = shifted(kind, n as f64 + 0.5, 0, x);
    if matches!(kind, J | I) && x * x <= (2 * n + 3) as f64 && c.to_f64().abs() < 1e-290 {
        return series(kind, n, x, stop);
    }
    // (the root of x has an exponent of its own: pi/(2x) may overflow)
    c.mul(std::f64::consts::FRAC_PI_2.sqrt(), 2.0).div(x.sqrt()).mul(1.0, 1.0)
}

/// Its derivative by DLMF 10.51.2 and 10.51.5, in the form that does not cancel for small x
fn sph1(kind: Kind, n: u64, x: f64, stop: Stop) -> T {
    let f = |n| sph(kind, n, x, stop);
    let nf = n as f64;
    match kind {
        J if n == 0 => f(1).neg(),
        J => f(n).mul(nf, 0.0).div(x).sub(f(n + 1)),
        I if n == 0 => f(1),
        I => f(n).mul(nf, 0.0).div(x).add(f(n + 1)),
        Y | K if n == 0 => f(1).neg(),
        Y => {
            let c = f(n).mul(nf + 1.0, 0.0).div(x);
            if c.m.is_finite() { f(n - 1).sub(c) } else { c.neg() }
        }
        K => f(n - 1).add(f(n).mul(nf + 1.0, 0.0).div(x)).neg(),
    }
}

/// Spherical j_n (`Kind::J`), y_n (`Y`), i_n = i^(1)_n (`I`), k_n (`K`, with the factor pi/2) or the first derivative
pub fn spherical(kind: Kind, n: u64, x: f64, derivative: bool) -> Value {
    value(kind, n, x, derivative, &|| false)
}
/// `spherical`, which `stop` can end with `Error::Cancelled`: it is asked where a single value takes long, not in every call
pub fn spherical_or_stop(kind: Kind, n: u64, x: f64, derivative: bool, stop: &dyn Fn() -> bool) -> Result<Value, Error> {
    crate::unless_stopped(stop, |stop| value(kind, n, x, derivative, stop))
}
fn value(kind: Kind, n: u64, x: f64, derivative: bool, stop: Stop) -> Value {
    if x.is_nan() {
        return Value::nan(Status::Nan);
    }
    if n > MAX_DEGREE {
        return Value::nan(Status::TooLarge);
    }
    let exact = |value: f64| Value { value, error: 0.0, status: Status::Ok };
    let pole = |value: f64| Value { value, error: 0.0, status: Status::Pole };
    let flip = match kind {
        J | I | K => (n % 2 != 0) != derivative,
        Y => (n % 2 == 0) != derivative,
    } && x < 0.0;
    let inf = f64::INFINITY;
    if x == 0.0 {
        return match (kind, derivative) {
            (J | I, false) => exact(if n == 0 { 1.0 } else { 0.0 }),
            (J | I, true) => if n == 1 { Value { value: 1.0 / 3.0, error: U / 3.0, status: Status::Ok } } else { exact(0.0) },
            (Y, false) | (K, true) => pole(-inf),
            (Y, true) | (K, false) => pole(inf),
        };
    }
    if x.is_infinite() {
        return match kind {
            I => exact(if flip { -inf } else { inf }),
            K if x < 0.0 => exact(if derivative { inf } else { -inf }),
            _ => exact(0.0),
        };
    }
    let get = |kind| if derivative { sph1(kind, n, x.abs(), stop) } else { sph(kind, n, x.abs(), stop) };
    let v = get(kind);
    if kind == K && x < 0.0 {
        // DLMF 10.47.17 with 10.47.11: k_n(-t) = -pi i_n(t) - (-1)^n k_n(t)
        let i = get(I).mul(std::f64::consts::PI, 1.0).neg();
        return finish(i.add(v.sign(n % 2 == 0)).sign(derivative));
    }
    finish(v.sign(flip))
}

/// y and t y are both beyond the doubles, with room to spare
fn huge(y: T, t: f64) -> bool {
    !y.m.is_finite() || y.e > 1100 && y.mul(t, 0.0).e > 1100
}

/// S_k(x) = x j_k(x) or C_k(x) = x y_k(x) (SciPy's sign; DLMF's C is the negative) for k = 0..=n, and their derivatives.
/// `stop` is asked once for every k; true ends the call with `Error::Cancelled`.
pub fn riccati(second: bool, n: usize, x: f64, stop: &dyn Fn() -> bool) -> Result<(Vec<Value>, Vec<Value>), Error> {
    if n as u64 > MAX_DEGREE {
        return Err(Error::TooLarge);
    }
    let mut out = (crate::list(n + 1)?, crate::list(n + 1)?);
    let kind = if second { Y } else { J };
    let t = x.abs();
    if !(t > 0.0 && t < f64::INFINITY) {
        for k in 0..=n {
            if k % 65536 == 65535 && stop() {
                return Err(Error::Cancelled);
            }
            let v = |value: f64, status| Value { value, error: 0.0, status };
            let (a, b) = if x.is_nan() {
                (Value::nan(Status::Nan), Value::nan(Status::Nan))
            } else if t > 0.0 {
                (Value::nan(Status::Domain), Value::nan(Status::Domain))
            } else if !second {
                (v(0.0, Status::Ok), v(if k == 0 { 1.0 } else { 0.0 }, Status::Ok))
            } else if k == 0 {
                (v(-1.0, Status::Ok), v(0.0, Status::Ok))
            } else {
                (v(f64::NEG_INFINITY, Status::Pole), v(f64::INFINITY, Status::Pole))
            };
            out.0.push(a);
            out.1.push(b);
        }
        return Ok(out);
    }
    // x j_k(x) has the parity k + 1, x y_k(x) the parity k
    let mut before = sph(J, 0, t, &|| false); // y_-1 = j_0
    let mut now = sph(kind, 0, t, &|| false);
    for k in 0..=n as u64 {
        if stop() {
            return Err(Error::Cancelled);
        }
        let flip = x < 0.0 && (k % 2 == 0) != second;
        let next = if second && k == n as u64 { T::ZERO } else { sph(kind, k + 1, t, &|| false) };
        let kf = k as f64;
        let d = if second && !now.m.is_finite() {
            now.neg()
        } else if second {
            before.mul(t, 0.0).sub(if k == 0 { T::ZERO } else { now.mul(kf, 0.0) })
        } else {
            now.mul(kf + 1.0, 0.0).sub(next.mul(t, 0.0))
        };
        out.0.push(finish(now.mul(t, 0.0).sign(flip)));
        out.1.push(finish(d.sign(flip != (x < 0.0))));
        if second && kf >= t + 1.0 && huge(now, t) && now.e > before.e {
            // from here on |y_k| increases (SPEC.md, Spherical functions): all that follows is beyond the doubles too
            for k in k + 1..=n as u64 {
                if stop() {
                    return Err(Error::Cancelled);
                }
                let flip = x < 0.0 && k % 2 != 0;
                let v = |negative: bool| Value { value: if negative { f64::NEG_INFINITY } else { f64::INFINITY }, error: f64::INFINITY, status: Status::Overflow };
                out.0.push(v(!flip));
                out.1.push(v(flip != (x < 0.0)));
            }
            return Ok(out);
        }
        before = now;
        now = next;
    }
    Ok(out)
}
