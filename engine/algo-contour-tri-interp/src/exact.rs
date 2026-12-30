//! Signed areas and volumes: exact signs, and values with a known error.
//! Error bounds: SPEC.md, section 7.

pub(crate) const U: f64 = f64::EPSILON / 2.0;

/// 2^e for -1022 <= e <= 1023, and 0 or infinity beyond.
#[inline]
pub(crate) fn pow2(e: i32) -> f64 {
    if e < -1022 {
        0.0
    } else if e > 1023 {
        f64::INFINITY
    } else {
        f64::from_bits(((e + 1023) as u64) << 52)
    }
}

/// x * 2^e, with intermediate results in range.
pub(crate) fn ldexp(mut x: f64, mut e: i32) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let mut k = 0;
    while e > 1000 && k < 8 {
        x *= pow2(1000);
        e -= 1000;
        k += 1;
    }
    while e < -1000 && k < 8 {
        x *= pow2(-1000);
        e += 1000;
        k += 1;
    }
    x * pow2(e)
}

/// The binary exponent: 2^e <= |x| < 2^(e+1) for normal x; about -1074 below.
pub(crate) fn exponent(x: f64) -> i32 {
    ((x.to_bits() >> 52) & 0x7ff) as i32 - 1023
}

/// x = m * 2^e with 1 <= |m| < 2, for finite x other than 0.
pub(crate) fn split_exponent(x: f64) -> (f64, i32) {
    if x == 0.0 || !x.is_finite() {
        return (x, 0);
    }
    let (x, low) = if x.abs() < f64::MIN_POSITIVE { (x * pow2(100), 100) } else { (x, 0) };
    let e = exponent(x);
    (x * pow2(-(e / 2)) * pow2(-(e - e / 2)), e - low)
}

/// a * b * 2^e, out of range only if the result is.
pub(crate) fn times(a: f64, b: f64, e: i32) -> f64 {
    let ((a, ea), (b, eb)) = (split_exponent(a), split_exponent(b));
    ldexp(a * b, ea + eb + e)
}

#[inline]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let bv = x - a;
    let av = x - bv;
    (x, (a - av) + (b - bv))
}

#[inline]
fn two_diff(a: f64, b: f64) -> (f64, f64) {
    two_sum(a, -b)
}

#[inline]
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let hi = c - (c - a);
    (hi, a - hi)
}

#[inline]
pub(crate) fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let (ah, al) = split(a);
    let (bh, bl) = split(b);
    (p, al * bl - (((p - ah * bh) - al * bh) - ah * bl))
}

/// A number m * 2^e with |error| <= err * 2^e.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Approx {
    pub m: f64,
    pub e: i32,
    pub err: f64,
}

const LIMBS: usize = 104;
/// Exponent of the lowest bit of the accumulator: 3 * 1074.
const LOW: i32 = 3222;

/// An exact sum of products of up to three f64, as two nonnegative integers.
struct Sum {
    l: [[u64; LIMBS]; 2],
}

fn decode(x: f64) -> (bool, u64, i32) {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let fr = b & ((1u64 << 52) - 1);
    if ex == 0 {
        (x < 0.0, fr, -1074)
    } else {
        (x < 0.0, fr | (1u64 << 52), ex - 1075)
    }
}

impl Sum {
    fn new() -> Sum {
        Sum { l: [[0; LIMBS]; 2] }
    }

    /// Add (or subtract) x*y*z.  All finite.
    fn add(&mut self, minus: bool, x: f64, y: f64, z: f64) {
        let (nx, mx, ex) = decode(x);
        let (ny, my, ey) = decode(y);
        let (nz, mz, ez) = decode(z);
        if mx == 0 || my == 0 || mz == 0 {
            return;
        }
        let p = mx as u128 * my as u128; // < 2^106
        let lo = (p as u64) as u128 * mz as u128;
        let hi = (p >> 64) * mz as u128 + (lo >> 64); // < 2^96
        let w = [lo as u64, hi as u64, (hi >> 64) as u64];
        let sh = (ex + ey + ez + LOW) as usize; // 0 ..= 6135
        let (at, bit) = (sh / 64, sh % 64);
        let side = usize::from(minus ^ nx ^ ny ^ nz);
        let l = &mut self.l[side];
        let mut carry: u128 = 0;
        let mut prev = 0u64;
        for (i, a) in l[at..].iter_mut().enumerate() {
            let cur = if i < 3 { w[i] } else { 0 };
            let part = if bit == 0 { cur } else { (cur << bit) | (prev >> (64 - bit)) };
            prev = cur;
            let s = *a as u128 + part as u128 + carry;
            *a = s as u64;
            carry = s >> 64;
            if i >= 3 && carry == 0 {
                break;
            }
        }
    }

