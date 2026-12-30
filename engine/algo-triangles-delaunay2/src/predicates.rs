//! The exact signs and the circumcentre. SPEC.md, section 4 has the error bounds.
use crate::exact::{align, pow2, Aligned, Big, Coord, Sum};

const U: f64 = f64::EPSILON / 2.0;
const TINY: f64 = f64::from_bits((1023 - 900) << 52); // 2^-900
type P<C> = [C; 2];

/// Decide from a value and a bound on its error.
#[inline(always)]
fn decide(v: f64, bound: f64) -> Option<i32> {
    // false for NaN; an infinite value has an infinite or NaN bound
    if v > bound {
        Some(1)
    } else if -v > bound {
        Some(-1)
    } else {
        None
    }
}

/// Multiply by a common power of two so that the largest absolute value is near 1 (exact but for underflow).
fn rescale<const K: usize>(d: [f64; K]) -> Option<[f64; K]> {
    let m = d.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if m == 0.0 || !m.is_finite() {
        return None;
    }
    let e = (m.to_bits() >> 52) as i64 - 1023; // -1023 for a subnormal
    let f = pow2((-e).clamp(-1000, 1000));
    // For e = 1023 the clamp leaves values below 2^24; the bound needs factors of at most 2, so once more.
    let g = if e > 1000 { pow2(1000 - e) } else { 1.0 };
    Some(d.map(|v| v * f * g))
}

#[inline(always)]
fn orient_f(d: [f64; 4]) -> (f64, f64) {
    let (l, r) = (d[0] * d[3], d[1] * d[2]);
    (l - r, 5.0 * U * (l.abs() + r.abs()))
}

/// Sign of the area of `abc`: 1 counterclockwise, 0 collinear, -1 clockwise. `safe`: all coordinates moderate.
#[inline(always)]
pub(crate) fn orient<C: Coord>(a: P<C>, b: P<C>, c: P<C>, safe: bool) -> i32 {
    // with c as the origin: (a - c) x (b - c)
    let d = [a[0].diff(c[0]), a[1].diff(c[1]), b[0].diff(c[0]), b[1].diff(c[1])];
    if safe {
        let (v, e) = orient_f(d);
        if let Some(s) = decide(v, e) {
            return s;
        }
        if e == 0.0 {
            return 0; // no underflow here, so every monomial is exactly 0
        }
    }
    orient_slow(a, b, c, d, safe)
}

#[cold]
#[inline(never)]
fn orient_slow<C: Coord>(a: P<C>, b: P<C>, c: P<C>, d: [f64; 4], safe: bool) -> i32 {
    if !safe {
        if let Some((v, e)) = rescale(d).map(orient_f) {
            if let Some(s) = decide(v, e + TINY) {
                return s;
            }
        }
    }
    match align([a[0], a[1], b[0], b[1], c[0], c[1]]) {
        Aligned::Small(v, _) => {
            let d = [v[0] - v[4], v[1] - v[5], v[2] - v[4], v[3] - v[5]];
            if d.iter().all(|x| x.unsigned_abs() < 1 << 62) {
                return (d[0] * d[3] - d[1] * d[2]).signum() as i32;
            }
            orient_big(d.map(Big::<8>::from_i128))
        }
        Aligned::Wide(v, _) => {
            let mut s = Sum::new();
            add_area(&mut s, 0, &v);
            s.sign()
        }
    }
}

/// Add `2^twice` times the doubled signed area of the triangle with coordinates `v`.
fn add_area(s: &mut Sum, twice: usize, v: &[(i64, usize); 6]) {
    for (i, j) in [(0, 1), (1, 2), (2, 0)] {
        s.term(false, twice, [v[2 * i], v[2 * j + 1]]);
        s.term(true, twice, [v[2 * j], v[2 * i + 1]]);
    }
}

fn orient_big(d: [Big<8>; 4]) -> i32 {
    d[0].mul(&d[3]).sub(&d[1].mul(&d[2])).sign()
}

#[inline(always)]
fn incircle_f(d: [f64; 6]) -> (f64, f64) {
    let [ax, ay, bx, by, cx, cy] = d;
    let (la, lb, lc) = (ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy);
    let (bc, cb) = (bx * cy, cx * by);
    let (ca, ac) = (cx * ay, ax * cy);
    let (ab, ba) = (ax * by, bx * ay);
    let v = la * (bc - cb) + lb * (ca - ac) + lc * (ab - ba);
    let p = la * (bc.abs() + cb.abs()) + lb * (ca.abs() + ac.abs()) + lc * (ab.abs() + ba.abs());
    (v, 12.0 * U * p)
}

