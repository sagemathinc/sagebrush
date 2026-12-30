//! The fast path: real arguments x, y, z >= 0, z (RD) > 0, y (RC) and p of either sign, in double-double.
//!
//! A `Some` result has a relative error below 2^-69 (SPEC.md, "Rounding, double-double"). `None`: an
//! argument is off the domain, not finite or not normalised, a forbidden zero, two zeros (RG allows them), a
//! nonzero argument below 2^-300 times the largest, or a result outside [2^-960, 2^1022]. Use the double or ball versions
//! there.

use crate::dd::{two_sum, Dw};
use crate::double::pow2;
use crate::Val;

/// Relative bound of every result.
const REL: f64 = 1.0 / (1u64 << 35) as f64 / (1u64 << 34) as f64;
const MAX_STEPS: u32 = 40;
/// 2^-9.5, rounded down: rho^8 is then small enough.
const RHO: f64 = 0.00138;

// (tools/series.py)
const C3: Dw = Dw::new(0.3333333333333333, 1.850371707708594e-17);
const C5: Dw = Dw::new(0.2, -1.1102230246251566e-17);
const C7: Dw = Dw::new(0.14285714285714285, 7.93016446160826e-18);
const C9: Dw = Dw::new(0.1111111111111111, 6.1679056923619804e-18);
const M1_10: Dw = Dw::new(-0.1, 5.551115123125783e-18);
const C1_14: Dw = Dw::new(0.07142857142857142, 3.96508223080413e-18);
const M3_14: Dw = Dw::new(-0.21428571428571427, -1.1895246692412391e-17);
const C1_6: Dw = Dw::new(0.16666666666666666, 9.25185853854297e-18);

fn half(x: Dw) -> Dw {
    Dw::new(0.5 * x.hi, 0.5 * x.lo)
}

/// floor(log2 x), x > 0 finite.
fn exponent(x: f64) -> i64 {
    let e = (x.to_bits() >> 52 & 0x7ff) as i64;
    if e == 0 { 63 - x.to_bits().leading_zeros() as i64 - 1074 } else { e - 1023 }
}

/// x 2^k for |k| <= 1100: exact unless a part leaves the normal range on the way down.
fn scale(x: Dw, k: i64) -> Dw {
    let (f, g) = (pow2(k / 2), pow2(k - k / 2));
    Dw::new(x.hi * f * g, x.lo * f * g)
}

/// The arguments times 4^-j, the largest in [1, 4); returns j too.
fn prepare<const N: usize>(v: [Dw; N], zeros: usize) -> Option<([Dw; N], i64)> {
    let mut max = 0.0f64;
    let mut count = 0;
    for x in &v {
        if !(x.hi.is_finite() && x.hi >= 0.0 && two_sum(x.hi, x.lo) == (x.hi, x.lo)) {
            return None;
        }
        max = max.max(x.hi);
        count += (x.hi == 0.0) as usize;
    }
    if count > zeros || max == 0.0 {
        return None;
    }
    let j = exponent(max).div_euclid(2);
    let w = v.map(|x| scale(x, -2 * j));
    // (tested after scaling: nothing below 2^-300, but for zeros; -0 becomes 0)
    if w.iter().zip(&v).any(|(s, x)| x.hi != 0.0 && s.hi < pow2(-300)) {
        return None;
    }
    Some((w.map(|x| if x.hi == 0.0 { Dw::ZERO } else { x }), j))
}

/// The next roots: sqrt(a+b) sqrt(a+c)/2 and so on.
fn step(a: Dw, b: Dw, c: Dw) -> (Dw, Dw, Dw) {
    let (ab, ac, bc) = ((a + b).sqrt(), (a + c).sqrt(), (b + c).sqrt());
    (half(ab * ac), half(ab * bc), half(ac * bc))
}

/// Whether max |1 - z/A| <= RHO, from the leading parts (which are off by far less than the margin in RHO).
fn close(v: &[(f64, f64)]) -> bool {
    let (mut s, mut w) = (0.0, 0.0);
    for (r, k) in v {
        s += k * r * r;
        w += k;
    }
    let a = s / w;
    v.iter().all(|(r, _)| (a - r * r).abs() <= RHO * a)
}

