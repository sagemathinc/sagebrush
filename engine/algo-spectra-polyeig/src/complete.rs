//! Does a set of d n numbers fit det P? SPEC.md, "The determinant test".
use crate::driver::Error;
use crate::lu::factor;
use crate::scalar::{exponent, shift, shifted, Scalar};
use crate::values::{normalize, size, Point};
use qz::{Cancel, C64};

/// Where one coefficient outweighs all others together by 2^HEAVY, there are only ill-conditioned eigenvalues.
const HEAVY: f64 = 40.0;
/// The points' sizes are at most this far apart (log2) where no coefficient does.
const STEP: i32 = 6;

/// The discrepancy allowed at a point: LEAST + FREE d n e times the condition number of P(w), e the largest backward error (from
/// 1 ulp to 1e-12), but no more than MOST: an eigenvalue in a wrong place far away changes the quotient by a factor of 2^STEP or so.
const LEAST: f64 = 1e-8;
const FREE: f64 = 10.0;
const MOST: f64 = 0.1;
/// Where P(w) is singular up to rounding: log2 of a factor that is always allowed.
const SLACK: f64 = 40.0;
const SLACK_UP: f64 = 12.0;

/// m 2^e with 1/2 < |m| < 4, or m = 0: a product that can't leave the range.
#[derive(Clone, Copy)]
struct Product {
    m: C64,
    e: i64,
}
impl Product {
    const ONE: Product = Product { m: C64::ONE, e: 0 };
    fn times(self, z: C64) -> Product {
        let k = exponent(z.re.abs().max(z.im.abs()));
        let m = self.m * shift(z, -k);
        let l = exponent(m.re.abs().max(m.im.abs()));
        Product { m: shift(m, -l), e: self.e + k as i64 + l as i64 }
    }
    fn over(self, o: Product) -> Product {
        Product { m: self.m.div(o.m), e: self.e - o.e }
    }
    fn ln(self) -> C64 {
        C64::new(self.m.abs().ln() + self.e as f64 * std::f64::consts::LN_2, self.m.im.atan2(self.m.re))
    }
}

/// det P(w) at w = 2^k u.
struct Probe {
    k: i32,
    u: C64,
    det: Product,
    /// (an estimate of) ||P(w)^-1|| sum ||w^i A_i||, or infinity where that is beyond 1/ulp
    cond: f64,
    /// only then: the determinant of P(w) with other last bits
    noisy: Option<Product>,
}
pub(crate) struct Determinants(Vec<Probe>);

/// The sizes (log2 |w|) where P is evaluated: at most STEP apart in each stretch where no coefficient is HEAVY, and one more on
/// each side of it. `log`: log2 ||A_i||, or -infinity; none above 1, the first and the last at least -1010.
fn sizes(log: &[f64]) -> Vec<i32> {
    // how far (log2) the sum of the others is below the largest term at |w| = 2^k; its slope is at most d
    let lead = |k: i32| {
        let t = |i: usize| log[i] + i as f64 * k as f64;
        let top = (0..log.len()).fold(0, |m, i| if t(i) > t(m) { i } else { m });
        -(0..log.len()).filter(|i| *i != top).map(|i| (t(i) - t(top)).exp2()).sum::<f64>().log2()
    };
    let end = 1012 + HEAVY as i32 + 12;
    let mut out: Vec<i32> = Vec::new();
    let (mut k, mut before, mut inside) = (-end, -end, false);
    while k <= end {
        let l = lead(k);
        if l < HEAVY {
            if !inside && out.last() != Some(&before) {
                out.push(before);
            }
            inside = true;
            if out.last().is_none_or(|x| k - *x >= STEP) {
                out.push(k);
            }
            k += 1;
        } else {
            if inside {
                out.push(k);
            }
            (inside, before) = (false, k);
            // (infinite where the others vanish, below 2^-1074)
            k += (((l - HEAVY).min(1000.0) / log.len() as f64) as i32).max(1);
        }
    }
    out
}