/// For counterclockwise `abc`: 1 if `d` is strictly inside the circumcircle, 0 on it, -1 outside.
#[inline(always)]
pub(crate) fn incircle<C: Coord>(a: P<C>, b: P<C>, c: P<C>, d: P<C>, safe: bool) -> i32 {
    let f = [
        a[0].diff(d[0]),
        a[1].diff(d[1]),
        b[0].diff(d[0]),
        b[1].diff(d[1]),
        c[0].diff(d[0]),
        c[1].diff(d[1]),
    ];
    if safe {
        let (v, e) = incircle_f(f);
        if let Some(s) = decide(v, e) {
            return s;
        }
        if e == 0.0 {
            return 0; // no underflow here, so every monomial is exactly 0
        }
    }
    incircle_slow(a, b, c, d, f, safe)
}

#[cold]
#[inline(never)]
fn incircle_slow<C: Coord>(a: P<C>, b: P<C>, c: P<C>, d: P<C>, f: [f64; 6], safe: bool) -> i32 {
    if !safe {
        if let Some((v, e)) = rescale(f).map(incircle_f) {
            if let Some(s) = decide(v, e + TINY) {
                return s;
            }
        }
    }
    match align([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]) {
        Aligned::Small(v, _) => {
            let f = [v[0] - v[6], v[1] - v[7], v[2] - v[6], v[3] - v[7], v[4] - v[6], v[5] - v[7]];
            if f.iter().all(|x| x.unsigned_abs() < 1 << 30) {
                let [ax, ay, bx, by, cx, cy] = f;
                let v = (ax * ax + ay * ay) * (bx * cy - cx * by)
                    + (bx * bx + by * by) * (cx * ay - ax * cy)
                    + (cx * cx + cy * cy) * (ax * by - bx * ay);
                return v.signum() as i32;
            }
            incircle_big(f.map(Big::<8>::from_i128))
        }
        Aligned::Wide(v, _) => {
            // the determinant with rows (x, y, x^2 + y^2, 1), written out
            let mut s = Sum::new();
            for (neg, i, j, k) in [(true, 1, 2, 3), (false, 0, 2, 3), (true, 0, 1, 3), (false, 0, 1, 2)] {
                for (i, j, k) in [(i, j, k), (j, k, i), (k, i, j)] {
                    for w in [v[2 * i], v[2 * i + 1]] {
                        s.term(neg, 0, [w, w, v[2 * j], v[2 * k + 1]]);
                        s.term(!neg, 0, [w, w, v[2 * k], v[2 * j + 1]]);
                    }
                }
            }
            s.sign()
        }
    }
}

fn norm(x: &Big<8>, y: &Big<8>) -> Big<8> {
    x.mul(x).add(&y.mul(y))
}

fn cross(ax: &Big<8>, ay: &Big<8>, bx: &Big<8>, by: &Big<8>) -> Big<8> {
    ax.mul(by).sub(&bx.mul(ay))
}

fn incircle_big(f: [Big<8>; 6]) -> i32 {
    let [ax, ay, bx, by, cx, cy] = &f;
    let s = norm(ax, ay).mul(&cross(bx, by, cx, cy));
    let s = s.add(&norm(bx, by).mul(&cross(cx, cy, ax, ay)));
    s.add(&norm(cx, cy).mul(&cross(ax, ay, bx, by))).sign()
}

#[inline(always)]
fn dist_f(d: [f64; 4]) -> (f64, f64) {
    let (a, b) = (d[0] * d[0] + d[1] * d[1], d[2] * d[2] + d[3] * d[3]);
    (a - b, 6.0 * U * (a + b))
}

/// Sign of `|a - q| - |b - q|`.
#[inline(always)]
pub(crate) fn compare_distance<C: Coord>(q: P<C>, a: P<C>, b: P<C>, safe: bool) -> i32 {
    let d = [a[0].diff(q[0]), a[1].diff(q[1]), b[0].diff(q[0]), b[1].diff(q[1])];
    if safe {
        let (v, e) = dist_f(d);
        if let Some(s) = decide(v, e) {
            return s;
        }
        if e == 0.0 {
            return 0; // no underflow here, so every monomial is exactly 0
        }
    }
    compare_distance_slow(q, a, b, d, safe)
}