    /// The sum with relative error below 2^-52, and its exact sign.
    fn value(&self) -> Approx {
        let mut top = LIMBS;
        while top > 0 && self.l[0][top - 1] == self.l[1][top - 1] {
            top -= 1;
        }
        if top == 0 {
            return Approx { m: 0.0, e: 0, err: 0.0 };
        }
        let neg = self.l[0][top - 1] < self.l[1][top - 1];
        let (big, small) = if neg { (&self.l[1], &self.l[0]) } else { (&self.l[0], &self.l[1]) };
        let mut d = [0u64; LIMBS];
        let mut borrow = false;
        for i in 0..top {
            let (x, b1) = big[i].overflowing_sub(small[i]);
            let (x, b2) = x.overflowing_sub(borrow as u64);
            d[i] = x;
            borrow = b1 || b2;
        }
        while top > 1 && d[top - 1] == 0 {
            top -= 1;
        }
        let hi = d[top - 1];
        let lo = if top > 1 { d[top - 2] } else { 0 };
        let z = hi.leading_zeros();
        let lead = if z == 0 { hi } else { (hi << z) | (lo >> (64 - z)) };
        let m = lead as f64;
        let e = 64 * (top as i32 - 1) - z as i32 - LOW;
        Approx { m: if neg { -m } else { m }, e, err: m * 4.0 * U }
    }
}

type P2 = [f64; 2];
type P3 = [f64; 3];

/// Stage 1: `Some` if the sign is certain.
#[inline(always)]
fn area_fast(a: P2, b: P2, c: P2) -> Option<Approx> {
    let l = (a[0] - c[0]) * (b[1] - c[1]);
    let r = (a[1] - c[1]) * (b[0] - c[0]);
    let s = l.abs() + r.abs();
    let d = l - r;
    if d.abs() > 4.0 * U * s && (pow2(-900)..=pow2(1000)).contains(&s) {
        Some(Approx { m: d, e: 0, err: 5.0 * U * s })
    } else {
        None
    }
}

/// Stage 2.
fn area_double(a: P2, b: P2, c: P2) -> Option<Approx> {
    let (h1, t1) = two_diff(a[0], c[0]);
    let (h2, t2) = two_diff(b[1], c[1]);
    let (h3, t3) = two_diff(a[1], c[1]);
    let (h4, t4) = two_diff(b[0], c[0]);
    if (h1 == 0.0 || h2 == 0.0) && (h3 == 0.0 || h4 == 0.0) {
        // a difference of finite numbers rounds to zero only if it is zero
        return Some(Approx { m: 0.0, e: 0, err: 0.0 });
    }
    let ok = |h: f64| h == 0.0 || (pow2(-400)..=pow2(400)).contains(&h.abs());
    if !(ok(h1) && ok(h2) && ok(h3) && ok(h4)) {
        return None;
    }
    let (p, pe) = two_prod(h1, h2);
    let (q, qe) = two_prod(h3, h4);
    let s = p.abs() + q.abs();
    let (x, y) = two_diff(p, q);
    if t1 == 0.0 && t2 == 0.0 && t3 == 0.0 && t4 == 0.0 {
        let m = if p == q { pe - qe } else { x + (y + (pe - qe)) };
        let certain = m == 0.0 && p == q || m != 0.0 && (p == q || (m > 0.0) == (p > q));
        if certain {
            return Some(Approx { m, e: 0, err: 4.0 * U * m.abs() + 4.0 * U * U * s });
        }
        return None;
    }
    let ps = pe + (h1 * t2 + t1 * h2);
    let qs = qe + (h3 * t4 + t3 * h4);
    let m = x + (y + (ps - qs));
    if m.abs() > 64.0 * U * U * s {
        Some(Approx { m, e: 0, err: 32.0 * U * U * s + 2.0 * U * m.abs() })
    } else {
        None
    }
}