impl Determinants {
    /// The coefficients are 2^by_i N_i, their norms 2^log_i.
    pub fn new<T: Scalar>(n: usize, a: &[&[T]], e: &[i32], by: &[i32], log: &[f64], cancel: Cancel) -> Result<Determinants, Error> {
        let near: Vec<Vec<C64>> = a.iter().zip(e).map(|(a, e)| shifted(a, -e).iter().map(|x| C64::new(x.parts().0, x.parts().1)).collect()).collect();
        let mut out = Vec::new();
        for (j, k) in sizes(log).into_iter().enumerate() {
            if cancel() {
                return Err(Error::Cancelled);
            }
            // not near the real axis, and no two points in line with 0
            let angle = 0.35 + (j as f64 * 0.618_033_988_749_894_9).fract() * 2.3;
            let u = C64::new(angle.cos(), angle.sin());
            let top = (0..a.len()).filter(|i| log[*i].is_finite()).map(|i| by[i] as i64 + i as i64 * k as i64).max().unwrap_or(0);
            let (mut m, mut sum) = (vec![C64::ZERO; n * n], 0.0);
            for i in (0..a.len()).rev() {
                let s = (by[i] as i64 + i as i64 * k as i64 - top).max(-4000) as i32;
                m.iter_mut().zip(&near[i]).for_each(|(m, a)| *m = *m * u + shift(*a, s));
                sum += shift((log[i] - by[i] as f64).exp2(), s);
            }
            let f = factor(n, m.clone(), f64::MIN_POSITIVE, cancel)?;
            let mut det = f.pivots().fold(Product::ONE, Product::times);
            det.e += n as i64 * top;
            // ||M^-1||, from below by the power method on (M^H M)^-1
            let (mut x, mut inverse) = ((0..n).map(|i| C64::new(1.0 + 0.3 * ((i * i) as f64).sin(), 0.4 * (i as f64).cos())).collect::<Vec<_>>(), 0.0f64);
            for r in 0..6 {
                if !normalize(&mut x) {
                    inverse = f64::INFINITY;
                    break;
                }
                if r % 2 == 0 { f.solve_adjoint(&mut x) } else { f.solve(&mut x) }
                inverse = inverse.max(size(&x));
            }
            let cond = sum * inverse;
            if cond * f64::EPSILON < 1.0 {
                out.push(Probe { k, u, det, cond, noisy: None });
                continue;
            }
            // singular up to rounding: a change of the size of an ulp decides what the determinant is
            let mut r = 1u64;
            m.iter_mut().for_each(|m| {
                r = r.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (r >> 29);
                let a = (r >> 40) as f64;
                *m += C64::new(a.cos(), a.sin()).scale(f64::EPSILON * sum);
            });
            let mut noisy = factor(n, m, f64::MIN_POSITIVE, cancel)?.pivots().fold(Product::ONE, Product::times);
            noisy.e += n as i64 * top;
            out.push(Probe { k, u, det, cond: f64::INFINITY, noisy: Some(noisy) });
        }
        // the most reliable point first: the others are compared with it
        out.sort_by(|a, b| a.cond.total_cmp(&b.cond));
        Ok(Determinants(out))
    }

    /// Is there a point where P(w) is singular up to rounding?
    pub fn blind(&self) -> bool {
        self.0.iter().any(|p| p.noisy.is_some())
    }

    /// At most `count` of the sizes, spread evenly.
    pub fn others(&self, count: usize) -> Vec<i32> {
        let mut k: Vec<i32> = self.0.iter().map(|p| p.k).collect();
        k.sort();
        (0..count.min(k.len())).map(|i| k[(2 * i + 1) * k.len() / (2 * count.min(k.len()))]).collect()
    }

    /// det P(w) / prod (beta w - alpha) is the same number at all points if these are the eigenvalues. The largest |ln| of the
    /// quotient of that at some point and that at the most reliable one, as a part of what is allowed; infinite if a factor is 0.
    /// Where P(w) is singular up to rounding, only the size is looked at, and it may lie anywhere between those that the
    /// determinants of P(w) and of its perturbed copy give, and by a factor of 2^SLACK beyond.
    pub fn misfit(&self, all: &[Point], worst: f64) -> f64 {
        let few = FREE * all.len() as f64 * worst.clamp(f64::EPSILON, 1e-12);
        let allowed = |p: &Probe| (LEAST + p.cond * few).min(MOST);
        let Some(base) = self.0.first().filter(|p| p.noisy.is_none()) else {
            return f64::INFINITY;
        };
        let first = base.det.over(base.product(all));
        let mut out = 0.0f64;
        for p in &self.0 {
            let q = p.product(all);
            let r = p.det.over(q).over(first).ln();
            let part = match p.noisy {
                None => r.abs() / (allowed(base) + allowed(p)),
                Some(noisy) => {
                    let s = noisy.over(q).over(first).ln();
                    (r.re.min(s.re) / SLACK).max(-r.re.max(s.re) / SLACK_UP).max(0.0) / std::f64::consts::LN_2
                }
            };
            // (NaN where a factor is 0)
            out = if part >= 0.0 { out.max(part) } else { f64::INFINITY };
        }
        out
    }
}

