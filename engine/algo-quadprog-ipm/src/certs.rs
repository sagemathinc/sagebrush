//! Everything that is claimed is measured here, on the original data. The definitions are those of SPEC.md.

use crate::acc::{minus, top, Acc};
use crate::poll::Poll;
use crate::{Certificate, Csc, Problem, Solution, Status};

fn norm(v: &[f64]) -> f64 {
    v.iter().fold(0f64, |a, x| a.max(x.abs()))
}

/// What the rounding of the numbers in an answer may cost, relative to the terms of a sum: 4 units in the last place.
const ROUND: f64 = 4.0 * f64::EPSILON;
/// It is excused up to this part of the unit. Beyond, f64 can't tell what the answer is worth.
const EXCUSED: f64 = 1e-3;

/// The sizes against which each row, column and pair is judged. They belong to the problem, not to an answer.
pub struct Units {
    /// The point of [l, u] nearest to 0.
    pub c: Vec<f64>,
    /// q + Pc, and what is left of it when rounding dust is taken for 0.
    pub cost: Vec<Acc>,
    /// 1 + |side - c| for l and u.
    bound: Vec<[f64; 2]>,
    /// |side - (Ac)_i| for rl and ru.
    row: Vec<[f64; 2]>,
    /// The same as `size` for the rows of A and of P.
    coef: Vec<[f64; 2]>,
    curve: Vec<[f64; 2]>,
    /// P_jj, 0 where there is none.
    bend: Vec<f64>,
    /// Size of the costs around each column; 0: no cost reaches it.
    pub col: Vec<f64>,
    /// The same for a multiplier of each row.
    pub mult: Vec<f64>,
    tol: f64,
    /// Is the gap also held against the objective? Not in auxiliary programs, where only certificates count.
    strict: bool,
    /// tol (1 + the largest |q_j|): rounding in the stationarity is not excused beyond this.
    most: f64,
}

/// Smallest and largest |entry| of each row.
fn extremes(c: &Csc, both: bool) -> Vec<[f64; 2]> {
    let mut t = vec![[f64::INFINITY, 0.0]; c.nrows];
    let mut see = |i: usize, v: f64| t[i] = [t[i][0].min(v), t[i][1].max(v)];
    for j in 0..c.ncols {
        for (i, v) in c.col(j) {
            see(i, v.abs());
            if both && i != j {
                see(j, v.abs());
            }
        }
    }
    t
}

/// The largest |entry| that x - c meets in each row: max |entry| at most, max |entry (x_j - c_j)| + min |entry| if that is less.
fn reach(c: &Csc, both: bool, dx: &[f64], size: &[[f64; 2]]) -> Vec<f64> {
    let mut t = vec![0f64; c.nrows];
    for j in 0..c.ncols {
        for (i, v) in c.col(j) {
            t[i] = top(t[i], (v * dx[j]).abs());
            if both {
                t[j] = top(t[j], (v * dx[i]).abs());
            }
        }
    }
    t.iter().zip(size).map(|(t, s)| if s[1] == 0.0 { 0.0 } else { s[1].min(t + s[0]) }).collect()
}

impl Units {
    #[cfg(test)]
    pub fn new(pr: &Problem, tol: f64, strict: bool) -> Units {
        Units::within(pr, tol, strict, &Poll::new(&|| false)).unwrap()
    }

