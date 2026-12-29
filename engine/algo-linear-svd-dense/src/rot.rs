//! Plane rotations and the 2 x 2 triangular SVD.

const RTMIN: f64 = 1.4916681462400413e-154; // 2^-511
const RTMAX: f64 = 4.7403759540545887e153; // 2^510.5, so that a sum of two squares is under 2^1022

/// (c, s, r) with [c s; -s c] [f; g] = [r; 0]: r = +-sqrt(f^2 + g^2), c = f / r, s = g / r; of the two signs,
/// the one with c >= 0. Squares are formed only where they neither overflow nor underflow, else after dividing by
/// the larger of |f| and |g|. Adapted from LAPACK's dlartg.f90: its cases, limits and formulas (PROVENANCE.md).
#[inline]
pub(crate) fn lartg(f: f64, g: f64) -> (f64, f64, f64) {
    let (f1, g1) = (f.abs(), g.abs());
    if g == 0.0 {
        (1.0, 0.0, f)
    } else if f == 0.0 {
        (0.0, 1f64.copysign(g), g1)
    } else if f1 > RTMIN && f1 < RTMAX && g1 > RTMIN && g1 < RTMAX {
        let d = (f * f + g * g).sqrt();
        let r = d.copysign(f);
        (f1 / d, g / r, r)
    } else {
        let u = f1.max(g1).clamp(f64::MIN_POSITIVE, 4.49423283715579e307) /* 2^1022 */;
        let (fs, gs) = (f / u, g / u);
        let d = (fs * fs + gs * gs).sqrt();
        let r = d.copysign(f);
        (fs.abs() / d, gs / r, r * u)
    }
}

/// The singular values (smaller, larger) of [f g; 0 h] (LAPACK's dlas2).
pub(crate) fn las2(f: f64, g: f64, h: f64) -> (f64, f64) {
    let (fa, ga, ha) = (f.abs(), g.abs(), h.abs());
    let (mn, mx) = (fa.min(ha), fa.max(ha));
    if mn == 0.0 {
        if mx == 0.0 {
            return (0.0, ga);
        }
        let (a, b) = (mx.max(ga), mx.min(ga));
        return (0.0, a * (1.0 + (b / a) * (b / a)).sqrt());
    }
    if ga < mx {
        let (s, t, u) = (1.0 + mn / mx, (mx - mn) / mx, (ga / mx) * (ga / mx));
        let c = 2.0 / ((s * s + u).sqrt() + (t * t + u).sqrt());
        return (mn * c, mx / c);
    }
    let u = mx / ga;
    if u == 0.0 {
        return ((mn * mx) / ga, ga);
    }
    let (s, t) = (1.0 + mn / mx, (mx - mn) / mx);
    let c = 1.0 / ((1.0 + (s * u) * (s * u)).sqrt() + (1.0 + (t * u) * (t * u)).sqrt());
    let v = (mn * c) * u;
    (v + v, ga / (c + c))
}

/// The SVD of [f g; 0 h] (Demmel and Kahan 1990; LAPACK's dlasv2).
pub(crate) struct Sv2 {
    pub ssmin: f64,
    pub ssmax: f64,
    pub snr: f64,
    pub csr: f64,
    pub snl: f64,
    pub csl: f64,
}

