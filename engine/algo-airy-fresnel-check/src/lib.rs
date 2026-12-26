//! Checks values and zeros of the Fresnel functions through w(z) = e^(-z^2) erfc(-iz), taken from the ball path of nu.sf-faddeeva:
//! C - iS = (1 - i)/2 (1 - e^(-i pi z^2/2) w((i - 1) sqrt(pi) z/2)) and its mirror image (DLMF 7.5.9). No power series, no asymptotic
//! series and no line of the crate that is checked.
use sagebrush_ball::{pi, Ball, CBall, Mag};
use std::cmp::Ordering;

type Parts = [f64; 2];
/// Exact products of doubles
const EXACT: u64 = 1 << 20;

fn d(x: f64) -> Option<Ball> {
    Ball::from_f64_exact(x)
}
fn i_times(z: &CBall) -> CBall {
    CBall::new(z.im.neg(), z.re.clone())
}
fn w(re: Ball, im: Ball, p: u64) -> Option<CBall> {
    sf_faddeeva::ball::eval(sf_faddeeva::Func::W, &CBall::new(re, im), p).ok()
}

/// Is |Im theta| = pi |xy| large enough to be held at 4096? (1304 pi = 4096.6; the bound is rounded up to 32 bits)
fn is_held(x: &Ball, y: &Ball) -> bool {
    x.mul(y, EXACT).upper_abs() >= Mag::from_u64(1304)
}

/// e^(-i theta) w(b), theta = pi z^2/2, and e^(i theta) w(a), for z = x + iy; |Im theta| is held at 4096 if it is larger (the flag).
/// Then x must be positive: with q = pi |xy|, the wave that grows is e^q w(b) for y > 0 and e^q w(a) for y < 0, and w is there at most 1
/// for |y| <= x, and 2 e^(-b^2) - w(-b) with |e^(-b^2)| = e^-q for |y| > x. So the held exponent changes a term of modulus 2 into a
/// smaller one, and the other wave stays below 1. For x < 0 it is the falling wave e^-q w that contains 2 e^(-b^2), of size e^q:
/// with e^-4096 for e^-q the 2 becomes 2 e^(q - 4096), which is larger than e^4096 from q = 8192 on.
fn waves(x: &Ball, y: &Ball, p: u64) -> Option<(CBall, CBall, bool)> {
    let (sum, dif) = (x.add(y, EXACT), x.sub(y, EXACT));
    let size = |b: &Ball| if b.upper_abs().is_zero() { 0 } else { b.upper_abs().top().max(0) as u64 };
    let q = p + 2 * size(x).max(size(y)) + 16;
    let k = pi(q).sqrt(q)?.mul_2exp(-1);
    let (u, v) = (sum.mul(&k, q), dif.mul(&k, q));
    let half = pi(q).mul_2exp(-1);
    let t = sum.mul(&dif, q).mul(&half, q);
    let mut e = x.mul(y, q).mul(&pi(q), q);
    let held = is_held(x, y);
    if held {
        e = Ball::from_i64(if e.is_positive() { 4096 } else { -4096 });
    }
    let turn = |t: &Ball, e: &Ball, w: CBall| Some(CBall::new(t.cos(p)?, t.sin(p)?).scale(&e.exp(p)?, p).mul(&w, p));
    let minus = turn(&t.neg(), &e, w(u.neg(), v.clone(), p)?)?;
    let plus = turn(&t, &e.neg(), w(v, u, p)?)?;
    Some((minus, plus, held))
}

/// C, S and C - iS from the waves; `held`: only signs and infinities count
fn values(x: &Ball, y: &Ball, p: u64) -> Option<([CBall; 3], bool)> {
    let (m, q, held) = waves(x, y, p)?;
    let one = CBall::real(Ball::one());
    // (1 - i)(1 - m)/2 and (1 + i)(1 - q)/2
    let (m, q) = (one.sub(&m, p), one.sub(&q, p));
    let minus = m.sub(&i_times(&m), p).mul_2exp(-1);
    let plus = q.add(&i_times(&q), p).mul_2exp(-1);
    let c = plus.add(&minus, p).mul_2exp(-1);
    let s = i_times(&minus.sub(&plus, p)).mul_2exp(-1);
    Some(([c, s, minus], held))
}