/// Stage 3.
#[cold]
fn area_exact(a: P2, b: P2, c: P2) -> Approx {
    let mut s = Sum::new();
    s.add(false, a[0], b[1], 1.0);
    s.add(true, a[0], c[1], 1.0);
    s.add(true, c[0], b[1], 1.0);
    s.add(true, a[1], b[0], 1.0);
    s.add(false, a[1], c[0], 1.0);
    s.add(false, c[1], b[0], 1.0);
    s.value()
}

/// Twice the signed area of a, b, c with the exact sign.  Finite input.
#[inline]
pub(crate) fn area(a: P2, b: P2, c: P2) -> Approx {
    match area_fast(a, b, c) {
        Some(v) => v,
        None => area_double(a, b, c).unwrap_or_else(|| area_exact(a, b, c)),
    }
}

/// The same with an error of at most 2^-48 of the value.
pub(crate) fn area_rel(a: P2, b: P2, c: P2) -> Approx {
    if let Some(v) = area_fast(a, b, c) {
        if v.err <= pow2(-48) * v.m.abs() {
            return v;
        }
    }
    if let Some(v) = area_double(a, b, c) {
        if v.err <= pow2(-48) * v.m.abs() {
            return v;
        }
    }
    area_exact(a, b, c)
}

/// The weights of a point q in the closed triangle p: nonnegative, exact
/// zeros, each within 2^-45 of the exact ratio.
#[inline]
pub(crate) fn weights(p: &[P2; 3], q: P2) -> [f64; 3] {
    let o = [area(p[1], p[2], q), area(p[2], p[0], q), area(p[0], p[1], q)];
    let d = o[0].m + o[1].m + o[2].m;
    let err = o[0].err.max(o[1].err).max(o[2].err);
    if o[0].e == 0 && o[1].e == 0 && o[2].e == 0 && err <= pow2(-48) * d && (pow2(-900)..=pow2(1001)).contains(&d) {
        return [o[0].m / d, o[1].m / d, o[2].m / d];
    }
    weights_slow(p, q)
}

#[cold]
fn weights_slow(p: &[P2; 3], q: P2) -> [f64; 3] {
    let o = [area_rel(p[1], p[2], q), area_rel(p[2], p[0], q), area_rel(p[0], p[1], q)];
    normalise(o)
}

/// m_i 2^e_i / sum, for nonnegative numbers.
fn normalise<const K: usize>(o: [Approx; K]) -> [f64; K] {
    let top = o.iter().filter(|a| a.m != 0.0).map(|a| a.e + exponent(a.m)).max().unwrap_or(0);
    let v = o.map(|a| ldexp(a.m, a.e - top));
    let d: f64 = v.iter().sum();
    v.map(|x| x / d)
}

/// a / b for numbers with exponents.
pub(crate) fn ratio(a: Approx, b: Approx) -> f64 {
    ldexp(a.m / b.m, a.e - b.e)
}

/// a + b for two positive numbers with exponents.
pub(crate) fn add_positive(a: Approx, b: Approx) -> Approx {
    let e = (a.e + exponent(a.m)).max(b.e + exponent(b.m));
    Approx { m: ldexp(a.m, a.e - e) + ldexp(b.m, b.e - e), e, err: 0.0 }
}

/// The weights of any finite q, also outside, each with a relative error
/// below 2^-46.
pub(crate) fn weights_anywhere(p: &[P2; 3], q: P2) -> [f64; 3] {
    let d = area_rel(p[0], p[1], p[2]);
    [area_rel(p[1], p[2], q), area_rel(p[2], p[0], q), area_rel(p[0], p[1], q)].map(|a| ratio(a, d))
}