    /// `None`: cancelled.
    pub fn within(pr: &Problem, tol: f64, strict: bool, stop: &Poll) -> Option<Units> {
        let (m, n) = (pr.rl.len(), pr.q.len());
        let c: Vec<f64> = (0..n).map(|j| 0f64.max(pr.l[j]).min(pr.u[j])).collect();
        let mut cost = pr.p.sym_mul_acc(&c);
        let ac = pr.a.mul_acc(&c);
        let work = pr.p.rowind.len() + pr.a.rowind.len() + n + m;
        if stop.pass(2 * work) {
            return None;
        }
        let byrow = pr.a.rows();
        let mut col = vec![0f64; n];
        let mut bend = vec![0f64; n];
        for j in 0..n {
            cost[j].add(pr.q[j]);
            for (i, v) in pr.p.col(j) {
                col[j] = col[j].max(v.abs());
                col[i] = col[i].max(v.abs());
                if i == j {
                    bend[j] = v;
                }
            }
        }
        for ((t, q), own) in col.iter_mut().zip(&cost).zip(&pr.q) {
            let v = q.value().abs();
            if v > ROUND * q.size {
                *t += v.min(own.abs());
            }
        }
        if stop.pass(2 * work) {
            return None;
        }
        let away = |s: f64, mut v: Acc| {
            v.add(-s);
            v.value().abs()
        };
        let row = (0..m).map(|i| [pr.rl[i], pr.ru[i]].map(|s| if s.is_finite() { away(s, ac[i]) } else { 0.0 })).collect();
        let bound = (0..n).map(|j| [pr.l[j], pr.u[j]].map(|s| if s.is_finite() { 1.0 + (s - c[j]).abs() } else { 0.0 })).collect();
        // 0 means "none yet"
        let held = |t: f64| t.clamp(f64::MIN_POSITIVE, f64::MAX);
        // breadth first: a row gets its unit from the cheapest of the columns that have one, a column without costs from its rows
        let mut mult = vec![0f64; m];
        let mut at: Vec<usize> = (0..n).filter(|&j| col[j] > 0.0).collect();
        while !at.is_empty() {
            let mut rows = Vec::new();
            for &j in &at {
                for (i, v) in pr.a.col(j) {
                    let t = held(col[j] / v.abs());
                    if mult[i] == 0.0 {
                        rows.push(i);
                        mult[i] = -t;
                    } else if mult[i] < 0.0 {
                        mult[i] = mult[i].max(-t);
                    }
                }
            }
            let mut next = Vec::new();
            for &i in &rows {
                mult[i] = -mult[i];
                for &(j, v) in &byrow.1[byrow.0[i]..byrow.0[i + 1]] {
                    let t = held(mult[i] * v.abs());
                    if col[j] == 0.0 {
                        next.push(j);
                        col[j] = -t;
                    } else if col[j] < 0.0 {
                        col[j] = col[j].max(-t);
                    }
                }
            }
            for &j in &next {
                col[j] = -col[j];
            }
            if stop.pass(rows.len() + next.len()) {
                return None;
            }
            at = next;
        }
        if stop.pass(2 * work) {
            return None;
        }
        Some(Units { c, cost, bound, row, coef: extremes(&pr.a, false), curve: extremes(&pr.p, true), bend, col, mult, tol, strict, most: tol * (1.0 + norm(&pr.q)) })
    }
}

impl Units {
    /// The unit of stationarity in column j, where the entries of P reach this far.
    fn near(&self, j: usize, curve: f64) -> f64 {
        if curve > 0.0 {
            self.col[j].min(curve + self.cost[j].value().abs())
        } else {
            self.col[j]
        }
    }
}

/// Residuals and gap of (x, y, z).
#[derive(Clone, Copy)]
pub struct Measure {
    pub objective: f64,
    pub gap: f64,
    /// Largest violation of a row and largest entry of Px + q - A'y - z, with bounds for the rounding in them.
    pub primal: f64,
    pub dual: f64,
    /// The same relative to the units; and the largest of all relative errors: at most `tol` means optimal.
    pub primal_error: f64,
    pub dual_error: f64,
    pub error: f64,
    /// The terms of the gap by absolute value, without what rounding may cost, and the size of the objective's own terms.
    /// They have no floor: `run` uses them to go on where a unit is much larger than the numbers in it.
    pub slack: f64,
    pub scale: f64,
    /// Does the objective still fall in the direction of an infinite bound, by more than rounding?
    pub open: bool,
    /// Could one variable alone still lower the objective by more than the tolerance?
    pub loose: bool,
}

/// (v - what rounding may cost) / unit
fn relative(v: f64, free: f64, unit: f64) -> f64 {
    // a unit beyond the range of f64 is its end, so that a violation is never divided to 0; nothing is excused by an amount that isn't known
    let unit = if unit > f64::MAX { f64::MAX } else { unit };
    let t = v - if free < f64::INFINITY { free.min(EXCUSED * unit) } else { 0.0 };
    if t <= 0.0 {
        0.0
    } else if t.is_nan() || unit <= 0.0 {
        f64::INFINITY
    } else {
        t / unit
    }
}

impl Measure {
    pub const NONE: Measure =
        Measure { objective: f64::NAN, gap: f64::NAN, primal: f64::NAN, dual: f64::NAN, primal_error: f64::NAN, dual_error: f64::NAN, error: f64::INFINITY, slack: f64::INFINITY, scale: 0.0, open: false, loose: false };

    pub fn new(pr: &Problem, un: &Units, x: &[f64], y: &[f64], z: &[f64]) -> Measure {
        Measure::within(pr, un, x, y, z, &Poll::new(&|| false))
    }