/// Is |value - exact| <= err, with an err of at most 0.502 units of the last place + 2^-1074, the right sign, and
/// infinite exactly when it must be? None: not decided at this precision.
fn part(exact: &Ball, value: f64, err: f64, held: bool) -> Option<bool> {
    if value.is_nan() || err.is_nan() || err < 0.0 {
        return Some(false);
    }
    if exact.contains_zero() {
        return if exact.is_exact() { Some(value == 0.0 && err == 0.0) } else { None };
    }
    let same_sign = value.is_sign_negative() == exact.is_negative();
    // 2^1024 - 2^970: from there on a double is infinite
    let edge = Ball::from_i64((1 << 54) - 1).mul_2exp(970);
    if held {
        // (a part far below its wave would not be decided by the held exponent)
        return if exact.lower_abs().top() > 1100 { Some(same_sign && value.is_infinite() && err == f64::INFINITY) } else { None };
    }
    match exact.abs().cmp(&edge)? {
        Ordering::Greater => return Some(same_sign && value.is_infinite() && err == f64::INFINITY),
        _ if value.is_infinite() => return Some(false),
        _ => {}
    }
    if !same_sign || err.is_infinite() {
        return Some(false);
    }
    let ulp = (value.abs().to_bits() + 1).min(f64::MAX.to_bits());
    let ulp = if ulp == value.abs().to_bits() { f64::MAX - f64::from_bits(ulp - 1) } else { f64::from_bits(ulp) - value.abs() };
    if err > 0.502 * ulp + f64::from_bits(1) {
        return Some(false);
    }
    let off = exact.sub(&d(value)?, EXACT).abs();
    let bound = d(err)?;
    match off.cmp(&bound) {
        Some(o) => Some(o != Ordering::Greater),
        // (touching the bound within the radius)
        None => None,
    }
}

/// All parts, at growing precision; a part that is never decided is refused.
fn all<const N: usize>(got: [(f64, f64); N], mut exact: impl FnMut(u64) -> Option<([Ball; N], bool)>) -> bool {
    let mut open = [true; N];
    for p in [160, 320, 640, 1280, 2560, 4090] {
        if let Some((e, held)) = exact(p) {
            for i in 0..N {
                if open[i] {
                    match part(&e[i], got[i].0, got[i].1, held) {
                        Some(false) => return false,
                        Some(true) => open[i] = false,
                        None => {}
                    }
                }
            }
        }
        if !open.contains(&true) {
            return true;
        }
    }
    false
}

/// C(z) and S(z) with their bounds, z = x + iy finite, off the axes or on them. The signs of parts that are exactly 0 are not looked at.
pub fn fresnel(x: f64, y: f64, c: Parts, c_err: Parts, s: Parts, s_err: Parts) -> bool {
    let (Some(a), Some(b)) = (d(x), d(y)) else { return false };
    let got = [(c[0], c_err[0]), (c[1], c_err[1]), (s[0], s_err[0]), (s[1], s_err[1])];
    // (beyond |z| = 1000 e^(-z^2) is out of reach outside |y| <= |x|: turned by C(z) = i conj C(y + ix), S(z) = -i conj S(y + ix))
    let turn = y.abs() > x.abs() && y.abs() > 1000.0;
    let (a, b) = if turn { (b, a) } else { (a, b) };
    let zero = x == 0.0 || y == 0.0;
    all(got, |p| {
        // C(-z) = -C(z), S(-z) = -S(z): from about |x| = 512 on for the size of the terms, and where the exponent is held (`waves`)
        let far = if a.is_negative() && (a.upper_abs().top() > 9 || is_held(&a, &b)) { -1 } else { 1 };
        let (u, v) = if far < 0 { (a.neg(), b.neg()) } else { (a.clone(), b.clone()) };
        let ([c, s, _], held) = values(&u, &v, p)?;
        let (mut c, mut s) = if far < 0 { (c.neg(), s.neg()) } else { (c, s) };
        if turn {
            c = CBall::new(c.im, c.re);
            s = CBall::new(s.im.neg(), s.re.neg());
        }
        if zero {
            // the parts that vanish on an axis, exactly
            let which = if y == 0.0 { [&mut c.im, &mut s.im] } else { [&mut c.re, &mut s.re] };
            for b in which {
                if !b.contains_zero() {
                    return None;
                }
                *b = Ball::zero();
            }
            if x == 0.0 && y == 0.0 {
                return Some(([Ball::zero(), Ball::zero(), Ball::zero(), Ball::zero()], false));
            }
        }
        Some(([c.re, c.im, s.re, s.im], held))
    })
}

