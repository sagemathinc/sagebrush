//! The polynomials that continue the not-a-knot spline beyond the ends of an axis: the rule of `itp.piecewise-cubic` ("Beyond the ends"), as weights of the data.
use crate::dd::{two_product, two_sum, Dw};
use crate::interpolant::{from_cubic, ldexp, pow2, Axis};
use crate::{Cancel, Error};
use pwcubic::{NanY, Outside, Pp, Samples, Slopes, XOrder};

/// How many points at most decide the curve there; the slope at the last of them then counts less than 2^-54.
const DEEP: usize = 58;

/// c1, c2, c3 of y_e + c1 s + c2 s^2 + c3 s^3, s = (q - end) 2^-reach, as weights of the values, from the end inwards, and of the slope at the last point used.
pub(crate) struct Beyond {
    right: bool,
    /// [point][coefficient]
    w: Vec<[Dw; 3]>,
    /// The weights of the slope at the last point of `w` (none: 0).
    slope: [f64; 3],
}

impl Beyond {
    /// None: the steps are too different in size for the pairs, or a weight is out of their range (`slow` does it).
    pub(crate) fn new(x: &Axis, right: bool) -> Option<Beyond> {
        let n = x.scaled.len();
        let reach = x.reach(right);
        let at = |i: usize| ldexp(x.scaled[if right { n - 1 - i } else { i }], -reach) * if right { -1.0 } else { 1.0 };
        let steps = n.min(DEEP) - 1;
        let h: Vec<Dw> = (0..steps).map(|i| Dw::from_sum(at(i + 1), -at(i))).collect();
        if h.iter().any(|h| !(h.hi >= pow2(-200) && h.hi <= pow2(200))) {
            return None;
        }
        let (mut rows, slope) = if n < 5 { (few(&h), [0.0; 3]) } else { many(&h, n)? };
        // (the slope at the last point is given in the scaled coordinate)
        let mut slope = slope.map(|v| ldexp(v, reach));
        if right {
            // (s changes sign, and the slope)
            for r in &mut rows {
                (r[0], r[2]) = (-r[0], -r[2]);
            }
            slope[1] = -slope[1];
        }
        Some(Beyond { right, w: rows, slope })
    }

    /// The three coefficients for one column y with slopes d: the dot product of Ogita, Rump, Oishi (Algorithm 5.3), with the low parts of the weights in the sum of what was rounded.
    pub(crate) fn at(&self, x: &Axis, y: &[f64], d: &[f64], a: usize, cancel: Cancel) -> Result<[f64; 3], Error> {
        let n = y.len();
        let i = |k: usize| if self.right { n - 1 - k } else { k };
        let mut s = [0.0f64; 3];
        let mut e = [0.0f64; 3];
        let mut z = [0.0f64; 3];
        for (k, w) in self.w.iter().enumerate() {
            let y = y[i(k)];
            for j in 0..3 {
                let (h, r) = two_product(w[j].hi, y);
                let (t, q) = two_sum(s[j], h);
                s[j] = t;
                e[j] += q + (r + w[j].lo * y);
                z[j] += h.abs();
            }
        }
        let last = d[i(self.w.len() - 1)];
        let mut c = [0.0; 3];
        for j in 0..3 {
            // (what is left of terms that cancel is nothing)
            let v = s[j] + (e[j] + self.slope[j] * last);
            c[j] = if v.abs() < pow2(-96) * z[j] { 0.0 } else { v };
        }
        // (a number out of range on the way)
        if !(z.iter().all(|&z| z < pow2(900)) && c.iter().all(|c| c.is_finite())) {
            return slow(x, y, self.right, a, cancel);
        }
        Ok(c)
    }

}

/// 3 or 4 points: the coefficients of Lagrange's polynomials; the other points are at s >= 0, so nothing cancels.
fn few(h: &[Dw]) -> Vec<[Dw; 3]> {
    let mut x = vec![Dw::ZERO];
    for &h in h {
        x.push(x[x.len() - 1] + h);
    }
    // (differences of points as sums of steps)
    let gap = |i: usize, j: usize| h[i.min(j)..i.max(j)].iter().fold(Dw::ZERO, |s, &h| s + h);
    (0..x.len()).map(|k| {
        let (mut e1, mut e2, mut below) = (Dw::ZERO, Dw::ZERO, Dw::ONE);
        for j in (0..x.len()).filter(|&j| j != k) {
            e2 = e2 + e1 * x[j];
            e1 = e1 + x[j];
            below = below * if j < k { gap(j, k) } else { -gap(k, j) };
        }
        let one = Dw::ONE;
        if x.len() == 4 { [e2 / below, -e1 / below, one / below] } else { [-e1 / below, one / below, Dw::ZERO] }
    }).collect()
}