#[cold]
#[inline(never)]
fn compare_distance_slow<C: Coord>(q: P<C>, a: P<C>, b: P<C>, d: [f64; 4], safe: bool) -> i32 {
    if !safe {
        if let Some((v, e)) = rescale(d).map(dist_f) {
            if let Some(s) = decide(v, e + TINY) {
                return s;
            }
        }
    }
    match align([a[0], a[1], b[0], b[1], q[0], q[1]]) {
        Aligned::Small(v, _) => {
            let d = [v[0] - v[4], v[1] - v[5], v[2] - v[4], v[3] - v[5]].map(Big::<8>::from_i128);
            norm(&d[0], &d[1]).sub(&norm(&d[2], &d[3])).sign()
        }
        Aligned::Wide(v, _) => {
            // |a|^2 - |b|^2 - 2 q.a + 2 q.b
            let mut s = Sum::new();
            for i in 0..2 {
                let (a, b, q) = (v[i], v[2 + i], v[4 + i]);
                s.term(false, 0, [a, a]);
                s.term(true, 0, [b, b]);
                s.term(true, 1, [q, a]);
                s.term(false, 1, [q, b]);
            }
            s.sign()
        }
    }
}

/// Circumcentre of a counterclockwise triangle, each coordinate rounded once.
pub(crate) fn circumcentre<C: Coord>(a: P<C>, b: P<C>, c: P<C>) -> [f64; 2] {
    match align([a[0], a[1], b[0], b[1], c[0], c[1]]) {
        Aligned::Small(v, e) => centre_big(v.map(Big::<8>::from_i128), e),
        Aligned::Wide(v, e) => {
            // x = sum |a|^2 (by - cy) / D, y = sum |a|^2 (cx - bx) / D, cyclic; D = 2 sum (ax by - bx ay)
            let (mut d, mut nx, mut ny) = (Sum::new(), Sum::new(), Sum::new());
            add_area(&mut d, 1, &v);
            for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
                for w in [v[2 * i], v[2 * i + 1]] {
                    nx.term(false, 0, [w, w, v[2 * j + 1]]);
                    nx.term(true, 0, [w, w, v[2 * k + 1]]);
                    ny.term(false, 0, [w, w, v[2 * k]]);
                    ny.term(true, 0, [w, w, v[2 * j]]);
                }
            }
            let d = d.value();
            [nx.value().ratio_to_f64(&d, e), ny.value().ratio_to_f64(&d, e)]
        }
    }
}