/// Six times the signed volume, det [a-d; b-d; c-d], with the exact sign.
#[inline]
pub(crate) fn volume(a: P3, b: P3, c: P3, d: P3) -> Approx {
    let (ax, ay, az) = (a[0] - d[0], a[1] - d[1], a[2] - d[2]);
    let (bx, by, bz) = (b[0] - d[0], b[1] - d[1], b[2] - d[2]);
    let (cx, cy, cz) = (c[0] - d[0], c[1] - d[1], c[2] - d[2]);
    let (p1, p2) = (by * cz, bz * cy);
    let (p3, p4) = (bz * cx, bx * cz);
    let (p5, p6) = (bx * cy, by * cx);
    let m = ax * (p1 - p2) + ay * (p3 - p4) + az * (p5 - p6);
    let s = ax.abs() * (p1.abs() + p2.abs()) + ay.abs() * (p3.abs() + p4.abs()) + az.abs() * (p5.abs() + p6.abs());
    let big = [ax, ay, az, bx, by, bz, cx, cy, cz].iter().fold(0.0f64, |v, x| v.max(x.abs()));
    if m.abs() > 10.0 * U * s && s >= pow2(-700) && big <= pow2(300) {
        return Approx { m, e: 0, err: 11.0 * U * s };
    }
    volume_exact(a, b, c, d)
}

#[cold]
pub(crate) fn volume_exact(a: P3, b: P3, c: P3, d: P3) -> Approx {
    if a == d || b == d || c == d || a == b || b == c || a == c {
        return Approx { m: 0.0, e: 0, err: 0.0 };
    }
    let mut s = Sum::new();
    for (minus, x, y, z) in [(false, a, b, c), (true, a, b, d), (false, a, c, d), (true, b, c, d)] {
        s.add(minus, x[0], y[1], z[2]);
        s.add(!minus, x[0], y[2], z[1]);
        s.add(minus, x[1], y[2], z[0]);
        s.add(!minus, x[1], y[0], z[2]);
        s.add(minus, x[2], y[0], z[1]);
        s.add(!minus, x[2], y[1], z[0]);
    }
    s.value()
}

/// Weights of q in a closed tetrahedron with signed volumes o (all of the
/// sign `s` or zero): nonnegative, within 2^-38.
pub(crate) fn weights3(p: &[P3; 4], q: P3, s: f64) -> [f64; 4] {
    let faces = |f: &dyn Fn(P3, P3, P3, P3) -> Approx| {
        [f(q, p[1], p[2], p[3]), f(p[0], q, p[2], p[3]), f(p[0], p[1], q, p[3]), f(p[0], p[1], p[2], q)].map(|a| Approx {
            m: if a.m == 0.0 { 0.0 } else { a.m * s },
            ..a
        })
    };
    let o = faces(&volume);
    let d = o[0].m + o[1].m + o[2].m + o[3].m;
    let err = o.iter().fold(0.0f64, |v, a| v.max(a.err));
    if o.iter().all(|a| a.e == 0) && err <= pow2(-42) * d && d >= pow2(-700) && d <= pow2(1000) {
        return o.map(|a| a.m / d);
    }
    normalise(faces(&volume_exact))
}

fn sign(x: f64) -> i32 {
    i32::from(x > 0.0) - i32::from(x < 0.0)
}

/// Exact sign of the area of a, b, c (1: counterclockwise); `None` if a
/// coordinate is NaN or infinite.
pub fn orient2d_sign(a: [f64; 2], b: [f64; 2], c: [f64; 2]) -> Option<i32> {
    let ok = [a, b, c].iter().flatten().all(|x| x.is_finite());
    ok.then(|| sign(area(a, b, c).m))
}