pub(crate) fn lasv2(f: f64, g: f64, h: f64) -> Sv2 {
    let sign = |x: f64| 1f64.copysign(x);
    let (mut ft, mut ht) = (f, h);
    let swap = h.abs() > f.abs();
    let mut pmax = 1;
    if swap {
        pmax = 3;
        std::mem::swap(&mut ft, &mut ht);
    }
    let (fa, ha, gt, ga) = (ft.abs(), ht.abs(), g, g.abs());
    let (ssmin, ssmax, clt, crt, slt, srt);
    if ga == 0.0 {
        (ssmin, ssmax, clt, crt, slt, srt) = (ha, fa, 1.0, 1.0, 0.0, 0.0);
    } else if ga > fa && fa / ga < f64::EPSILON / 2.0 {
        // g dominates
        pmax = 2;
        ssmax = ga;
        ssmin = if ha > 1.0 { fa / (ga / ha) } else { (fa / ga) * ha };
        (clt, slt, srt, crt) = (1.0, ht / gt, 1.0, ft / gt);
    } else {
        if ga > fa {
            pmax = 2;
        }
        let d = fa - ha;
        let mut l = if d == fa { 1.0 } else { d / fa };
        let m = gt / ft;
        let mut t = 2.0 - l;
        let (mm, tt) = (m * m, t * t);
        let s = (tt + mm).sqrt();
        let r = if l == 0.0 { m.abs() } else { (l * l + mm).sqrt() };
        let a = 0.5 * (s + r);
        ssmin = ha / a;
        ssmax = fa * a;
        t = if mm == 0.0 {
            if l == 0.0 {
                2f64.copysign(ft) * sign(gt)
            } else {
                gt / d.copysign(ft) + m / t
            }
        } else {
            (m / (s + t) + m / (r + l)) * (1.0 + a)
        };
        l = (t * t + 4.0).sqrt();
        crt = 2.0 / l;
        srt = t / l;
        clt = (crt + srt * m) / a;
        slt = (ht / ft) * srt / a;
    }
    let (csl, snl, csr, snr) = if swap { (srt, crt, slt, clt) } else { (clt, slt, crt, srt) };
    let t = match pmax {
        1 => sign(csr) * sign(csl) * sign(f),
        2 => sign(snr) * sign(csl) * sign(g),
        _ => sign(snr) * sign(snl) * sign(h),
    };
    Sv2 { ssmax: ssmax.copysign(t), ssmin: ssmin.copysign(t * sign(f) * sign(h)), snr, csr, snl, csl }
}

/// (x, y) := (c x + s y, c y - s x)
#[inline]
pub(crate) fn rot(x: &mut [f64], y: &mut [f64], c: f64, s: f64) {
    for (x, y) in x.iter_mut().zip(y) {
        let t = c * *x + s * *y;
        *y = c * *y - s * *x;
        *x = t;
    }
}

/// Columns of a matrix to be rotated together: `rows` rows starting at `a[0]`, leading dimension `ld`.
pub(crate) struct Cols<'a> {
    pub a: &'a mut [f64],
    pub ld: usize,
    pub rows: usize,
}

