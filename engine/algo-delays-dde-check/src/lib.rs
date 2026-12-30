//! Independent checks of a solution of y'(t) = f(t, y(t), y(t-L_1), ...). Nothing here is taken from the solver.
//! `verify`: the returned steps against the equation itself. `Taylor` (taylor.rs): a second method, for polynomial f.

pub mod taylor;

/// One step of the output: the cubic with these end values and slopes on [t0, t1], used on [t0, end].
#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub t0: f64,
    pub t1: f64,
    pub end: f64,
    pub y0: Vec<f64>,
    pub f0: Vec<f64>,
    pub y1: Vec<f64>,
    pub f1: Vec<f64>,
}

impl Step {
    pub fn y(&self, i: usize, t: f64) -> f64 {
        let h = self.t1 - self.t0;
        let (x, u) = ((t - self.t0) / h, (self.t1 - t) / h);
        // the four cubic Hermite basis functions
        self.y0[i] * u * u * (1.0 + 2.0 * x) + self.y1[i] * x * x * (1.0 + 2.0 * u) + h * x * u * (u * self.f0[i] - x * self.f1[i])
    }
}

/// What is known about the problem and the claims to test.
pub struct Claim<'a> {
    pub lags: &'a [f64],
    pub t0: f64,
    /// Where the solution must end.
    pub tf: f64,
    pub y0: &'a [f64],
    /// Does y0 differ from the history's value at t0?
    pub y0_jumps: bool,
    /// Known jumps: (time, order).
    pub jumps: &'a [(f64, u32)],
    pub rtol: f64,
    pub atol: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Refusal {
    /// The steps don't join, run backwards, or don't start at (t0, y0) or end at tf.
    Mesh(usize),
    /// This point, where a derivative of order <= 3 may jump, isn't a mesh point.
    MissingBreak(f64),
    /// A slope at the start (false) or end (true) of a step isn't f there.
    Slope(usize, bool, f64),
    /// The change over a step isn't the integral of f along the solution: the step, and the difference in units of
    /// the tolerance.
    Defect(usize, f64),
    NotFinite(usize),
}

/// The sums p + (at most `left` lags), directly.
fn sums(p: f64, lags: &[f64], left: u32, out: &mut Vec<f64>) {
    out.push(p);
    if left > 0 {
        for l in lags {
            sums(p + l, lags, left - 1, out);
        }
    }
}

/// All points after t0 where a derivative of order <= 3 may jump.
pub fn expected_breaks(c: &Claim, tf: f64) -> Vec<f64> {
    let mut v = Vec::new();
    sums(c.t0, c.lags, if c.y0_jumps { 3 } else { 2 }, &mut v);
    for &(t, q) in c.jumps {
        if q <= 3 {
            if t < c.t0 {
                // (only sums that go past t0 at once count: before it the history is given)
                for l in c.lags {
                    if t + l > c.t0 && q < 3 {
                        sums(t + l, c.lags, 2 - q, &mut v);
                    }
                }
            } else {
                sums(t, c.lags, 3 - q.max(1), &mut v);
            }
        }
    }
    v.retain(|&t| t > c.t0 && t <= tf);
    v.sort_by(f64::total_cmp);
    v
}

