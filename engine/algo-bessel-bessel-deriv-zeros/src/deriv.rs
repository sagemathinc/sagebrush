//! Derivatives of any order of J, Y, I, K, H1, H2.
use crate::order::{shifted, sincos_pi, within, Kind};
use crate::scaled::T;
use crate::{finish, Complex, Error, Status, Value, MAX_DERIVATIVE, MAX_ORDER};
use Kind::*;

type Stop<'a> = &'a dyn Fn() -> bool;

/// binom(k, i) 2^-k for i = 0..=k with their errors in units of 2^-53 (relative)
fn weights(k: usize) -> (Vec<f64>, f64) {
    if k <= 128 {
        let mut row = vec![1u128; k + 1];
        for n in 1..=k {
            for i in (1..n).rev() {
                row[i] += row[i - 1];
            }
        }
        let p = 2f64.powi(-(k as i32));
        return (row.iter().map(|&c| c as f64 * p).collect(), if k > 56 { 1.0 } else { 0.0 });
    }
    let mut w = vec![2f64.powi(-(k as i32)); k + 1];
    for i in 1..=k / 2 {
        w[i] = w[i - 1] * (k + 1 - i) as f64 / i as f64;
        w[k - i] = w[i];
    }
    (w, k as f64)
}

/// DLMF 10.6.7 and 10.29.5
fn by_orders(kind: Kind, nu: f64, x: f64, k: usize, stop: Stop) -> T {
    let (w, ulps) = weights(k);
    let mut s = T::ZERO;
    let mut beyond: Option<(f64, T)> = None;
    // (enough for every finite sum of K and I, and for Y where the other way is the worse one: SPEC.md, Derivatives)
    let most = 2 * k as i64 + 64;
    for (i, &w) in w.iter().enumerate() {
        // (for k = 1000 some tenths of a second)
        if i % 16 == 15 && stop() {
            return s;
        }
        let shift = 2 * i as i64 - k as i64;
        let c = within(kind, nu, shift, x, most).sign(matches!(kind, J | Y) && i % 2 != 0);
        if c.m.is_finite() {
            s = s.add(c.mul(w, ulps));
            continue;
        }
        // beyond every scale kept: the largest order decides
        let a = (nu + shift as f64).abs();
        if c.m.is_nan() || beyond.is_none_or(|(b, t)| a > b && !t.m.is_nan()) {
            beyond = Some((a, c));
        }
    }
    beyond.map_or(s, |b| b.1).sign(kind == K && k % 2 != 0)
}

/// Bessel's equation differentiated (SPEC.md, Derivatives), from C and C'
fn by_equation(nu: f64, x: f64, k: usize, c0: T, c1: T) -> T {
    let (xx, v) = (T::new(x, 0.0), T::new(nu, 0.0));
    let q = xx.sub(v).div(x).times(xx.add(v).div(x));
    // d[i] = C^(j - 2 + i)
    let mut d = [T::ZERO, T::ZERO, c0, c1];
    for j in 0..k - 1 {
        let j = j as f64;
        let a = d[3].mul(2.0 * j + 1.0, 0.0).div(x);
        let b = d[2].times(q.add(T::new(j * j, 0.0).div(x).div(x)));
        let c = d[1].mul(2.0 * j, 0.0).div(x);
        let e = d[0].mul(j * (j - 1.0), 0.0).div(x).div(x);
        d = [d[1], d[2], d[3], a.add(b).add(c).add(e).neg()];
    }
    d[3]
}

/// C^(k) for 0 < x < infinity
pub(crate) fn positive(kind: Kind, nu: f64, x: f64, k: usize, stop: Stop) -> T {
    if k == 0 {
        return shifted(kind, nu, 0, x);
    }
    if matches!(kind, I | K) || k > 1 && x < 1e-100 {
        return by_orders(kind, nu, x, k, stop);
    }
    let (c0, up, down) = (shifted(kind, nu, 0, x), shifted(kind, nu, 1, x), shifted(kind, nu, -1, x));
    let r = c0.mul(nu, 0.0).div(x);
    // DLMF 10.6.1-2: three forms of C'
    let mut c1 = down.sub(up).mul(0.5, 0.0);
    for c in [r.sub(up), down.sub(r)] {
        if c.fine() && (!c1.fine() || c.better(c1)) {
            c1 = c;
        }
    }
    if !c1.fine() {
        return by_orders(kind, nu, x, k, stop);
    }
    if k == 1 {
        return c1;
    }
    let s = by_orders(kind, nu, x, k, stop);
    let e = by_equation(nu, x, k, c0, c1);
    if e.fine() && (!s.fine() || e.better(s)) { e } else { s }
}