/// sum (-e)^k/(2k+1), |e| <= 1/64; 13 terms.
fn atan_series(e: Dw) -> Dw {
    let h = -e.hi;
    let mut t = 1.0 / 25.0;
    for d in [23.0, 21.0, 19.0, 17.0, 15.0, 13.0, 11.0] {
        t = 1.0 / d + h * t;
    }
    let n = e.neg();
    ((((C9 + h * t) * n + C7) * n + C5) * n + C3) * n + 1.0
}

/// RC from the roots; at the end RC(x, y) = RC(1, y/x)/sqrt(x).
fn rc_roots(mut a: Dw, mut b: Dw) -> Option<Dw> {
    for _ in 0..MAX_STEPS {
        let q = b.hi / a.hi;
        // (infinite for a = 0)
        if (q * q - 1.0).abs() <= 0.0156 {
            return Some(atan_series((b / a).sqr() - 1.0) / a);
        }
        let g = half(a + b);
        b = (b * g).sqrt();
        a = g;
    }
    None
}

/// RC(1, v)
fn rc_one(v: Dw) -> Option<Dw> {
    let e = v - 1.0;
    if e.hi.abs() <= 0.0156 { Some(atan_series(e)) } else { rc_roots(Dw::ONE, v.sqrt()) }
}

/// RF once the arguments are close: DLMF 19.36.1.
fn series_f(x: Dw, y: Dw, z: Dw) -> Dw {
    let a = (x + y + z) * C3;
    let (dx, dy) = ((a - x) / a, (a - y) / a);
    let dz = (dx + dy).neg();
    let xy = dx * dy;
    let (e2, e3) = (xy - dz.sqr(), xy * dz);
    let (g2, g3) = (e2.hi, e3.hi);
    let small = g2 * g2 / 24.0 - 3.0 / 44.0 * g2 * g3 - 5.0 / 208.0 * g2 * g2 * g2 + 3.0 / 104.0 * g3 * g3 + g2 * g2 * g3 / 16.0;
    (e2 * M1_10 + e3 * C1_14 + small + 1.0) / a.sqrt()
}

/// A^(-3/2) times the series of x, y, z, p, p: DLMF 19.36.2.
fn series_j(x: Dw, y: Dw, z: Dw, p: Dw) -> Dw {
    let a = (x + y + z + half(p) * 4.0) * C5;
    let (dx, dy, dz) = ((a - x) / a, (a - y) / a, (a - z) / a);
    let dp = half(dx + dy + dz).neg();
    let (xy, p2) = (dx * dy, dp.sqr());
    let e2 = xy + (dx + dy) * dz - p2 * 3.0;
    let xyz = xy * dz;
    let e3 = xyz + e2 * dp * 2.0 + p2 * dp * 4.0;
    let (g2, g3, t, q) = (e2.hi, e3.hi, xyz.hi, dp.hi);
    let g4 = (2.0 * t + g2 * q + 3.0 * q * q * q) * q;
    let g5 = t * q * q;
    let small = 9.0 / 88.0 * g2 * g2 - 3.0 / 22.0 * g4 - 9.0 / 52.0 * g2 * g3 + 3.0 / 26.0 * g5 - g2 * g2 * g2 / 16.0
        + 3.0 / 40.0 * g3 * g3 + 3.0 / 20.0 * g2 * g4 + 45.0 / 272.0 * g2 * g2 * g3 - 9.0 / 68.0 * (g3 * g4 + g2 * g5);
    (e2 * M3_14 + e3 * C1_6 + small + 1.0) / (a * a.sqrt())
}

/// RF and RD from the roots.
fn rf_rd(r: [Dw; 3], want_f: bool, want_d: bool) -> Option<(Dw, Dw)> {
    let [mut a, mut b, mut c] = r;
    let (mut f, mut d) = (None, None);
    let (mut sum, mut w) = (Dw::ZERO, 1.0);
    for _ in 0..MAX_STEPS {
        if want_f && f.is_none() && close(&[(a.hi, 1.0), (b.hi, 1.0), (c.hi, 1.0)]) {
            f = Some(series_f(a.sqr(), b.sqr(), c.sqr()));
        }
        if want_d && d.is_none() && close(&[(a.hi, 1.0), (b.hi, 1.0), (c.hi, 3.0)]) {
            let z = c.sqr();
            d = Some(series_j(a.sqr(), b.sqr(), z, z) * w + sum);
        }
        if f.is_some() >= want_f && d.is_some() >= want_d {
            return Some((f.unwrap_or(Dw::ZERO), d.unwrap_or(Dw::ZERO)));
        }
        if want_d && d.is_none() {
            sum = sum + Dw::from_f64(3.0 * w) / (c * (c + a) * (c + b));
        }
        w *= 0.25;
        (a, b, c) = step(a, b, c);
    }
    None
}