/// 5 points or more. The equations of the slopes and their elimination: `itp.piecewise-cubic`, SPEC.md, proof 6 (no cancellation in the pivots).
fn many(h: &[Dw], n: usize) -> Option<(Vec<[Dw; 3]>, [f64; 3])> {
    let (one, two) = (Dw::ONE, Dw::from_f64(2.0));
    let zero = Dw::ZERO;
    // (P_i, r_i), i = 1.., until the slope there no longer matters
    let mut el = vec![(zero, zero), (h[0] + h[1], h[1] / (h[0] + h[1]))];
    let mut counts = 1.0 - el[1].1.hi;
    let mut i = 1;
    while i + 2 < h.len() && !(counts < pow2(-56) && i > 3) {
        i += 1;
        let e = h[i] * (one + el[i - 1].1);
        let p = h[i - 1] * 2.0 + e;
        el.push((p, (h[i - 1] + e) / p));
        counts *= 1.0 - el[i].1.hi;
    }
    // Slopes d_1..d_i follow from the equations 1..i and d_{i+1}; the points used are 0..=i+1
    let whole = i + 3 == n;
    let points = if whole { n } else { i + 2 };
    // each run: the data y = 1 at one point (`None`: the given slope d_{i+1} = 1)
    let run = |k: Option<usize>| {
        let y = |j: usize| if Some(j) == k { one } else { zero };
        let m = |j: usize| (y(j + 1) - y(j)) / h[j];
        let b = el[1].1;
        let mut r = vec![zero, h[1] * b * m(0) + h[0] * (two + b) * m(1)];
        for j in 2..=i {
            let v = (h[j] * m(j - 1) + h[j - 1] * m(j)) * 3.0 - h[j] * r[j - 1] / el[j - 1].0;
            r.push(v);
        }
        let mut d = vec![zero; i + 2];
        d[i + 1] = if whole {
            let (u, v) = (h[i], h[i + 1]);
            let b = u / (u + v);
            (u * b * m(i + 1) + v * (two + b) * m(i) - v * r[i] / el[i].0) / (u + v * el[i].1)
        } else if k.is_none() { one } else { zero };
        for j in (1..=i).rev() {
            d[j] = (r[j] - if j == 1 { h[0] } else { h[j - 1] } * d[j + 1]) / el[j].0;
        }
        let cubic = |j: usize, u: Dw, v: Dw| [(m(j) * 3.0 - u * 2.0 - v) / h[j], (u + v - m(j) * 2.0) / h[j] / h[j]];
        if h[0].hi >= h[1].hi {
            let t = h[0] + h[1];
            let first = ((h[0] * 3.0 + h[1] * 2.0) * h[1] * m(0) + h[0] * h[0] * m(1)) / t;
            let d0 = (first - t * d[1]) / h[1];
            let [c2, c3] = cubic(0, d0, d[1]);
            [d0, c2, c3]
        } else {
            // (the second piece, moved to the end)
            let [c2, c3] = cubic(1, d[1], d[2]);
            let u = c3 * 3.0 * h[0];
            [d[1] - (c2 * 2.0 - u) * h[0], c2 - u, c3]
        }
    };
    let w: Vec<[Dw; 3]> = (0..points).map(|k| run(Some(k))).collect();
    let slope = if whole { [0.0; 3] } else { run(None).map(|p| p.hi) };
    w.iter().flatten().all(|p| p.hi == 0.0 || (p.hi.abs() < pow2(900) && p.hi.abs() > pow2(-900))).then_some((w, slope))
}

/// The same from the pack itself, read off the derivatives at the double next to the end. It has a separate exponent where that is needed.
pub(crate) fn slow(x: &Axis, y: &[f64], right: bool, a: usize, cancel: Cancel) -> Result<[f64; 3], Error> {
    let go = || {
        let t: Vec<f64> = x.scaled.iter().map(|&t| ldexp(t, -x.reach(right))).collect();
        let p = Pp::interpolate(&Samples::new(&t, y, 1, XOrder::Strict, cancel)?, &Slopes::Spline, NanY::Propagate, cancel)?;
        let end = if right { t[t.len() - 1] } else { t[0] };
        let q = if right { end.next_up() } else { end.next_down() };
        let s = q - end;
        let d = |nu| Ok(p.eval(&[q], nu, Outside::Extrapolate, cancel)?.first().copied().unwrap_or(f64::NAN));
        let (d1, d2, d3) = (d(1)?, d(2)?, d(3)?);
        let c3 = d3 / 6.0;
        let c2 = 0.5 * d2 - 3.0 * c3 * s;
        Ok([d1 - 2.0 * c2 * s - 3.0 * c3 * s * s, c2, c3])
    };
    go().map_err(|e| from_cubic(e, a))
}