fn at_zero(kind: Kind, nu: f64, k: usize) -> Value {
    let inf = |negative: bool| Value { value: if negative { f64::NEG_INFINITY } else { f64::INFINITY }, error: 0.0, status: Status::Pole };
    let zero = Value { value: 0.0, error: 0.0, status: Status::Ok };
    let odd = k % 2 != 0;
    match kind {
        J | I if nu == nu.trunc() => {
            // the one term of 10.6.7, 10.29.5 with the order 0
            let i = (k as f64 - nu) / 2.0;
            if i < 0.0 || i > k as f64 || i != i.trunc() {
                return zero;
            }
            let (w, ulps) = weights(k);
            let v = w.get(i as usize).copied().unwrap_or(0.0);
            Value { value: if kind == J && i % 2.0 != 0.0 { -v } else { v }, error: (ulps + 1.0) * v * crate::scaled::U, status: Status::Ok }
        }
        // x^(nu - k)/Gamma(nu - k + 1)
        J | I => if nu > k as f64 { zero } else { inf((nu.floor() - k as f64) % 2.0 == 0.0) },
        Y => {
            let (s, c) = sincos_pi(nu);
            if nu >= 0.0 || c != 0.0 {
                return inf(!odd != (nu < 0.0 && c < 0.0));
            }
            // Y_-a = sin(pi a) J_a
            let v = at_zero(J, -nu, k);
            Value { value: if s > 0.0 { -v.value } else { v.value }, ..v }
        }
        K => inf(odd),
    }
}

/// The k-th derivative of J, Y, I or K of order nu at x
pub fn derivative(kind: Kind, nu: f64, x: f64, k: usize) -> Value {
    value(kind, nu, x, k, &|| false)
}
/// `derivative`, which `stop` can end with `Error::Cancelled`: it is asked where a single value takes long, not in every call
pub fn derivative_or_stop(kind: Kind, nu: f64, x: f64, k: usize, stop: &dyn Fn() -> bool) -> Result<Value, Error> {
    crate::unless_stopped(stop, |stop| value(kind, nu, x, k, stop))
}
fn value(kind: Kind, nu: f64, x: f64, k: usize, stop: Stop) -> Value {
    if nu.is_nan() || x.is_nan() {
        return Value::nan(Status::Nan);
    }
    if nu.is_infinite() {
        return Value::nan(Status::Domain);
    }
    let int = nu == nu.trunc();
    if x < 0.0 {
        if !(int && matches!(kind, J | I)) {
            return Value::nan(Status::Domain);
        }
        let v = value(kind, nu, -x, k, stop);
        return if (nu % 2.0 != 0.0) != (k % 2 != 0) { Value { value: -v.value, ..v } } else { v };
    }
    if nu.abs() > MAX_ORDER || k > MAX_DERIVATIVE {
        return Value::nan(Status::TooLarge);
    }
    if x == 0.0 {
        return at_zero(kind, nu, k);
    }
    if x.is_infinite() {
        return Value { value: if kind == I { f64::INFINITY } else { 0.0 }, error: 0.0, status: Status::Ok };
    }
    finish(positive(kind, nu, x, k, stop))
}

/// The k-th derivative of the Hankel function H1 = J + iY (`second` false) or H2 = J - iY at x, for x < 0 on the side
/// arg x = pi (the principal branch); the limit from the right at x = 0
pub fn hankel_derivative(second: bool, nu: f64, x: f64, k: usize) -> Complex {
    hankel(second, nu, x, k, &|| false)
}
/// `hankel_derivative`, which `stop` can end, as in `derivative_or_stop`
pub fn hankel_derivative_or_stop(second: bool, nu: f64, x: f64, k: usize, stop: &dyn Fn() -> bool) -> Result<Complex, Error> {
    crate::unless_stopped(stop, |stop| hankel(second, nu, x, k, stop))
}
fn hankel(second: bool, nu: f64, x: f64, k: usize, stop: Stop) -> Complex {
    if !(x < 0.0) || !nu.is_finite() || nu.abs() > MAX_ORDER || k > MAX_DERIVATIVE {
        let (re, im) = (value(J, nu, x, k, stop), value(Y, nu, x, k, stop));
        return Complex { re, im: if second { Value { value: -im.value, ..im } } else { im } };
    }
    if x.is_infinite() {
        let z = Value { value: 0.0, error: 0.0, status: Status::Ok };
        return Complex { re: z, im: z };
    }
    let a = nu.abs();
    let (j, y) = (positive(J, a, -x, k, stop), positive(Y, a, -x, k, stop));
    let part = |a: f64, b: f64| {
        let t = |v: T, f: f64| if f == 0.0 { T::ZERO } else { v.mul(f, 5.0) };
        // (if both are beyond every scale kept, Y is by far the larger)
        let v = if b != 0.0 && !y.m.is_finite() { t(y, b) } else { t(j, a).add(t(y, b)) };
        finish(v.sign(k % 2 != 0))
    };
    // DLMF 10.11.1-2 with m = 1, x = e^(i pi) t; for nu = -a < 0 times e^(i pi a) or e^(-i pi a), 10.4.6
    if nu < 0.0 {
        let (s, c) = sincos_pi(2.0 * a);
        return if second { Complex { re: part(2.0 + c, -s), im: part(-s, -c) } } else { Complex { re: part(-1.0, 0.0), im: part(0.0, 1.0) } };
    }
    let (s, c) = sincos_pi(nu);
    if second {
        Complex { re: part(3.0 * c, -s), im: part(s, -c) }
    } else {
        Complex { re: part(-c, s), im: part(s, c) }
    }
}