impl Cols<'_> {
    pub fn rot(&mut self, i: usize, j: usize, c: f64, s: f64) {
        if self.rows == 0 || i == j {
            return;
        }
        let (lo, hi, swap) = if i < j { (i, j, false) } else { (j, i, true) };
        let (l, r) = self.a.split_at_mut(hi * self.ld);
        let (x, y) = (&mut l[lo * self.ld..lo * self.ld + self.rows], &mut r[..self.rows]);
        if swap {
            rot(y, x, c, s);
        } else {
            rot(x, y, c, s);
        }
    }
    pub fn swap(&mut self, i: usize, j: usize) {
        if self.rows == 0 || i == j {
            return;
        }
        let (lo, hi) = (i.min(j), i.max(j));
        let (l, r) = self.a.split_at_mut(hi * self.ld);
        l[lo * self.ld..lo * self.ld + self.rows].swap_with_slice(&mut r[..self.rows]);
    }
    pub fn negate(&mut self, i: usize) {
        self.a[i * self.ld..i * self.ld + self.rows].iter_mut().for_each(|x| *x = -*x);
    }
    /// The rotations of the planes (first + i, first + i + 1), in the order i = 0, 1, ... or backwards.
    pub fn sweep(&mut self, first: usize, cs: &[(f64, f64)], back: bool) {
        // (few rows at a time, so that a long sequence stays in the cache)
        let rows = self.rows;
        let mut r0 = 0;
        while r0 < rows {
            let h = 128.min(rows - r0);
            let mut one = |i: usize| {
                let (c, s) = cs[i];
                if c == 1.0 && s == 0.0 {
                    return;
                }
                let j = (first + i) * self.ld;
                let (l, r) = self.a.split_at_mut(j + self.ld);
                rot(&mut l[j + r0..j + r0 + h], &mut r[r0..r0 + h], c, s);
            };
            if back {
                (0..cs.len()).rev().for_each(&mut one);
            } else {
                (0..cs.len()).for_each(&mut one);
            }
            r0 += h;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// (f, g, h) and |the smaller value, the larger one, c, s of its right vector, c, s of its left one|: tools/gen_two.py, from mpmath with 400 digits.
    #[allow(clippy::type_complexity, clippy::excessive_precision)]
    const CASES: [((f64, f64, f64), [f64; 6]); 9] = [
        ((3.0, 4.0, 5.0), [2.23606797749979, 6.708203932499369, 0.31622776601683794, 0.9486832980505138, 0.7071067811865476, 0.7071067811865476]),
        ((-2.0, 1.0, 0.5), [0.4449033829176287, 2.2476790206496235, 0.8850222660721777, 0.4655486962246456, 0.9946229901291115, 0.10356209493161816]),
        ((0.5, -3.0, 2.0), [0.2755114358518213, 3.629613402101506, 0.11528840285654067, 0.9933320613806784, 0.8369046642299551, 0.5473486850172805]),
        ((1.0, 1e20, 3.0), [3e-20, 1e20, 1e-20, 1.0, 1.0, 3e-20]),
        ((1e-5, 2.0, -1e-5), [4.999999999875001e-11, 2.00000000005, 4.9999999998125e-06, 0.9999999999875, 0.9999999999875, 4.9999999998125e-06]),
        ((7.0, 0.0, 2.0), [2.0, 7.0, 1.0, 0.0, 1.0, 0.0]),
        ((1e-200, 1.0, 1e-200), [0.0, 1.0, 1e-200, 1.0, 1.0, 1e-200]),
        ((1.0, 1.0, 1.0), [0.6180339887498949, 1.618033988749895, 0.5257311121191336, 0.8506508083520399, 0.8506508083520399, 0.5257311121191336]),
        ((0.0, 3.0, 4.0), [0.0, 5.0, 0.0, 1.0, 0.6, 0.8]),
    ];
    fn near(x: f64, y: f64) -> bool {
        (x - y).abs() <= 1e-15 * y.abs()
    }
    #[test]
    fn two_by_two() {
        for ((f, g, h), w) in CASES {
            for (f, g, h) in [(f, g, h), (-f, g, h), (f, -g, h), (f, g, -h)] {
                let (lo, hi) = las2(f, g, h);
                assert!(near(lo, w[0]) && near(hi, w[1]), "las2 {f} {g} {h}: {lo:e} {hi:e}");
                let r = lasv2(f, g, h);
                let got = [r.ssmin, r.ssmax, r.csr, r.snr, r.csl, r.snl];
                assert!(got.iter().zip(w).all(|(x, y)| near(x.abs(), y)), "lasv2 {f} {g} {h}: {got:?}");
                // (v is a multiple of (f g, s^2 - f^2), and u of (g, h) with positive factors: this also holds a cosine of 1e-20 to its sign)
                if f * g * h != 0.0 {
                    assert!(r.csr * r.snr * (f * g).signum() > 0.0 && r.csl * r.snl * (g * h).signum() > 0.0, "{f} {g} {h}: {got:?}");
                }
                // the signs: [csl snl; -snl csl] [f g; 0 h] [csr -snr; snr csr] = diag(ssmax, ssmin)
                let (a, b) = (f * r.csr + g * r.snr, g * r.csr - f * r.snr);
                let (c, d) = (h * r.snr, h * r.csr);
                let m = [r.csl * a + r.snl * c, r.csl * b + r.snl * d, r.csl * c - r.snl * a, r.csl * d - r.snl * b];
                for (x, y) in m.iter().zip([r.ssmax, 0.0, 0.0, r.ssmin]) {
                    assert!((x - y).abs() <= 2e-15 * w[1], "{f} {g} {h}: {m:?} {got:?}");
                }
            }
        }
    }
    /// 3, 4, 5 at every scale.
    #[test]
    fn rotations() {
        for e in [-1070, -600, -300, 0, 300, 600, 1020] {
            let p = |x: f64| crate::scalar::ldexp(x, e);
            for (f, g) in [(3.0, 4.0), (-3.0, 4.0), (3.0, -4.0), (-3.0, -4.0)] {
                let (c, s, r) = lartg(p(f), p(g));
                let sign = 1f64.copysign(f);
                assert!(near(c, 0.6) && near(s, sign * 0.2 * g) && near(r, sign * p(5.0)), "2^{e} {f} {g}: {c} {s} {r:e}");
            }
        }
        assert_eq!((lartg(-2.0, 0.0), lartg(0.0, -2.0), lartg(1e-300, 1e300)), ((1.0, 0.0, -2.0), (0.0, -1.0, 2.0), (0.0, 1.0, 1e300)));
    }
}