    /// `NONE` after a cancel.
    pub fn within(pr: &Problem, un: &Units, x: &[f64], y: &[f64], z: &[f64], stop: &Poll) -> Measure {
        let (m, n) = (pr.rl.len(), pr.q.len());
        let work = pr.p.rowind.len() + pr.a.rowind.len() + n + m;
        if stop.hit() {
            return Measure::NONE;
        }
        // in twice the precision: with large x or y the residuals are far below the rounding error of their terms
        let ax = pr.a.mul_acc(x);
        let px = pr.p.sym_mul_acc(x);
        if stop.pass(work) {
            return Measure::NONE;
        }
        let dx: Vec<(f64, f64)> = x.iter().zip(&un.c).map(|(a, b)| minus(*a, *b)).collect();
        let near: Vec<f64> = dx.iter().map(|d| d.0).collect();
        let (mut primal, mut primal_error, mut pairs) = (0f64, 0f64, 0f64);
        let mut gap = Acc::default();
        let (mut slip, mut slack) = (0f64, 0f64);
        let mut objective = Acc::default();
        for j in 0..n {
            objective.add_pair(0.5 * x[j], px[j].pair());
            objective.add_prod(x[j], pr.q[j]);
        }
        let objective = objective.value();
        // what the gap may be
        let entry = un.tol * (1.0 + objective.abs());
        let mut look = |v: &Acc, sides: [f64; 2], unit: [f64; 2], t: f64, price: f64| {
            for (k, sign) in [(0, -1.0), (1, 1.0)] {
                if sides[k].is_infinite() {
                    continue;
                }
                let mut d = *v;
                d.add(-sides[k]);
                let out = sign * d.value();
                // (a side that is met by the computed value alone counts too; the first test is there for NaN)
                if !(out <= 0.0) || out + d.error() > 0.0 {
                    primal = top(primal, out + d.error());
                    primal_error = top(primal_error, relative(out + d.error(), ROUND * d.size, unit[k]));
                }
                if t * sign < 0.0 {
                    let (h, l) = d.pair();
                    gap.add_pair(t, (h, l));
                    slip += t.abs() * d.drift();
                    slack += t.abs() * out.abs();
                    pairs = top(pairs, relative(t.abs() * d.most(), (ROUND * t.abs() * d.size).min(entry), (price + t.abs()) * unit[k]));
                }
            }
        };
        let coef = reach(&pr.a, false, &near, &un.coef);
        for i in 0..m {
            look(&ax[i], [pr.rl[i], pr.ru[i]], un.row[i].map(|t| t + coef[i]), y[i], un.mult[i]);
        }
        for j in 0..n {
            let mut v = Acc::default();
            v.add(x[j]);
            look(&v, [pr.l[j], pr.u[j]], un.bound[j], z[j], un.col[j]);
        }
        if stop.pass(work) {
            return Measure::NONE;
        }
        let (mut dual, mut dual_error) = (0f64, 0f64);
        // (1/2) dx'P dx: far out along a direction where P is flat its terms cancel, and only what is certain counts
        let (mut bend, mut lost) = (Acc::default(), 0f64);
        for (d, r) in near.iter().zip(pr.p.sym_mul_acc(&near)) {
            bend.add_pair(0.5 * d, r.pair());
            lost += d.abs() * r.drift();
        }
        let (mut full, comp, mut open) = (0f64, slack, false);
        let mut drive = 0f64;
        let (mut scale, mut least) = (0f64, f64::INFINITY);
        let curve = reach(&pr.p, true, &near, &un.curve);
        if stop.pass(work) {
            return Measure::NONE;
        }
        for j in 0..n {
            let mut r = px[j];
            r.add(pr.q[j]);
            r.add(-z[j]);
            for (i, v) in pr.a.col(j) {
                r.add_prod(-v, y[i]);
            }
            dual = top(dual, r.most());
            dual_error = top(dual_error, relative(r.most(), (ROUND * r.size).min(un.most), un.near(j, curve[j])));
            let (h, l) = r.pair();
            gap.add_pair(h, dx[j]);
            gap.add_pair(l, dx[j]);
            slip += r.drift() * near[j].abs();
            let side = if h > 0.0 { pr.l[j] } else { pr.u[j] };
            full += (h * if side.is_finite() { x[j] - side } else { near[j] }).abs();
            if un.bend[j] > 0.0 {
                // x_j alone can go |r_j| / P_jj, or as far as its bound; x_j - c_j says nothing about that where x is still at c
                drive += h.abs() * (h.abs() / un.bend[j]).min((x[j] - side).abs());
            }
            open |= side.is_infinite() && h.abs() > ROUND * r.size;
            scale += (un.cost[j].value() * near[j]).abs();
            if un.col[j] > 0.0 {
                least = least.min(un.col[j]);
            }
        }
        if stop.pass(work) {
            return Measure::NONE;
        }
        scale += top(bend.value() - bend.error() - lost, 0.0);
        let (gap, slip) = (gap.value(), slip + gap.error());
        let gap_error = relative(gap.abs() + slip, 0.0, scale.max(0.0) + if least.is_finite() { least } else { 0.0 });
        let mut error = top(top(primal_error, dual_error), top(pairs, gap_error));
        if un.strict {
            error = top(error, (gap.abs() + slip) / (1.0 + objective.abs()));
        }
        let slack = comp + full + slip;
        if !(objective.is_finite() && gap.is_finite() && primal.is_finite() && dual.is_finite() && slack.is_finite() && scale.is_finite()) {
            error = f64::INFINITY;
        }
        // twice what x_j alone could still gain: it counts only if the objective would show it
        let loose = drive > un.tol * (1.0 + objective.abs());
        let slack = if loose { slack + drive.min(1e300) } else { slack };
        Measure { objective, gap, primal, dual, primal_error, dual_error, error, slack, scale: scale.max(0.0), open, loose }
    }

