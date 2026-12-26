//! All 3j symbols (j1 j2 j3; m1 m2 m3) with fixed j2, j3, m2, m3, by a recurrence from both ends in double-double
//! arithmetic. SPEC.md, 4.
use crate::dd::Dw;
use crate::exact::pow2;
use crate::{momenta, odd, projections, Error, Racah, Stop, MAX_TWO_J_FAMILY};

/// The symbols (j1 j2 j3; m1 m2 m3), m1 = -m2-m3, for all j1 for which the selection rules allow a nonzero value.
#[derive(Clone, Debug, PartialEq)]
pub struct Family {
    /// 2 j1 of the first value, max(|2 j2 - 2 j3|, |2 m1|). 2 j1 grows by 2 from one value to the next, up to
    /// 2 j2 + 2 j3.
    pub two_j1_min: i32,
    /// Empty if |m2| > j2 or |m3| > j3: then all these symbols are 0.
    pub values: Vec<f64>,
}

/// A number x 2^(200 k).
#[derive(Clone, Copy)]
struct Scaled {
    x: Dw,
    k: i32,
}

/// x as a double-double number; exact below 2^106, else with an error below 2^-106 |x|. |x| < 2^126.
fn dw(x: i128) -> Dw {
    let h = x as f64;
    Dw::from_sum(h, (x - h as i128) as f64)
}

/// Asks `stop` before every 8192th value but the first, in the passes over a whole family.
fn now_and_then(i: usize, stop: Stop) -> Result<(), Error> {
    if i % 8192 == 8191 && stop() { Err(Error::Cancelled) } else { Ok(()) }
}

/// The three-term recurrence  up(J) f(J+2) = mid(J) f(J) - down(J) f(J-2),  J = 2 j1.
struct Recurrence {
    from: i64,
    to: i64,
    j2: i64,
    j3: i64,
    m1: i64,
    /// 2 m3 - 2 m2
    d: i64,
    /// alpha(from + 2 i), SPEC.md, 4
    alpha: Vec<Dw>,
}

impl Recurrence {
    fn new(from: i64, to: i64, j2: i64, j3: i64, m1: i64, d: i64, stop: Stop) -> Result<Recurrence, Error> {
        let mut r = Recurrence { from, to, j2, j3, m1, d, alpha: Vec::with_capacity(((to - from) / 2 + 1) as usize) };
        for j in (from..=to).step_by(2) {
            now_and_then(r.alpha.len(), stop)?;
            r.alpha.push(dw(r.alpha2(j)).sqrt());
        }
        Ok(r)
    }

    fn alpha2(&self, j: i64) -> i128 {
        let (s, t) = (self.j2 + self.j3 + 2, self.j2 - self.j3);
        [j - t, j + t, s - j, s + j, j - self.m1, j + self.m1].into_iter().map(i128::from).product()
    }

    fn alpha(&self, j: i64) -> Dw {
        self.alpha[((j - self.from) / 2) as usize]
    }

    /// (p, q): mid(j) = 2 (j+1) (p - q j (j+2))
    fn parts(&self) -> (i64, i64) {
        ((self.j2 * (self.j2 + 2) - self.j3 * (self.j3 + 2)) * self.m1, self.d)
    }

    fn mid(&self, j: i64) -> i128 {
        let (p, q) = self.parts();
        let c = p - q * j * (j + 2);
        2 * i128::from(j + 1) * i128::from(c)
    }

    /// (up, mid, down) at j. up(to) = down(from) = 0.
    fn at(&self, j: i64) -> [Dw; 3] {
        if j == 0 {
            // j2 = j3 and m1 = 0: all three are 0 as written, and what is left after division by j1 (j1+1) counts
            let s = i128::from(2 * self.j2 + 2);
            return [dw(4 * (s * s - 4)).sqrt(), dw(i128::from(-2 * self.d)), Dw::ZERO];
        }
        let up = if j == self.to { Dw::ZERO } else { self.alpha(j + 2).mul_f64(j as f64) };
        [up, dw(self.mid(j)), self.alpha(j).mul_f64((j + 2) as f64)]
    }