/// f(t, y, z, dy) is the problem's own function and phi(t, out) its history. `defect` is the largest allowed local
/// defect in units of the tolerance, `slope` the same for h (slope - f). Returns the largest (slope, defect) found.
/// f must be smooth in t apart from the declared jumps, where it is asked one part in 1e13 inside the step.
pub fn verify(
    c: &Claim,
    steps: &[Step],
    f: &mut dyn FnMut(f64, &[f64], &[f64], &mut [f64]),
    phi: &mut dyn FnMut(f64, &mut [f64]),
    (slope, defect): (f64, f64),
) -> Result<(f64, f64), Refusal> {
    let n = c.y0.len();
    let (Some(first), Some(last)) = (steps.first(), steps.last()) else { return Err(Refusal::Mesh(0)) };
    if first.t0 != c.t0 || first.y0 != c.y0 {
        return Err(Refusal::Mesh(0));
    }
    for (i, s) in steps.iter().enumerate() {
        if s.y0.iter().chain(&s.f0).chain(&s.y1).chain(&s.f1).any(|v| !v.is_finite()) {
            return Err(Refusal::NotFinite(i));
        }
        let joins = i == 0 || (steps[i - 1].end == s.t0 && steps[i - 1].y1 == s.y0);
        if !(joins && s.t0 < s.end && s.end <= s.t1) || (s.end < s.t1 && i + 1 < steps.len()) {
            return Err(Refusal::Mesh(i));
        }
    }
    if last.end != c.tf {
        return Err(Refusal::Mesh(steps.len()));
    }
    let scale = c.lags.iter().fold(c.t0.abs().max(last.end.abs()), |m, l| m.max(*l));
    let tiny = 40.0 * f64::EPSILON * scale;
    let breaks = expected_breaks(c, last.end);
    for &p in &breaks {
        if p < last.end - tiny && !steps.iter().any(|s| (s.t0 - p).abs() <= tiny) {
            return Err(Refusal::MissingBreak(p));
        }
    }
    // The solution at s, seen from a step whose middle is `mid`: at a jump, the side on which mid - lag lies.
    let mut at = |s: f64, toward: f64, out: &mut [f64]| {
        let s = if (s - toward).abs() > 4.0 * tiny { s + (toward - s).signum() * tiny } else { s };
        if s < c.t0 {
            return phi(s, out);
        }
        let i = steps.partition_point(|x| x.end < s).min(steps.len() - 1);
        for (k, o) in out.iter_mut().enumerate() {
            *o = steps[i].y(k, s);
        }
    };
    let nodes = gauss5();
    let mut worst = (0.0f64, 0.0f64);
    let mut z = vec![0.0; n * c.lags.len()];
    let (mut y, mut dy, mut sum) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
    for (i, s) in steps.iter().enumerate() {
        let h = s.t1 - s.t0;
        let mid = s.t0 + 0.5 * h;
        let mut ask = |t: f64, y: &[f64], dy: &mut [f64]| {
            for (j, l) in c.lags.iter().enumerate() {
                at(t - l, mid - l, &mut z[j * n..(j + 1) * n]);
            }
            let t = t + (mid - t).signum() * if t == s.t0 || t == s.t1 { (1e-13 * h).max(f64::EPSILON * scale) } else { 0.0 };
            f(t, y, &z, dy);
        };
        let tol = |k: usize| (c.rtol * s.y0[k].abs().max(s.y1[k].abs())).max(c.atol);
        for (t, y, given, end) in [(s.t0, &s.y0, &s.f0, false), (s.t1, &s.y1, &s.f1, true)] {
            if s.end < s.t1 && end {
                continue; // (the end of a step cut by an event lies outside the solution)
            }
            ask(t, y, &mut dy);
            for k in 0..n {
                let d = h * (dy[k] - given[k]).abs() / tol(k);
                worst.0 = worst.0.max(d);
                if !(d <= slope) {
                    return Err(Refusal::Slope(i, end, d));
                }
            }
        }
        if s.end < s.t1 {
            continue;
        }
        sum.fill(0.0);
        // (twice 5 points: exact for the cubic's own part up to degree 9)
        for half in [-0.5, 0.5] {
            for (x, w) in nodes {
                let t = mid + 0.5 * h * (half + 0.5 * x);
                for (k, o) in y.iter_mut().enumerate() {
                    *o = s.y(k, t);
                }
                ask(t, &y, &mut dy);
                sum.iter_mut().zip(&dy).for_each(|(a, d)| *a += 0.25 * h * w * d);
            }
        }
        for k in 0..n {
            let d = (s.y1[k] - s.y0[k] - sum[k]).abs() / tol(k);
            worst.1 = worst.1.max(d);
            if !(d <= defect) {
                return Err(Refusal::Defect(i, d));
            }
        }
    }
    Ok(worst)
}

/// Gauss-Legendre with 5 points on [-1, 1]: (node, weight).
fn gauss5() -> [(f64, f64); 5] {
    let r = (10.0f64 / 7.0).sqrt();
    let (p, q) = ((5.0 - 2.0 * r).sqrt() / 3.0, (5.0 + 2.0 * r).sqrt() / 3.0);
    let (u, v) = ((322.0 + 13.0 * 70f64.sqrt()) / 900.0, (322.0 - 13.0 * 70f64.sqrt()) / 900.0);
    [(-q, v), (-p, u), (0.0, 128.0 / 225.0), (p, u), (q, v)]
}

#[test]
fn gauss_rule_is_exact_up_to_degree_9() {
    for k in 0..=9 {
        let want = if k % 2 == 0 { 2.0 / (k + 1) as f64 } else { 0.0 };
        assert!((gauss5().iter().map(|(x, w)| w * x.powi(k)).sum::<f64>() - want).abs() < 1e-15);
    }
}