    pub fn feasible(&self, tol: f64) -> bool {
        self.primal.is_finite() && self.primal_error <= tol
    }
}

pub fn solution(status: Status, ms: &Measure, x: Vec<f64>, y: Vec<f64>, z: Vec<f64>, iterations: usize, certificate: Certificate) -> Solution {
    Solution {
        status,
        objective: ms.objective,
        dual_objective: ms.objective - ms.gap,
        gap: ms.gap,
        primal_residual: ms.primal,
        dual_residual: ms.dual,
        x,
        y,
        z,
        iterations,
        certificate,
        factor_nonzeros: 0,
    }
}

/// Largest relative error of a weak proof, and the smallest radius that is reported.
const SMALL: f64 = 1e-8;
const RADIUS: f64 = 1e8;

/// v times the power of two that brings its largest entry into (1/2, 1].
fn halves(v: &[f64]) -> Option<Vec<f64>> {
    let big = norm(v);
    if !(big > 0.0 && big.is_finite()) || v.iter().any(|t| t.is_nan()) {
        return None;
    }
    // in two steps, because 2^-e itself can be out of range; the logarithm can be one off
    let e = -big.log2().ceil();
    let (f, g) = ((e / 2.0).floor().exp2(), (e / 2.0).ceil().exp2());
    let last = match big * f * g {
        t if t > 1.0 => 0.5,
        t if t <= 0.5 => 2.0,
        _ => 1.0,
    };
    Some(v.iter().map(|t| t * f * g * last).collect())
}

/// Row multipliers that prove that there is no feasible point, or none within a radius. Multipliers of infinite sides are dropped.
pub fn farkas(pr: &Problem, y: &[f64]) -> Option<Certificate> {
    // without the multipliers of infinite sides, before the size is set
    let y: Vec<f64> = y.iter().enumerate().map(|(i, &t)| if (if t > 0.0 { pr.rl[i] } else { pr.ru[i] }).is_infinite() { 0.0 } else { t }).collect();
    let y = halves(&y)?;
    let mut value = Acc::default();
    for (i, &t) in y.iter().enumerate().filter(|t| *t.1 != 0.0) {
        value.add_prod(t, if t > 0.0 { pr.rl[i] } else { pr.ru[i] });
    }
    let mut z = vec![0.0; pr.q.len()];
    // e = A'y + z: what it costs at finite sides, and its largest entry where x_j can be far away
    let (mut paid, mut dust) = (0f64, 0f64);
    for (j, zj) in z.iter_mut().enumerate() {
        let mut sum = Acc::default();
        for (i, v) in pr.a.col(j) {
            sum.add_prod(-v, y[i]);
        }
        let (mut t, e) = (sum.value(), sum.error());
        if !(t + e).is_finite() {
            return None;
        }
        let (lo, hi) = (pr.l[j], pr.u[j]);
        if lo.is_finite() || hi.is_finite() {
            // toward the side where the rest is paid by the finite bound
            let mut cost = e;
            if e > 0.0 && lo.is_finite() != hi.is_finite() {
                let sign = if lo.is_finite() { 1.0 } else { -1.0 };
                t -= sign * 2.0 * e;
                cost = 4.0 * e;
            }
            let side = if t > 0.0 { lo } else { hi };
            if side.is_finite() {
                *zj = t;
                if t != 0.0 {
                    value.add_prod(t, side);
                }
                paid += cost * [lo, hi].iter().filter(|v| v.is_finite()).fold(0f64, |a, v| a.max(v.abs()));
                continue;
            }
            // t belongs to the infinite side: the finite one pays for the product with itself, the distance from it is left
            let base = if lo.is_finite() { lo } else { hi };
            value.add_prod(sum.value(), base);
            paid += e * base.abs();
        }
        dust = dust.max(sum.most());
    }
    let least = value.value() - value.error();
    if !(least > 4.0 * paid && least.is_finite()) || least < f64::MIN_POSITIVE {
        return None;
    }
    let margin = 0.5 * least;
    let radius = if dust == 0.0 { f64::INFINITY } else { (margin / dust).min(f64::MAX) };
    (radius >= RADIUS).then_some(Certificate::Farkas { y, z, margin, radius })
}