fn centre_big(v: [Big<8>; 6], e: i64) -> [f64; 2] {
    let [ax, ay, bx, by, cx, cy] = &v;
    let (bx, by, cx, cy) = (bx.sub(ax), by.sub(ay), cx.sub(ax), cy.sub(ay));
    let d = cross(&bx, &by, &cx, &cy).shl(1);
    let (lb, lc) = (norm(&bx, &by), norm(&cx, &cy));
    let nx = ax.mul(&d).add(&cross(&cy, &by, &lc, &lb));
    let ny = ay.mul(&d).add(&cross(&bx, &lb, &cx, &lc));
    [nx.ratio_to_f64(&d, e), ny.ratio_to_f64(&d, e)]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exact::Sealed;

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            // splitmix64, G. Steele, D. Lea, C. Flood (2014)
            self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
            let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        }
        fn unit(&mut self) -> f64 {
            (self.next() >> 11) as f64 / (1u64 << 53) as f64
        }
    }

    /// The sparse sums, also where the short integers would do.
    fn wide(v: &[[f64; 2]]) -> Vec<(i64, usize)> {
        let e = v.iter().flatten().filter(|c| **c != 0.0).map(|c| c.parts().e).min().unwrap_or(0);
        v.iter().flatten().map(|c| (c.parts().m, if *c == 0.0 { 0 } else { (c.parts().e - e) as usize })).collect()
    }
    fn wide_circle(p: [[f64; 2]; 4]) -> i32 {
        // expansion along the row of the fourth point, unlike the code above
        let v = wide(&p);
        let mut s = Sum::new();
        for i in 0..4 {
            for j in 0..4 {
                for k in 0..4 {
                    let l = 6usize.wrapping_sub(i + j + k);
                    if i == j || j == k || i == k || l > 3 {
                        continue;
                    }
                    let o = [i, j, k, l];
                    let odd = (0..4).flat_map(|a| (0..a).map(move |b| (a, b))).filter(|&(a, b)| o[b] > o[a]).count() % 2 == 1;
                    for w in [v[2 * k], v[2 * k + 1]] {
                        s.term(odd, 0, [v[2 * i], v[2 * j + 1], w, w]);
                    }
                }
            }
        }
        s.sign()
    }

    #[test]
    fn all_ways_agree_on_nearly_degenerate_data() {
        let mut r = Rng(1);
        let (mut zero, mut tried) = (0, 0);
        for round in 0..60_000u32 {
            let scale = pow2([0, 0, 40, -140, 140, -300, 300, -1000, 900, -1060][round as usize % 10]);
            let (cx, cy, rad) = (r.unit(), r.unit(), r.unit());
            let coarse = round % 3 == 0;
            let mut p = [[0.0; 2]; 4];
            for (i, p) in p.iter_mut().enumerate() {
                *p = if coarse {
                    [(r.next() % 6) as f64 * scale, (r.next() % 6) as f64 * scale]
                } else {
                    let t = i as f64 * 1.5 + r.unit();
                    let wobble = if round % 3 == 1 { 0.0 } else { r.unit() * 1e-15 };
                    [(cx + (rad + wobble) * t.cos()) * scale, (cy + rad * t.sin()) * scale]
                };
            }
            let [mut a, mut b, c, d] = p;
            let safe = p.iter().flatten().all(|c| c.moderate());
            let o = orient(a, b, c, safe);
            assert_eq!(o, orient(a, b, c, false));
            assert_eq!(o, orient(b, c, a, false));
            assert_eq!(o, -orient(b, a, c, safe));
            let w = wide(&[a, b, c]);
            let mut s = Sum::new();
            if let Ok(w) = w.try_into() {
                add_area(&mut s, 0, &w);
            }
            assert_eq!(o, s.sign());
            if o == 0 {
                continue;
            }
            if o < 0 {
                std::mem::swap(&mut a, &mut b);
            }
            let s = incircle(a, b, c, d, safe);
            assert_eq!(s, incircle(a, b, c, d, false), "{a:?} {b:?} {c:?} {d:?}");
            assert_eq!(s, incircle(b, c, a, d, false));
            assert_eq!(s, wide_circle([a, b, c, d]));
            let e = compare_distance(d, a, b, safe);
            assert_eq!(e, compare_distance(d, a, b, false));
            assert_eq!(e, -compare_distance(d, b, a, safe));
            zero += (s == 0) as u32;
            tried += 1;
        }
        assert!(zero > 500 && tried > 40_000, "{zero} {tried}");
    }

    /// The factors k + 1 of SPEC.md, section 4. A smaller one would seldom give a wrong sign, so it is fixed here.
    #[test]
    fn filter_values() {
        let u = 1.0 / 9007199254740992.0;
        assert_eq!(orient_f([2.0, 3.0, 5.0, 7.0]), (-1.0, 5.0 * 29.0 * u));
        assert_eq!(orient_f([-2.0, 3.0, 5.0, 7.0]), (-29.0, 5.0 * 29.0 * u));
        // 13 (85 - 77) + 74 (33 - 34) + 410 (14 - 15); with absolute values 13 162 + 74 67 + 410 29
        assert_eq!(incircle_f([2.0, 3.0, 5.0, 7.0, 11.0, 17.0]), (-380.0, 12.0 * 18954.0 * u));
        assert_eq!(incircle_f([-2.0, 3.0, 5.0, 7.0, 11.0, 17.0]), (-6828.0, 12.0 * 18954.0 * u));
        assert_eq!(dist_f([2.0, -3.0, 5.0, 7.0]), (-61.0, 6.0 * 87.0 * u));
        assert_eq!((U, TINY), (u, 2f64.powi(-900)));
        assert_eq!([decide(2.0, 1.0), decide(1.0, 1.0), decide(-1.0, 1.0), decide(-2.0, 1.0)], [Some(1), None, None, Some(-1)]);
        assert_eq!([decide(f64::NAN, 1.0), decide(1.0, f64::NAN), decide(f64::INFINITY, f64::INFINITY)], [None; 3]);
    }

    #[test]
    fn rescaling() {
        assert_eq!(rescale([0.0; 2]), None);
        assert_eq!(rescale([f64::INFINITY, 1.0]), None);
        assert_eq!(rescale([3.0, -40.0]), Some([3.0 / 32.0, -1.25]));
        assert_eq!(rescale([f64::MAX, pow2(1000)]), Some([2.0 - f64::EPSILON, pow2(-23)]));
        assert_eq!(rescale([pow2(-1000), pow2(-990)]), Some([pow2(-10), 1.0]));
        // the factor ends at 2^1000
        assert_eq!(rescale([pow2(-1001), 0.0]), Some([0.5, 0.0]));
        assert_eq!(rescale([pow2(-1074), 0.0]), Some([pow2(-74), 0.0]));
    }
}