fn rj_roots(r: [Dw; 3], mut q: Dw) -> Option<Dw> {
    let [mut a, mut b, mut c] = r;
    let (mut sum, mut w) = (Dw::ZERO, 1.0);
    for _ in 0..MAX_STEPS {
        if close(&[(a.hi, 1.0), (b.hi, 1.0), (c.hi, 1.0), (q.hi, 2.0)]) {
            return Some(series_j(a.sqr(), b.sqr(), c.sqr(), q.sqr()) * w + sum);
        }
        // p > 2^8 x and x, y, z equal to 2^-40: SPEC.md, "Large p"
        if q.hi > 16.0 * a.hi && (a.hi - b.hi).abs().max((a.hi - c.hi).abs()) <= 2.2e-13 * a.hi {
            let (m, p) = ((a.sqr() + b.sqr() + c.sqr()) * C3, q.sqr());
            let r = m.sqrt();
            let s = Dw::ONE / r - rc_roots(r, q)?;
            return Some(s * (3.0 * w) / (p - m) + sum);
        }
        let d = (q + a) * (q + b) * (q + c);
        let pl = q.sqr() + a * b + (a + b) * c;
        let v = q * pl * 2.0 / d;
        sum = sum + rc_one(v)? * (6.0 * w) / d;
        w *= 0.25;
        (a, b, c) = step(a, b, c);
        q = half(pl.sqrt());
    }
    None
}

fn roots(v: [Dw; 3]) -> [Dw; 3] {
    v.map(|x| x.sqrt())
}

fn sorted(v: [Dw; 3]) -> [Dw; 3] {
    let [mut x, mut y, mut z] = v;
    if x > y {
        (x, y) = (y, x);
    }
    if y > z {
        (y, z) = (z, y);
    }
    if x > y {
        (x, y) = (y, x);
    }
    [x, y, z]
}

/// The principal value RJ(x, y, z, -q), x <= y <= z (Carlson 1995, eq. 33), unless the terms cancel by
/// more than a factor of 8: |sum| >= (t1 + t2 + t3)/8.
fn rj_pv([x, y, z]: [Dw; 3], q: Dw) -> Option<Dw> {
    let yq = y + q;
    let py = (z - y) * (y - x) / yq;
    let p = y + py;
    let r = roots([x, y, z]);
    let minus = rf_rd(r, true, false)?.0 * 3.0;
    let mut plus = Dw::ZERO;
    if py.hi != 0.0 {
        plus = py * rj_roots(r, p.sqrt())?;
    }
    if x.hi != 0.0 {
        let pq = p * q;
        let t = x * z + pq;
        plus = plus + r[0] * r[1] * r[2] / t.sqrt() * rc_roots(t.sqrt(), pq.sqrt())? * 3.0;
    }
    let s = plus - minus;
    if s.hi.abs() * 8.0 < plus.hi + minus.hi { None } else { Some(s / yq) }
}

/// 2 RG: z is the middle one, every term >= 0 (DLMF 19.21.10).
fn rg2(v: [Dw; 3]) -> Option<Dw> {
    let [x, z, y] = sorted(v);
    let [a, b, c] = roots([x, y, z]);
    if z.hi == 0.0 {
        return Some(b);
    }
    let (f, d) = rf_rd([a, b, c], true, true)?;
    Some(z * f + (z - x) * (y - z) * d * C3 + a * b / c)
}

// Results as (value, k): value 2^k.

type Scaled = Option<(Dw, i64)>;