/// A direction in which the objective falls for ever, if `x` points along one, or nearly.
pub fn ray(pr: &Problem, x: &[f64]) -> Option<Certificate> {
    let clip = |j: usize, t: f64| if (t < 0.0 && pr.l[j].is_finite()) || (t > 0.0 && pr.u[j].is_finite()) { 0.0 } else { t };
    let d = halves(&x.iter().enumerate().map(|(j, &t)| clip(j, t)).collect::<Vec<f64>>())?;
    let mut slope = Acc::default();
    for (t, q) in d.iter().zip(&pr.q) {
        slope.add_prod(-t, *q);
    }
    if !(slope.value() - slope.error() > 0.0) {
        return None;
    }
    // against the sum of the terms: d is a ray of rows whose entries are changed by this, relatively. Never 0, though the quotient can
    // fall below the range of f64 and the sum can leave it
    let part = |r: &Acc| match r.most() / r.size {
        _ if r.size == f64::INFINITY => f64::INFINITY,
        t if t < f64::MIN_POSITIVE => f64::MIN_POSITIVE,
        t => t,
    };
    let mut defect = 0f64;
    for r in pr.p.sym_mul_acc(&d) {
        if r.most() != 0.0 {
            defect = top(defect, part(&r));
        }
    }
    for (i, r) in pr.a.mul_acc(&d).iter().enumerate() {
        // the sign itself may be uncertain when |Ad| is below its error
        let (v, e) = (r.value(), r.error());
        if v.is_nan() || (v - e < 0.0 && pr.rl[i].is_finite()) || (v + e > 0.0 && pr.ru[i].is_finite()) {
            defect = top(defect, part(r));
        }
    }
    // rounded up
    let defect = if defect > 0.0 { defect * (1.0 + 1e-15) + 1e-300 } else { defect };
    // an exact ray is a proof however slowly the objective falls; otherwise it must fall much faster than the direction leaves the cone
    let steep = slope.value() - slope.error() > SMALL * slope.size;
    (defect == 0.0 || steep && defect <= SMALL * (slope.value() / slope.size)).then_some(Certificate::Ray { d, defect })
}

/// Nothing is left open: `Farkas` with an infinite radius, `Ray` with defect 0.
pub fn complete(c: &Certificate) -> bool {
    match c {
        Certificate::Farkas { radius, .. } => *radius == f64::INFINITY,
        Certificate::Ray { defect, .. } => *defect == 0.0,
        _ => false,
    }
}

