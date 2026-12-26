//! One node: the angle and the weight, for the left half of the rule (k <= (n + 1)/2). SPEC.md, sections 3 and 5.
use crate::dd::Dw;
use crate::tables::*;

/// From here on the expansions; below, Newton's method on the recurrence.
pub(crate) const SWITCH: u64 = 101;

const fn dw(p: (f64, f64)) -> Dw {
    Dw { hi: p.0, lo: p.1 }
}

/// The polynomial with coefficients c from x^0 up, even and odd powers apart (half the waiting of Horner's rule in one row).
#[inline]
fn poly<const L: usize>(c: &[f64; L], x: f64) -> f64 {
    let y = x * x;
    let (mut even, mut odd) = (0.0, 0.0);
    let mut i = L;
    while i > 0 {
        i -= 1;
        if i % 2 == 0 {
            even = even * y + c[i];
        } else {
            odd = odd * y + c[i];
        }
    }
    even + x * odd
}

/// What belongs to n alone.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Fixed {
    n: u64,
    /// n + 1/2
    big: f64,
    /// pi/(n + 1/2)
    step: Dw,
    /// t = s (1 + sum g_i z^i) and dt/ds = 1 + sum dg_i z^i, z = s^2
    g: [f64; P1.len()],
    dg: [f64; P1.len()],
}

/// A node by its angle t in (0, pi/2] from the nearer end.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Half {
    pub t: Dw,
    pub cos: f64,
    /// 1 - cos t
    pub gap: f64,
    pub w: f64,
}

/// (sin t, cos t, 1 - cos t) for 0 < t <= pi/2, each to a relative error far below 2^-53.
fn trig(t: Dw) -> (Dw, Dw, Dw) {
    let low = t.hi <= QUARTER_PI.0;
    let r = if low { t } else { dw(HALF_PI) - t };
    let z = r * r;
    // the terms in plain f64 are below 1/190 of the sum, so their rounding is below 1/190 of 2^-53
    let s = r + r * z * (dw(SIN_HEAD) + z.hi * poly(&SIN_TAIL, z.hi));
    let v = z * ((dw(VERS_HEAD) + z.hi * poly(&VERS_TAIL, z.hi)) * z + 0.5);
    if low {
        (s, Dw::ONE - v, v)
    } else {
        (Dw::ONE - v, s, Dw::ONE - s)
    }
}

/// (P_n(x), P_(n-1)(x)) by the three-term recurrence, 1 <= n < SWITCH.
fn legendre(n: u64, x: Dw) -> (Dw, Dw) {
    let (mut p, mut q) = (x, Dw::ONE);
    for j in 1..n {
        let j = j as f64;
        let next = (x * p * (2.0 * j + 1.0) - q * j) / (j + 1.0);
        q = p;
        p = next;
    }
    (p, q)
}

impl Fixed {
    /// 1 <= n < 2^52, so n + 1/2 and 4k - 1 below are exact.
    pub fn new(n: u64) -> Fixed {
        let big = n as f64 + 0.5;
        let w = 1.0 / (big * big);
        let mut g = [0.0; P1.len()];
        let mut dg = g;
        for (i, (g, dg)) in g.iter_mut().zip(&mut dg).enumerate() {
            let p = |c: &[f64]| c.get(i).copied().unwrap_or(0.0);
            *g = w * (p(&P1) + w * (p(&P2) + w * (p(&P3) + w * p(&P4))));
            *dg = (2 * i + 1) as f64 * *g;
        }
        Fixed { n, big, step: dw(PI) / big, g, dg }
    }

    /// 1 <= k <= (n + 1)/2.
    pub fn half(&self, k: u64) -> Half {
        // j_k and the derivative of j with respect to pi k, minus 1
        let table = usize::try_from(k - 1).ok().and_then(|i| ZEROS.get(i));
        let (j, dj) = if let Some(&(hi, lo, d)) = table {
            (Dw { hi, lo }, d)
        } else {
            let b = dw(QUARTER_PI) * (4 * k - 1) as f64;
            let y = 1.0 / (b.hi * b.hi);
            (b + b.hi * (y * poly(&H, y)), y * poly(&DH, y))
        };
        let s = j / self.big;
        let z = s.hi * s.hi;
        let t = s + s.hi * poly(&self.g, z);
        if self.n < SWITCH {
            return self.newton(t);
        }
        let dt = poly(&self.dg, z);
        let (sin, cos, gap) = trig(t);
        let w = self.step * sin;
        let w = w + w.hi * (dt + dj + dt * dj);
        Half { t, cos: cos.hi, gap: gap.hi, w: w.hi }
    }

    /// Newton's method for P_n(cos t) = 0 from the expansion's value. Two steps at most: enough for all 2550 nodes with
    /// n < SWITCH, which the tests go through one by one.
    fn newton(&self, mut t: Dw) -> Half {
        let n = self.n as f64;
        let mut w = Dw::ZERO;
        for _ in 0..2 {
            let (sin, cos, _) = trig(t);
            let (p, q) = legendre(self.n, cos);
            let slope = (cos * p - q) * n / sin;
            let step = -(p / slope).hi;
            // dP/dt at the zero: P'' = -cot(t) P' there, up to step^2
            let at = slope - slope.hi * (step * cos.hi / sin.hi);
            w = Dw::from_f64(2.0) / (at * at);
            t = t + step;
            if step.abs() <= 1.0e-12 * t.hi {
                break;
            }
        }
        let (_, cos, gap) = trig(t);
        Half { t, cos: cos.hi, gap: gap.hi, w: w.hi }
    }
}

/// pi - t, rounded.
pub(crate) fn opposite(t: Dw) -> f64 {
    (dw(PI) - t).hi
}