fn rf_s(x: Dw, y: Dw, z: Dw) -> Scaled {
    let (v, j) = prepare([x, y, z], 1)?;
    Some((rf_rd(roots(v), true, false)?.0, -j))
}
fn rc_s(x: Dw, y: Dw) -> Scaled {
    if y.hi < 0.0 {
        // the principal value, Carlson 1995, eq. 21: every factor is positive
        let ([x, q], j) = prepare([x, y.neg()], 0)?;
        let s = x + q;
        return Some((x.sqrt() / s.sqrt() * rc_roots(s.sqrt(), q.sqrt())?, -j));
    }
    if y.hi == 0.0 {
        return None;
    }
    let ([x, y], j) = prepare([x, y], 1)?;
    Some((rc_roots(x.sqrt(), y.sqrt())?, -j))
}
fn rd_s(x: Dw, y: Dw, z: Dw) -> Scaled {
    if z.hi == 0.0 {
        return None;
    }
    let (v, j) = prepare([x, y, z], 1)?;
    Some((rf_rd(roots(v), false, true)?.1, -3 * j))
}
fn rj_s(x: Dw, y: Dw, z: Dw, p: Dw) -> Scaled {
    if p.hi < 0.0 {
        let ([x, y, z, q], j) = prepare([x, y, z, p.neg()], 1)?;
        return Some((rj_pv(sorted([x, y, z]), q)?, -3 * j));
    }
    if p.hi == 0.0 {
        return None;
    }
    let ([x, y, z, p], j) = prepare([x, y, z, p], 1)?;
    Some((rj_roots(roots([x, y, z]), p.sqrt())?, -3 * j))
}
fn rg_s(x: Dw, y: Dw, z: Dw) -> Scaled {
    let (v, j) = prepare([x, y, z], 2)?;
    Some((rg2(v)?, j - 1))
}

/// value 2^k, if that is well inside the normal range.
fn finish(r: Scaled) -> Option<Dw> {
    let (v, k) = r?;
    let e = exponent(v.hi.abs()) + k;
    if !(v.hi != 0.0 && v.is_finite() && (-960..=1021).contains(&e)) {
        return None;
    }
    // (|k| <= 1615: in three steps, each inside the range)
    let k3 = k / 3;
    let f = [pow2(k3), pow2(k3), pow2(k - 2 * k3)];
    Some(Dw::new(v.hi * f[0] * f[1] * f[2], v.lo * f[0] * f[1] * f[2]))
}

fn val(r: Scaled) -> Option<Val> {
    let v = finish(r)?;
    Some(Val { value: v.hi, err: (v.lo.abs() + 1.01 * REL * v.hi.abs()) * (1.0 + 4.0 * f64::EPSILON) })
}

pub fn rf(x: Dw, y: Dw, z: Dw) -> Option<Dw> {
    finish(rf_s(x, y, z))
}
pub fn rc(x: Dw, y: Dw) -> Option<Dw> {
    finish(rc_s(x, y))
}
/// RD(x, y, z) = RJ(x, y, z, z).
pub fn rd(x: Dw, y: Dw, z: Dw) -> Option<Dw> {
    finish(rd_s(x, y, z))
}
pub fn rj(x: Dw, y: Dw, z: Dw, p: Dw) -> Option<Dw> {
    finish(rj_s(x, y, z, p))
}
pub fn rg(x: Dw, y: Dw, z: Dw) -> Option<Dw> {
    finish(rg_s(x, y, z))
}

fn w(x: f64) -> Dw {
    Dw::from_f64(x)
}
pub(crate) fn rf_f64(x: f64, y: f64, z: f64) -> Option<Val> {
    val(rf_s(w(x), w(y), w(z)))
}
pub(crate) fn rc_f64(x: f64, y: f64) -> Option<Val> {
    val(rc_s(w(x), w(y)))
}
pub(crate) fn rd_f64(x: f64, y: f64, z: f64) -> Option<Val> {
    val(rd_s(w(x), w(y), w(z)))
}
pub(crate) fn rj_f64(x: f64, y: f64, z: f64, p: f64) -> Option<Val> {
    val(rj_s(w(x), w(y), w(z), w(p)))
}
pub(crate) fn rg_f64(x: f64, y: f64, z: f64) -> Option<Val> {
    val(rg_s(w(x), w(y), w(z)))
}