/// w((1 + i) sqrt(pi) x/2), which is (g + i f)(1 - i), or with `modified` w(e^(i pi/4) x) = 2 K+(x)
fn on_line(x: &Ball, modified: bool, p: u64) -> Option<CBall> {
    let q = p + 2 * x.upper_abs().top().max(0) as u64 + 16;
    let k = if modified { Ball::from_i64(2).sqrt(q)? } else { pi(q).sqrt(q)? }.mul_2exp(-1);
    let a = x.mul(&k, q);
    if !x.is_negative() {
        return w(a.clone(), a, p);
    }
    // 2 e^(-a^2) - w(-a)
    let t = if modified { x.sqr(EXACT) } else { x.sqr(EXACT).mul(&pi(q).mul_2exp(-1), q) };
    let b = w(a.neg(), a.neg(), p)?;
    Some(CBall::new(t.cos(p)?, t.sin(p)?.neg()).mul_2exp(1).sub(&b, p))
}

/// f(x) and g(x), x finite.
pub fn auxiliary(x: f64, f: f64, f_err: f64, g: f64, g_err: f64) -> bool {
    let Some(b) = d(x) else { return false };
    if x == 0.0 {
        return [f, g] == [0.5; 2] && [f_err, g_err] == [0.0; 2];
    }
    all([(f, f_err), (g, g_err)], |p| {
        let w = on_line(&b, false, p)?;
        Some(([w.re.add(&w.im, p).mul_2exp(-1), w.re.sub(&w.im, p).mul_2exp(-1)], false))
    })
}