    /// Where to join the two solutions: the middle of the j between which f oscillates, that is
    /// mid^2 < 4 up(j) down(j+2) or nearly so; if there is none, the j that comes nearest. Never the last one.
    fn join(&self, stop: Stop) -> Result<i64, Error> {
        let (mut first, mut last, mut best, mut least) = (0, 0, self.from, f64::INFINITY);
        for (i, j) in (self.from + 2..self.to).step_by(2).enumerate() {
            now_and_then(i, stop)?;
            let [up, mid, down] = self.at(j).map(|x| x.hi);
            let r = mid / up * (mid / down);
            if r < 4.0 {
                last = j;
                if first == 0 {
                    first = j;
                }
            }
            if r < least {
                (least, best) = (r, j);
            }
        }
        Ok(if first == 0 { best } else { first + (last - first) / 4 * 2 })
    }

    /// The solution with value 1 at one end, up to `until`, in the order of the steps.
    fn run(&self, forward: bool, until: i64, stop: &mut dyn FnMut() -> bool) -> Result<Vec<Scaled>, Error> {
        let (mut j, step) = if forward { (self.from, 2) } else { (self.to, -2) };
        let (mut before, mut f, mut k) = (Dw::ZERO, Dw::ONE, 0);
        let mut v = Vec::with_capacity(((until - j).abs() / 2 + 1) as usize);
        loop {
            v.push(Scaled { x: f, k });
            if j == until {
                return Ok(v);
            }
            if v.len() % 256 == 0 && stop() {
                return Err(Error::Cancelled);
            }
            let [up, mid, down] = self.at(j);
            let (ahead, back) = if forward { (up, down) } else { (down, up) };
            let next = (mid * f - back * before) / ahead;
            (before, f) = (f, next);
            j += step;
            if f.hi.abs() > BIG {
                (before, f, k) = (before.mul_pow2(-200), f.mul_pow2(-200), k + 1);
            }
        }
    }
}

/// Above this size a solution is scaled down by 2^200.
const BIG: f64 = 1.0e60;

/// 2^-30. Far above the rounding errors (below 2^-82 in all measurements), and seldom met by a nonzero value.
const CLOSE: f64 = 1.0 / 1073741824.0;

/// |a| < CLOSE |next|
fn close(a: Scaled, next: Scaled) -> bool {
    a.x.mul_pow2(200 * (a.k - next.k)).hi.abs() < next.x.hi.abs() * CLOSE
}

/// x 2^(200 k) for k <= 0, rounded once.
fn unscale(x: Dw, k: i32) -> f64 {
    let x = x.hi;
    if x == 0.0 {
        return 0.0; // without a sign
    }
    let e = ((x.to_bits() >> 52) & 2047) as i32 - 1023;
    let to = e + 200 * k;
    if to < -1080 {
        return 0.0f64.copysign(x);
    }
    // the first product is exact, with exponent -200; only the second can round
    x * pow2(-200 - e) * pow2(to + 200)
}