impl Probe {
    /// prod (beta w - alpha), (alpha : beta) = (t : 1) or (1 : t).
    fn product(&self, all: &[Point]) -> Product {
        let mut q = Product::ONE;
        for z in all {
            // 2^k u - t, or 1 - 2^k u t = 2^k (2^-k - u t)
            let (k, a, b) = if z.rev { (-self.k, C64::ONE, z.t * self.u) } else { (self.k, self.u, z.t) };
            // both terms divided by the power of 2 next to the larger one
            let top = if b == C64::ZERO { k } else { k.max(exponent(b.abs())) };
            q = q.times(shift(a, k - top) - shift(b, -top));
            q.e += top as i64 + if z.rev { self.k as i64 } else { 0 };
        }
        q
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(z: f64) -> Point {
        if z.abs() <= 1.0 { Point { rev: false, t: C64::new(z, 0.0) } } else { Point { rev: true, t: C64::new(1.0 / z, 0.0) } }
    }
    /// diag((z - 2^-20)(z - 3), z - 5) without its scaling: also one infinite
    fn four() -> (Determinants, Vec<Point>) {
        let s = 2f64.powi(-20);
        let a: [&[f64]; 3] = [&[3.0 * s, 0.0, 0.0, -5.0], &[-3.0 - s, 0.0, 0.0, 1.0], &[1.0, 0.0, 0.0, 0.0]];
        let log = [5f64.log2(), 3f64.log2(), 0.0];
        (Determinants::new(2, &a, &[2, 1, 0], &[2, 1, 0], &log, &|| false).unwrap(), vec![at(s), at(3.0), at(5.0), Point { rev: true, t: C64::ZERO }])
    }
    #[test]
    fn a_wrong_set_does_not_fit() {
        let (d, right) = four();
        assert!(d.misfit(&right, 0.0) < 1e-3);
        for (j, z) in [(0, 0.0), (0, 3.0), (0, -2f64.powi(-20)), (0, 1e-6), (1, 0.0), (1, 5.0), (1, 3.001), (1, 1e300), (2, 3.0), (2, -5.0), (3, 0.0), (3, 5.0), (3, 1e9)] {
            let mut p = right.clone();
            p[j] = at(z);
            assert!(d.misfit(&p, 0.0) > 1.0, "{j} {z} {}", d.misfit(&p, 0.0));
        }
        let mut p = right.clone();
        p[2] = Point { rev: true, t: C64::ZERO };
        assert!(d.misfit(&p, 0.0) > 1.0);
        // two errors that make up for each other in the product of all
        (p[1], p[2]) = (at(3.0 / 1024.0), at(5.0 * 1024.0));
        assert!(d.misfit(&p, 0.0) > 1.0);
    }
    /// diag(1 + z, 1/16 + z) at the smallest point, about 2^-40: the sum of the norms is 1 and the norm of the inverse 16, but for 2^-40.
    #[test]
    fn condition() {
        let d = Determinants::new(2, &[&[1.0, 0.0, 0.0, 0.0625], &[1.0, 0.0, 0.0, 1.0]], &[0, 0], &[0, 0], &[0.0, 0.0], &|| false).unwrap();
        let p = d.0.iter().min_by_key(|p| p.k).unwrap();
        assert!(p.k < -39 && (p.cond / 16.0 - 1.0).abs() < 1e-6, "{} {}", p.k, p.cond);
    }
    #[test]
    fn points_in_every_stretch() {
        // 1, 2^30 z, 2^-80 z^3: eigenvalues of sizes 2^-30 and 2^55; far from both one coefficient rules
        let k = sizes(&[0.0, 30.0, f64::NEG_INFINITY, -80.0]);
        assert!(k[0] <= -70 && k[k.len() - 1] >= 75 && k.windows(2).all(|k| k[0] < k[1]), "{k:?}");
        assert!(k.windows(2).all(|k| k[1] - k[0] <= STEP || (k[0] >= 10 && k[1] <= 35)), "{k:?}");
        assert!(k.contains(&10) && k.len() < 32, "{k:?}");
        // sizes at the ends of the range
        for l in [-1010.0, 0.0] {
            assert!(sizes(&[l, 0.0, -1010.0 - l]).len() > 12 && sizes(&[l, -1010.0 - l]).len() > 12);
            let k = sizes(&[l, 0.0, -1010.0 - l]);
            let far = 1010 + HEAVY as i32;
            assert!(if l < 0.0 { k[0] <= -far } else { k[k.len() - 1] >= far }, "{k:?}");
        }
    }
    #[test]
    fn products_keep_their_size() {
        let p = [1e300, 1e300, 1e-200, -3.0, 5e-324].iter().fold(Product::ONE, |p, x| p.times(C64::new(0.0, *x)));
        let want = 1e300f64.log2() * 2.0 - 1e200f64.log2() + 3f64.log2() - 1074.0;
        assert!((p.m.abs().log2() + p.e as f64 - want).abs() < 1e-9);
        // 2^k u - 1 and 1 - 2^k u, where 2^-k is beyond the range: 1; and with k = 1060 the size is 2^1060
        for (k, want) in [(-1060, 0.0), (1060, 1060.0)] {
            let probe = Probe { k, u: C64::new(0.6, 0.8), det: Product::ONE, cond: 1.0, noisy: None };
            for rev in [false, true] {
                let p = probe.product(&[Point { rev, t: C64::ONE }]);
                assert!((p.m.abs().log2() + p.e as f64 - want).abs() < 1e-9, "{k} {rev} {:?} {}", p.m, p.e);
            }
        }
    }
    /// Computed by check/fixed.py (mpmath, 50 digits) from SPEC.md, "The determinant test".
    #[test]
    fn fixed_misfits() {
        assert_eq!(sizes(&[0.0, 30.5, f64::NEG_INFINITY, -81.0]), [-71, -65, -59, -53, -47, -41, -35, -29, -23, -17, -11, -5, 1, 7, 10, 35, 41, 47, 53, 59, 65, 71, 76]);
        let c = C64::new;
        // (z - 1/2)(z - r) with r next to one of the points: the allowances LEAST, FREE with `worst` above and below 1e-12, MOST; and a
        // discrepancy that is nearly all in the phase
        let other = Point::new(c(0.5, 0.0), 1.0);
        for (a0, a1, moved, worst, want) in [
            (c(0.24930765754034936, 0.49025064190854856), c(-0.9986153150806988, -0.9805012838170971), c(0.4986153155793141, 0.9805012847975983), 0.0, 0.549995830695),
            (c(0.22664334770101374, 0.4456824463032843), c(-0.9532866954020275, -0.8913648926065686), c(0.45328669540656036, 0.8913648926154822), 1e-06, 0.159087929107),
            (c(0.22664334770101374, 0.4456824463032843), c(-0.9532866954020275, -0.8913648926065686), c(0.45328669540656036, 0.8913648926154822), 1e-13, 1.59042383742),
            (c(0.2266433250593456, 0.4456824017796124), c(-0.9532866501186912, -0.8913648035592248), c(0.4532866501191445, 0.8913648035601162), 1e-06, 0.0995069646374),
            (c(0.24930765754034936, 0.49025064190854856), c(-0.9986153150806988, -0.9805012838170971), c(0.4986153141001975, 0.9805012843157124), 0.0, 0.54999583965),
        ] {
            let a: [&[C64]; 3] = [&[a0], &[a1], &[C64::ONE]];
            let log = [a0.abs().log2(), a1.abs().log2(), 0.0];
            let e = [a0, a1, C64::ONE].map(|x| exponent(x.re.abs().max(x.im.abs())));
            let d = Determinants::new(1, &a, &e, &e, &log, &|| false).unwrap();
            let got = d.misfit(&[Point::new(moved, 1.0), other], worst);
            assert!((got / want - 1.0).abs() < 2e-3, "{got} {want}");
        }
        // diag(3 z / 4 + t, 2^-55 + z^4, 1), singular up to rounding for small z: t is right, s isn't, by 2^18 and 2^-15
        let delta = 2f64.powi(-55);
        // (and all coefficients times 2^-5, which changes nothing)
        for (l, (t, s, want)) in [(-30, -48, 0.26022465634), (-45, -30, 0.599888715526)].into_iter().flat_map(|c| [(0, c), (-5, c)]) {
            let (t, s) = (2f64.powi(t), 2f64.powi(s));
            let (mut first, mut second, mut last) = ([0.0; 9], [0.0; 9], [0.0; 9]);
            (first[0], first[4], first[8], second[0], last[4]) = (t, delta, 1.0, 0.75, 1.0);
            [&mut first, &mut second, &mut last].into_iter().for_each(|a| a.iter_mut().for_each(|x| *x *= 2f64.powi(l)));
            let a: [&[f64]; 5] = [&first, &second, &[0.0; 9], &[0.0; 9], &last];
            let log = [0.0, 0.75f64.log2(), f64::NEG_INFINITY, f64::NEG_INFINITY, 0.0].map(|x| x + l as f64);
            let d = Determinants::new(3, &a, &[l, l - 1, 0, 0, l], &[l, l - 1, 0, 0, l], &log, &|| false).unwrap();
            let set = |t: f64| {
                let f = delta.powf(0.25) * std::f64::consts::FRAC_1_SQRT_2;
                let mut p: Vec<Point> = [c(-t / 0.75, 0.0), c(f, f), c(-f, f), c(f, -f), c(-f, -f)].iter().map(|z| Point::new(*z, 1.0)).collect();
                p.resize(12, Point { rev: true, t: C64::ZERO });
                p
            };
            assert!(d.misfit(&set(t), 1e-12) < 1e-5);
            let got = d.misfit(&set(s), 1e-12);
            assert!((got / want - 1.0).abs() < 1e-3, "{got} {want}");
        }
    }
}