/// F+(x) and K+(x), x finite and not 0.
pub fn modified_plus(x: f64, f: Parts, f_err: Parts, k: Parts, k_err: Parts) -> bool {
    let Some(b) = d(x) else { return false };
    if x == 0.0 {
        return false;
    }
    all([(f[0], f_err[0]), (f[1], f_err[1]), (k[0], k_err[0]), (k[1], k_err[1])], |p| {
        let k = on_line(&b, true, p)?.mul_2exp(-1);
        // sqrt(pi) e^(i pi/4) e^(i x^2) K, sqrt(pi) e^(i pi/4) = (1 + i) sqrt(pi/2)
        let t = b.sqr(EXACT);
        let e = CBall::new(t.cos(p)?, t.sin(p)?).mul(&k, p);
        let f = e.add(&i_times(&e), p).scale(&pi(p).mul_2exp(-1).sqrt(p)?, p);
        Some(([f.re, f.im, k.re, k.im], false))
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    C,
    S,
    /// C - iS
    Difference,
}

/// The function on a rectangle.
fn on_box(kind: Kind, x: &Ball, y: &Ball, p: u64) -> Option<CBall> {
    if is_held(x, y) {
        return None;
    }
    let ([c, s, m], _) = values(x, y, p)?;
    Some(match kind { Kind::C => c, Kind::S => s, Kind::Difference => m })
}

/// The change of the argument of the function, in turns, along the segment from a to b (axis parallel), proved: the image of each
/// piece lies in a half plane without 0. None if the pieces get too small.
fn turns(kind: Kind, a: (&Ball, &Ball), b: (&Ball, &Ball), p: u64, depth: u32) -> Option<f64> {
    let z = on_box(kind, &Ball::hull(a.0, b.0), &Ball::hull(a.1, b.1), p);
    if z.is_some_and(|z| z.re.is_nonzero() || z.im.is_nonzero()) {
        let (u, v) = (on_box(kind, a.0, a.1, p)?, on_box(kind, b.0, b.1, p)?);
        let at = |z: &CBall| {
            // (scaled, so that no double overflows or underflows)
            let k = z.upper_abs().top();
            z.im.mul_2exp(-k).to_f64_approx().atan2(z.re.mul_2exp(-k).to_f64_approx())
        };
        let t = (at(&v) - at(&u)) / std::f64::consts::TAU;
        return Some(t - t.round());
    }
    if depth == 0 {
        return None;
    }
    let mid = |a: &Ball, b: &Ball| a.add(b, EXACT).mul_2exp(-1);
    let (mx, my) = (mid(a.0, b.0), mid(a.1, b.1));
    Some(turns(kind, a, (&mx, &my), p, depth - 1)? + turns(kind, (&mx, &my), b, p, depth - 1)?)
}

/// The number of zeros in the rectangle [x0, x1] x [y0, y1], by the argument principle. 0 <= |y| <= x is best.
///
/// An edge is halved until each piece is about as short as its distance from the nearest zero. A zero may be as near to a long edge
/// as 2^-16 of the short one (`zero`), so log2(long/short) + 16 halvings are needed, and a few more because the enclosure of a piece
/// is a square and not a segment. 24 are added. Only the pieces next to the zero are halved so often.
pub fn count(kind: Kind, x0: &Ball, x1: &Ball, y0: &Ball, y1: &Ball, p: u64) -> Option<i64> {
    let c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)];
    let length = |a: &Ball, b: &Ball| b.sub(a, EXACT).upper_abs();
    let (w, h) = (length(x0, x1), length(y0, y1));
    if w.is_zero() || h.is_zero() || w.is_inf() || h.is_inf() {
        return None;
    }
    let depth = 40 + (w.top() - h.top()).unsigned_abs().min(4000) as u32;
    let mut sum = 0.0;
    for i in 0..4 {
        sum += turns(kind, c[i], c[(i + 1) % 4], p, depth)?;
    }
    let n = sum.round();
    ((sum - n).abs() < 1e-6).then_some(n as i64)
}

/// The number of zeros in the square |x| < r, |y| < r, all of them with their multiplicity, r > 0. The symmetries leave one edge.
pub fn count_square(kind: Kind, r: f64) -> Option<i64> {
    let x = d(r).filter(Ball::is_positive)?;
    let (low, factor) = if kind == Kind::Difference { (x.neg(), 4.0) } else { (Ball::zero(), 8.0) };
    let sum = factor * turns(kind, (&x, &low), (&x, &x), 64, 14)?;
    let n = sum.round();
    ((sum - n).abs() < 1e-6).then_some(n as i64)
}

/// Is exactly one zero within (1 + 2^-16) err of z? (The rectangle is a little larger than claimed, since a zero may lie next to its edge.)
pub fn zero(kind: Kind, z: Parts, err: Parts) -> bool {
    if !z.iter().chain(&err).all(|v| v.is_finite()) || err.iter().any(|&e| e <= 0.0) {
        return false;
    }
    let ulp = |v: f64| f64::from_bits(v.abs().to_bits() + 1) - v.abs();
    if (0..2).any(|i| err[i] > 0.502 * ulp(z[i])) {
        return false;
    }
    let side = |i: usize, s: i64| Some(d(z[i])?.add(&d(err[i])?.mul_i64(s * 65537, EXACT).mul_2exp(-16), EXACT));
    // the function near its zero is a difference of terms of modulus 1: 2^-16 of the smaller bound has to be seen in it
    let small = d(err[0].min(err[1])).map_or(0, |b| b.upper_abs().top());
    let p = (80 - small).clamp(160, 4000) as u64;
    let count = || count(kind, &side(0, -1)?, &side(0, 1)?, &side(1, -1)?, &side(1, 1)?, p);
    count() == Some(1)
}