/// The whole family; doubled arguments, 2j up to `MAX_TWO_J_FAMILY`.
pub fn family_3j(two_j2: i32, two_j3: i32, two_m2: i32, two_m3: i32, stop: Stop) -> Result<Family, Error> {
    let [j2, j3] = momenta([two_j2, two_j3], MAX_TWO_J_FAMILY)?;
    let (m2, m3) = (i64::from(two_m2), i64::from(two_m3));
    projections(&[j2, j3], &[m2, m3])?;
    let m1 = -m2 - m3;
    if m2.abs() > j2 || m3.abs() > j3 {
        return Ok(Family { two_j1_min: 0, values: vec![] });
    }
    let (from, to) = ((j2 - j3).abs().max(m1.abs()), j2 + j3);
    if stop() {
        return Err(Error::Cancelled);
    }
    let r = Recurrence::new(from, to, j2, j3, m1, m3 - m2, stop)?;
    // sum of (2 j1 + 1) f^2 = 1; the sign of the last value is that of (-1)^(j2 - j3 - m1)
    let mut norm = Dw::ZERO;
    let mut all: Vec<Scaled>;
    if from == to {
        all = vec![Scaled { x: Dw::ONE, k: 0 }];
    } else {
        let at = r.join(stop)?;
        all = r.run(true, at + 2, stop)?;
        let back = r.run(false, at, stop)?;
        // two neighbouring values of the one and the other solution; both can't be 0
        let n = all.len();
        let (f, g) = ([all[n - 2], all[n - 1]], [back[back.len() - 1], back[back.len() - 2]]);
        // to the scale of the last of each
        let level = |a: Scaled, k: i32| a.x.mul_pow2(200 * (a.k - k));
        let (kf, kg) = (f[1].k, g[0].k);
        let (f, g) = (f.map(|a| level(a, kf)), g.map(|a| level(a, kg)));
        let c = (f[0] * g[0] + f[1] * g[1]) / (g[0].sqr() + g[1].sqr());
        all.truncate(n - 1);
        for a in &mut all {
            a.k -= kf;
        }
        all.extend(back.iter().rev().skip(1).map(|a| Scaled { x: a.x * c, k: a.k - kg }));
    }
    // A value that has cancelled to less than CLOSE times the next one may be a true 0 with rounding errors. Its integer
    // sum decides, not its size: SPEC.md, 4.4. (If all mid are 0, every second value came out as exactly 0.)
    if r.parts() != (0, 0) {
        for i in 1..all.len() {
            now_and_then(i, stop)?;
            let (next, j) = (all[i], from + 2 * (i as i64 - 1));
            let a = &mut all[i - 1];
            if close(*a, next)
                && Racah::new([j, j2, j3], [m1, m2, m3]).vanishes(stop)?
            {
                a.x = Dw::ZERO;
            }
        }
    }
    for (i, (a, j)) in all.iter().zip((from..).step_by(2)).enumerate() {
        now_and_then(i, stop)?;
        if a.k > -3 {
            norm = norm + a.x.mul_pow2(200 * a.k).sqr().mul_f64((j + 1) as f64);
        }
    }
    let mut scale = Dw::ONE / norm.sqrt();
    if (all[all.len() - 1].x.hi < 0.0) != odd((j2 - j3 - m1) / 2) {
        scale = -scale;
    }
    if stop() {
        return Err(Error::Cancelled);
    }
    Ok(Family { two_j1_min: from as i32, values: all.iter().map(|a| unscale(a.x * scale, a.k)).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn join(from: i64, to: i64, j2: i64, j3: i64, m1: i64, d: i64) -> i64 {
        let s = &mut || false;
        Recurrence::new(from, to, j2, j3, m1, d, s).unwrap().join(s).unwrap()
    }

    #[test]
    fn joints() {
        // j2 = 500, j3 = 12, m2 = 492, m3 = 12: 9 values, none in an oscillating part, the largest near the last
        assert_eq!(join(1008, 1024, 1000, 24, -1008, 24 - 984), 1008 + 14);
        // j2 = j3 = 1000, m = 0: all of it oscillates
        let j = join(0, 4000, 2000, 2000, 0, 0);
        assert!((1900..2100).contains(&j), "{j}");
        // three values: the only one between the ends
        assert_eq!(join(0, 4, 2, 2, 0, 0), 2);
        assert_eq!(join(0, 2, 1, 1, 0, 0), 0);
    }

    /// With scales that differ in both directions.
    #[test]
    fn candidates() {
        let s = |x: f64, k: i32| Scaled { x: Dw::from_f64(x), k };
        assert!(close(s(-1.0, 0), s(-1.1e9, 0)) && !close(s(1.0, 0), s(1.0e9, 0)));
        assert!(close(s(1.0e40, -1), s(1.0, 0)) && !close(s(1.0e52, -1), s(1.0, 0)));
        assert!(!close(s(1.0, 1), s(1.0e60, 0)) && close(s(1.0, 1), s(1.0e80, 0)));
    }

    #[test]
    fn rounded_once() {
        assert_eq!(unscale(Dw::ONE, 0), 1.0);
        assert_eq!(unscale(Dw::from_f64(3.0), -5), 3.0 * 2f64.powi(-1000));
        // 1.5 * 2^-1074 to even; a little less than that
        assert_eq!(unscale(Dw::from_f64(1.5 * 2f64.powi(126)), -6), 1e-323);
        assert_eq!(unscale(Dw::from_f64(1.4999999999999998 * 2f64.powi(126)), -6), 5e-324);
        assert_eq!(unscale(Dw::from_f64(-1.0), -6).to_bits(), (-0.0f64).to_bits());
        assert_eq!(unscale(Dw::from_f64(-1.0), -2_000_000).to_bits(), (-0.0f64).to_bits());
        assert_eq!(unscale(-Dw::ZERO, -1).to_bits(), 0);
    }
}