/// Exact sign of det [a-d; b-d; c-d]; `None` if a coordinate is NaN or infinite.
pub fn orient3d_sign(a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]) -> Option<i32> {
    let ok = [a, b, c, d].iter().flatten().all(|x| x.is_finite());
    ok.then(|| sign(volume(a, b, c, d).m))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rng(s: &mut u64) -> u64 {
        *s = s.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = *s;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }

    /// Small integers times a power of two: i128 gives the truth.
    #[test]
    fn stages_agree_with_integers() {
        let mut s = 7;
        let mut zeros = 0;
        for i in 0..40_000 {
            let bits = [2, 5, 20, 40][i % 4];
            let mut g = || (rng(&mut s) >> (64 - bits)) as i64 - (1 << (bits - 1));
            let p: [[i64; 2]; 3] = [[g(), g()], [g(), g()], [g(), g()]];
            let truth = (p[0][0] - p[2][0]) as i128 * (p[1][1] - p[2][1]) as i128
                - (p[0][1] - p[2][1]) as i128 * (p[1][0] - p[2][0]) as i128;
            for e in [0, -40, 390, -500, 900, -1074] {
                let q = p.map(|r| r.map(|x| ldexp(x as f64, e)));
                let ex = area_exact(q[0], q[1], q[2]);
                assert_eq!(sign(ex.m) as i128, truth.signum());
                assert_eq!(sign(area(q[0], q[1], q[2]).m) as i128, truth.signum());
                let rel = |a: Approx| (ldexp(a.m, a.e - 2 * e) - truth as f64).abs();
                assert!(rel(ex) <= 4.0 * U * (truth as f64).abs());
                if let Some(v) = area_double(q[0], q[1], q[2]) {
                    assert_eq!(sign(v.m) as i128, truth.signum());
                    assert!(rel(v) <= ldexp(v.err, -2 * e) + 2.0 * U * (truth as f64).abs());
                }
                if let Some(v) = area_fast(q[0], q[1], q[2]) {
                    assert!(rel(v) <= ldexp(v.err, -2 * e) + 2.0 * U * (truth as f64).abs());
                }
            }
            zeros += usize::from(truth == 0);
        }
        assert!(zeros > 200);
    }

    #[test]
    fn volumes_agree_with_integers() {
        let mut s = 9;
        let mut zeros = 0;
        for i in 0..25_000 {
            let bits = [2, 5, 20, 36][i % 4];
            let mut g = || (rng(&mut s) >> (64 - bits)) as i64 - (1 << (bits - 1));
            let p: [[i64; 3]; 4] = [[g(), g(), g()], [g(), g(), g()], [g(), g(), g()], [g(), g(), g()]];
            let r = |i: usize, j: usize| (p[i][j] - p[3][j]) as i128;
            let truth = r(0, 0) * (r(1, 1) * r(2, 2) - r(1, 2) * r(2, 1)) + r(0, 1) * (r(1, 2) * r(2, 0) - r(1, 0) * r(2, 2))
                + r(0, 2) * (r(1, 0) * r(2, 1) - r(1, 1) * r(2, 0));
            for e in [0, -300, 600, -1074] {
                let q = p.map(|r| r.map(|x| ldexp(x as f64, e)));
                for v in [volume(q[0], q[1], q[2], q[3]), volume_exact(q[0], q[1], q[2], q[3])] {
                    assert_eq!(sign(v.m) as i128, truth.signum());
                    let d = (ldexp(v.m, v.e - 3 * e) - truth as f64).abs();
                    assert!(d <= ldexp(v.err, -3 * e) + 2.0 * U * (truth as f64).abs());
                }
            }
            zeros += usize::from(truth == 0);
        }
        assert!(zeros > 200);
    }

    #[test]
    fn largest_and_smallest_numbers() {
        let m = f64::MAX;
        let t = f64::from_bits(1);
        assert!(area([m, -m], [m, m], [-m, -m]).m > 0.0);
        assert!(area([t, 0.0], [0.0, t], [0.0, 0.0]).m > 0.0);
        assert_eq!(area([m, m], [t, t], [-m, -m]).m, 0.0);
        assert!(area([m, m], [0.0, t], [-m, -m]).m > 0.0);
        assert!(area([m, m], [t, 0.0], [-m, -m]).m < 0.0);
        assert!(volume([m, 0.0, 0.0], [0.0, m, 0.0], [0.0, 0.0, m], [-m, -m, -m]).m > 0.0);
        assert!(volume([t, 0.0, 0.0], [0.0, t, 0.0], [0.0, 0.0, t], [0.0; 3]).m > 0.0);
        assert!(volume([m, m, m], [-m, -m, m], [t, t, 0.0], [0.0; 3]).m == 0.0);
    }
}