/// A complete proof next to v: multiples of v rounded to integers, for data that are small integers.
pub fn snap(v: &[f64], test: impl Fn(&[f64]) -> Option<Certificate>) -> Option<Certificate> {
    let big = norm(v);
    if !(big > 0.0 && big.is_finite()) {
        return None;
    }
    // times the first of 1 to 24 that makes everything an integer to 1e-6
    let k = (1..=24).find(|&k| v.iter().all(|t| {
        let s = t / big * k as f64;
        (s - s.round()).abs() <= 1e-6
    }))?;
    let w: Vec<f64> = v.iter().map(|t| (t / big * k as f64).round()).collect();
    test(&w).filter(complete)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sparse::Csc;
    const INF: f64 = f64::INFINITY;
    fn lp(q: &[f64], rows: &[&[f64]], rl: &[f64], ru: &[f64], l: &[f64], u: &[f64]) -> Problem {
        let n = q.len();
        let a = Csc::from_cols(rl.len(), (0..n).map(|j| (0..rl.len()).map(|i| (i, rows[i][j])).filter(|t| t.1 != 0.0).collect()));
        Problem { p: Csc::zeros(n, n), q: q.to_vec(), a, rl: rl.to_vec(), ru: ru.to_vec(), l: l.to_vec(), u: u.to_vec() }
    }
    #[test]
    fn proofs_and_their_radius() {
        // x >= 2 (row 0), x >= 0 (row 1), 0 <= x <= 1; the second multiplier has the sign of the missing upper side
        let pr = lp(&[0.0], &[&[1.0], &[1.0]], &[2.0, 0.0], &[INF; 2], &[0.0], &[1.0]);
        let c = farkas(&pr, &[1.0, -0.5]).unwrap();
        assert_eq!(c, Certificate::Farkas { y: vec![1.0, 0.0], z: vec![-1.0], margin: 0.5, radius: INF });
        assert_eq!(farkas(&pr, &[0.0, 1.0]), None);
        assert_eq!(farkas(&pr, &[f64::NAN, 1.0]), None);
        for big in [f64::MAX, 5e-324, 2f64.powi(500) * (1.0 + f64::EPSILON)] {
            let y = halves(&[-big, 0.0]).unwrap()[0];
            assert!(-1.0 <= y && y < -0.5, "{big} {y}");
        }
        // 5e-9 x1 + x2 >= 2, x2 <= 1 is feasible from x1 = 2e8 on
        let pr = lp(&[1.0, 0.0], &[&[5e-9, 1.0]], &[2.0], &[INF], &[0.0; 2], &[INF, 1.0]);
        assert!(!complete(&farkas(&pr, &[1.0]).unwrap()));
        // x1 - x2 = 1 = x2 - x1 in units that hide it: no complete proof from inexact multipliers, none at all with an offset
        let t = 1.7e9;
        let pr = lp(&[0.0; 2], &[&[1.0, -1.0], &[-1.0, 1.0]], &[-41.0, 39.0], &[INF; 2], &[t; 2], &[INF; 2]);
        assert_eq!(farkas(&pr, &[1.0, 0.99999999637]), None);
        // 5e-9 x1 + x2 <= 1 bounds -x1
        let pr = lp(&[-1.0, 0.0], &[&[5e-9, 1.0]], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
        assert_eq!(ray(&pr, &[1.0, 0.0]), None);
        // a defect of 5e-9 is too much for a slope that is 0.05 of its terms
        let q = |t: f64| lp(&[-1.0, t], &[&[1.0, -1.0]], &[0.0], &[0.0], &[0.0; 2], &[INF; 2]);
        assert!(!complete(&ray(&q(0.0), &[1.0, 1.0 - 1e-8]).unwrap()));
        assert_eq!(ray(&q(0.9), &[1.0, 1.0 - 1e-8]), None);
        let pr = lp(&[-1.0, 0.0], &[&[1.0, -3.0]], &[0.0], &[0.0], &[0.0; 2], &[INF; 2]);
        let weak = ray(&pr, &[1.0, 1.0 / 3.0]).unwrap();
        assert!(!complete(&weak));
        assert!(complete(&snap(&[1.0, 0.3333333334], |v| ray(&pr, v)).unwrap()));
    }
    /// V'W = 1, but the sum in twice the precision is 0.
    const V: [f64; 5] = [18014398509481984.0, 134217728.0, 1.0, -18014398509481984.0, -134217728.0];
    const W: [f64; 5] = [18014398509481984.0, 134217728.0, 1.0, 18014398509481984.0, 134217728.0];
    /// The bounds for lost digits in the gap: of a row's distance times its multiplier, and of a column's residual times x.
    #[test]
    fn lost_digits_count_in_the_gap() {
        let measure = |pr: &Problem, x: &[f64], y: &[f64], z: &[f64]| Measure::new(pr, &Units::new(pr, 1e-8, true), x, y, z);
        let pr = lp(&[0.0; 5], &[&V], &[-INF], &[0.0], &W, &W);
        let ms = measure(&pr, &W, &[-1.0], &V);
        assert!(ms.slack >= 1.0 && ms.primal >= 1.0, "{} {}", ms.slack, ms.primal);
        let rows = V.map(|v| [v]);
        let pr = lp(&[0.0], &rows.each_ref().map(|r| &r[..]), &V, &V, &[-INF], &[INF]);
        let ms = measure(&pr, &[1.0], &W, &[0.0]);
        assert!(ms.slack >= 1.0 && ms.dual >= 1.0, "{} {}", ms.slack, ms.dual);
    }
    /// The same in the two vectors: a multiplier sum that isn't known times a far bound, and a slope that is computed as 2 and is -1.
    #[test]
    fn lost_digits_count_in_the_vectors() {
        let (rows, y) = (V.map(|v| [v]), W.map(|w| w / W[0]));
        let pr = |l: f64| lp(&[0.0], &rows.each_ref().map(|r| &r[..]), &[1.0, 0.0, 0.0, 0.0, 0.0], &[INF; 5], &[l], &[INF]);
        assert!(farkas(&pr(1.0), &y).is_some());
        assert_eq!(farkas(&pr(9007199254740992.0), &y), None);
        // 2^108 + 2^54 - 1 - 1 - 1 - 2^108 - 2^54 + t: the three ones are lost
        let d = [y[0], y[1], y[2], y[2], y[2], y[3], y[4], 1.0];
        let q = |t: f64| lp(&[-V[0] * W[0], -V[1] * W[0], W[0], W[0], W[0], V[0] * W[0], V[1] * W[0], -t], &[], &[], &[], &[-INF; 8], &[INF; 8]);
        assert_eq!(ray(&q(2.0), &d), None);
        assert!(ray(&q(1e5), &d).is_some());
        // the same sum as the sides of eight empty rows, and as a row that d must not lower
        let sides = [V[0] * W[0], V[1] * W[0], -W[0], -W[0], -W[0], -V[0] * W[0], -V[1] * W[0], 2.0];
        let rows = [[0.0]; 8];
        let pr = lp(&[0.0], &rows.each_ref().map(|r| &r[..]), &sides, &[INF; 8], &[0.0], &[1.0]);
        assert_eq!(farkas(&pr, &d), None);
        let pr = lp(&[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0], &[&sides], &[0.0], &[INF], &[-INF; 8], &[INF; 8]);
        assert!(!complete(&ray(&pr, &d).unwrap()));
        // the same below an upper side: computed as -2, and it is 1
        let pr = lp(&[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0], &[&sides.map(|v| -v)], &[-INF], &[0.0], &[-INF; 8], &[INF; 8]);
        assert!(!complete(&ray(&pr, &d).unwrap()));
        // costs V and free variables W, no row: the gap is V'W = 1, computed as 0, and all that tells it is the bound for the error of its
        // sum, some thousands for terms of 2^108. The other conditions contribute 1 (stationarity)
        let pr = lp(&V, &[], &[], &[], &[-INF; 5], &[INF; 5]);
        let ms = Measure::new(&pr, &Units::new(&pr, 1e-8, true), &W, &[], &[0.0; 5]);
        assert!(ms.gap == 0.0 && ms.dual_error <= 1.0 && ms.error > 1000.0, "{} {} {}", ms.gap, ms.dual_error, ms.error);
    }
    /// The scale of the gap, (1/2) dx'P dx and |cost' dx|: a negative first term is taken as 0, and one that is lost in the rounding of
    /// its sum, too. (P is not convex here; `Measure` does not ask.)
    #[test]
    fn a_scale_that_is_negative_or_unknown() {
        let measure = |p: &[f64], q: &[f64], x: &[f64]| {
            let n = q.len();
            let mut pr = lp(q, &[], &[], &[], &vec![-INF; n], &vec![INF; n]);
            pr.p = Csc::from_cols(n, p.iter().enumerate().map(|(j, &v)| vec![(j, v)]));
            Measure::new(&pr, &Units::new(&pr, 1e-8, true), x, &[], &vec![0.0; n])
        };
        // -1 is dropped, 5 stays
        assert_eq!(measure(&[-2.0], &[5.0], &[1.0]).scale, 5.0);
        assert_eq!(measure(&[2.0], &[5.0], &[1.0]).scale, 6.0);
        // (2^108 + 2^54 - 1 - 1 - 1 - 2^108 - 2^54 + 2) / 2 is -1/2, computed as 1
        let x = [V[0], V[1], 1.0, 1.0, 1.0, V[0], V[1], 1.0];
        assert_eq!(measure(&[1.0, 1.0, -1.0, -1.0, -1.0, -1.0, -1.0, 2.0], &[0.0; 8], &x).scale, 0.0);
    }
    /// Condition (e): a product is judged by (unit of the multiplier + |multiplier|) (unit of the side). y = 1000 for the row x1 >= -d and
    /// z1 = -999 at x1 = 0 cancel but for the cost 1; the product 1000 d against 1001 is d. x2 = 1e4 makes the objective large, so that
    /// the gap 1000 d is small against it.
    #[test]
    fn a_large_multiplier_is_part_of_its_unit() {
        let error = |d: f64| {
            let pr = lp(&[1.0, -1.0], &[&[1.0, 0.0]], &[-d], &[INF], &[-1.0, 0.0], &[0.0, 1e4]);
            Measure::new(&pr, &Units::new(&pr, 1e-8, true), &[0.0, 1e4], &[1000.0], &[-999.0, -1.0]).error
        };
        assert!((error(5e-9) / (5e-6 / 1001.0) - 1.0).abs() < 1e-3, "{:e}", error(5e-9));
        assert!(error(5e-8) > 1e-8);
    }
    /// 6e-9 x1 + x2 >= 2, x2 <= 1: y = 1 leaves 1, half of it is stated, and x1 pays it at 1/12e-9 = 8.3e7, below the smallest radius
    /// that is stated (1e8); with 4e-9 the radius is 1.25e8.
    #[test]
    fn the_smallest_radius() {
        let proof = |c: f64| farkas(&lp(&[1.0, 0.0], &[&[c, 1.0]], &[2.0], &[INF], &[0.0; 2], &[INF, 1.0]), &[1.0]);
        assert_eq!(proof(6e-9), None);
        let Some(Certificate::Farkas { y, z, margin, radius }) = proof(4e-9) else { panic!() };
        assert_eq!((y, z, margin), (vec![1.0], vec![0.0, -1.0], 0.5));
        assert!((radius / 1.25e8 - 1.0).abs() < 1e-14, "{radius:e}");
    }
    /// Quotients and units that leave the range of f64: not 0, so a direction is no proof and a violation is seen.
    #[test]
    fn beyond_the_range() {
        let pr = lp(&[0.0, -1.0], &[&[1e308, -(1e308 - 1e300)], &[1.0, -1.0]], &[0.0; 2], &[0.0; 2], &[0.0; 2], &[INF; 2]);
        assert_eq!(ray(&pr, &[1.0, 1.0]), None);
        let rows: [&[f64]; 3] = [&[1e160, -1e160, 1e-165], &[1.0, 0.0, -1.0], &[0.0, 1.0, -1.0]];
        let pr = lp(&[0.0, 0.0, -1.0], &rows, &[0.0; 3], &[0.0; 3], &[0.0; 3], &[INF; 3]);
        assert!(!complete(&ray(&pr, &[1.0; 3]).unwrap()));
        assert!(relative(1e308, 0.0, INF) > 1e-3 && relative(1e300, INF, INF) > 0.0 && relative(f64::NAN, 0.0, 1.0) == INF && relative(1.0, 0.0, f64::NAN) != 0.0);
        // a row without a multiplier whose terms overflow and cancel: its value isn't known, so it isn't met
        let pr = lp(&[0.0; 2], &[&[1e150, -1e150]], &[0.0], &[0.0], &[-INF; 2], &[INF; 2]);
        assert_eq!(Measure::new(&pr, &Units::new(&pr, 1e-8, false), &[1e200; 2], &[0.0], &[0.0; 2]).primal_error, INF);
    }
    /// x far out along a flat direction of P: the scale of the gap is 1, not the rounding of terms of 1e17.
    #[test]
    fn a_scale_that_cancels() {
        let mut pr = lp(&[0.0; 3], &[], &[], &[], &[-2e8, -3e8, 10.0], &[5e8, 4e8, 10.0]);
        pr.p = Csc::from_cols(3, vec![vec![(0, 1.0)], vec![(0, 3.0), (1, 9.0)], vec![(2, 1.0)]].into_iter());
        let x = [90969751.56571732, -30323250.521905772, 10.0];
        let ms = Measure::new(&pr, &Units::new(&pr, 1e-8, true), &x, &[], &[2.75e-17, 3e-17, 10.0]);
        assert!(ms.gap.abs() > 1.4e-8 && ms.scale == 0.0 && ms.error > 1e-8, "{} {} {}", ms.gap, ms.scale, ms.error);
    }
    /// x1 at 8 units in the last place above its bound 1e9, multiplier 1; the residual of x2 times x2 cancels this product in the gap, and
    /// x3 and x4, fixed, bring the objective near 0. The rounding of the terms may not excuse the product.
    #[test]
    fn a_product_that_the_gap_does_not_show() {
        let (b, w) = (1e9, 8.0 * 0.5f64.powi(23));
        let mut pr = lp(&[1.0, -200.0, 1.0, 20000.0], &[], &[], &[], &[b, -INF, -b, 1.0], &[INF, INF, -b, 1.0]);
        pr.p = Csc::from_cols(4, (0..4).map(|j| if j == 1 { vec![(1, 1.0)] } else { vec![] }));
        let error = |x: [f64; 4]| Measure::new(&pr, &Units::new(&pr, 1e-8, true), &x, &[], &[1.0, 0.0, 1.0, 20000.0]).error;
        assert!(error([b, 200.0, -b, 1.0]) <= 1e-8);
        assert!(error([b + w, 200.0 - w / 200.0, -b, 1.0]) > 1e-8);
    }
}
