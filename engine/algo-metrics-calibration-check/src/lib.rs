//! Checks results of the calibration crate from the definitions in SPEC.md. Nothing here is shared with that crate. Sums of products of doubles are exact, in
//! fixed point. Every comparison is written so that NaN is refused.
use std::cmp::Ordering;

pub type Verdict = Result<(), String>;

fn need(ok: bool, what: impl FnOnce() -> String) -> Verdict {
    if ok { Ok(()) } else { Err(what()) }
}

/// Input that is no input is refused, not compared.
fn sound(lists: &[&[f64]], n: usize, w: Option<&[f64]>) -> Verdict {
    need(n > 0, || "no rows".into())?;
    for v in lists.iter().copied().chain(w) {
        need(v.len() == n && v.iter().all(|v| v.is_finite()), || "input: lengths or numbers".into())?;
    }
    need(w.is_none_or(|w| w.iter().all(|&w| w >= 0.0) && w.iter().any(|&w| w > 0.0)), || "input: weights".into())
}

const LIMBS: usize = 72;
/// The last bit of [`Exact`] is worth 2^-LOW.
const LOW: i32 = 2240;

/// An integer multiple of 2^-LOW in two's complement: any sum of fewer than 2^100 products of two doubles.
#[derive(Clone, PartialEq, Debug)]
pub struct Exact([u64; LIMBS]);

/// (sign, m, e) with v = +-m 2^e.
fn parts(v: f64) -> (bool, u64, i32) {
    let bits = v.to_bits();
    let (e, m) = ((bits >> 52 & 0x7ff) as i32, bits & ((1 << 52) - 1));
    (v < 0.0, if e == 0 { m } else { m | 1 << 52 }, e.max(1) - 1075)
}

impl Default for Exact {
    fn default() -> Self {
        Exact([0; LIMBS])
    }
}

impl Exact {
    /// Adds a b, for finite a and b.
    pub fn add(&mut self, a: f64, b: f64) {
        assert!(a.is_finite() && b.is_finite());
        let ((s, m, e), (t, n, f)) = (parts(a), parts(b));
        let product = m as u128 * n as u128;
        let at = (e + f + LOW) as usize;
        let (limb, bit) = (at / 64, at % 64);
        let low = (product as u64 as u128) << bit;
        let high = ((product >> 64) << bit) + (low >> 64);
        let words = [low as u64, high as u64, (high >> 64) as u64];
        let minus = s != t;
        let mut carry = false;
        for (i, v) in self.0[limb..].iter_mut().enumerate() {
            let w = words.get(i).copied().unwrap_or(0);
            if i > 2 && !carry {
                break;
            }
            let (x, c) = if minus { v.overflowing_sub(w) } else { v.overflowing_add(w) };
            let (y, d) = if minus { x.overflowing_sub(carry as u64) } else { x.overflowing_add(carry as u64) };
            (*v, carry) = (y, c || d);
        }
    }
    pub fn negative(&self) -> bool {
        self.0[LIMBS - 1] >> 63 == 1
    }
    fn zero(&self) -> bool {
        self.0.iter().all(|&v| v == 0)
    }
    fn plus(&mut self, o: &Exact) {
        let mut carry = 0u128;
        for (a, b) in self.0.iter_mut().zip(&o.0) {
            carry += *a as u128 + *b as u128;
            *a = carry as u64;
            carry >>= 64;
        }
    }
    fn negate(&mut self) {
        self.0.iter_mut().for_each(|v| *v = !*v);
        for v in self.0.iter_mut() {
            let (x, c) = v.overflowing_add(1);
            *v = x;
            if !c {
                break;
            }
        }
    }
}

/// The sign of a sum of products.
fn sign(terms: &[(f64, f64)]) -> Ordering {
    let mut s = Exact::default();
    terms.iter().for_each(|&(a, b)| s.add(a, b));
    if s.negative() { Ordering::Less } else if s.zero() { Ordering::Equal } else { Ordering::Greater }
}

/// Whether |v n - sum| <= n (relative |v| + absolute), up to a rounding of the bounds.
fn is_quotient(v: f64, sum: &Exact, n: f64, relative: f64, absolute: f64) -> bool {
    let off = relative * v.abs() + absolute;
    let (low, high) = (v - off, v + off);
    if !(low.is_finite() && high.is_finite()) {
        return false;
    }
    let (mut a, mut b) = (sum.clone(), sum.clone());
    a.add(-low, n);
    b.add(-high, n);
    !a.negative() && (b.negative() || b.zero())
}

const ULP: f64 = f64::EPSILON;

/// `fit` is the isotonic regression of the rows (x, y, w) up to a relative error 2^-51 and an absolute one of 2^-90 max |y|, held between `low` and `high`.
/// `fit` has one value for each row of positive weight in the order of x; rows with equal x are one point.
///
/// Proof that this is enough. The exact fit at a point i is the maximum over a <= i of the minimum over b >= i of the mean of a..b. On each stretch of equal
/// values v all means from the left end are tested to be at least v - d, and all means up to the right end at most v + d. With a = the left end of the stretch of i,
/// a..b consists of whole stretches and the beginning of one, with means at least v - d: so the exact fit is at least v - d. In the same way it is at most v + d.
/// On a stretch at `low` only the second half is needed, for then the exact fit is at most low + d, and at `high` only the first.
fn certify(rows: &[[f64; 3]], fit: &[f64], increasing: bool, low: f64, high: f64) -> Verdict {
    let top = rows.iter().fold(0f64, |a, r| a.max(r[1].abs()));
    let s = if increasing { 1.0 } else { -1.0 };
    let (low, high) = if increasing { (low, high) } else { (-high, -low) };
    let value = |i: usize| s * fit[i];
    let mut from = 0;
    while from < rows.len() {
        let v = value(from);
        need(v.is_finite() && low <= v && v <= high, || format!("row {from}: value {v} not between the bounds"))?;
        need(from == 0 || value(from - 1) < v, || format!("row {from}: not monotone"))?;
        let mut to = from;
        while to < rows.len() && value(to) == v {
            to += 1;
        }
        need(to > from && (to == rows.len() || rows[to][0] != rows[to - 1][0]), || format!("row {from}: rows with equal x have different values"))?;
        let d = 2.0 * ULP * v.abs() + 2f64.powi(-90) * top + 5e-324;
        let (least, most) = ((v - d).max(f64::MIN), (v + d).min(f64::MAX));
        if v > low || low == f64::MIN {
            let mut sum = Exact::default();
            for i in from..to {
                sum.add(rows[i][2], s * rows[i][1]);
                sum.add(rows[i][2], -least);
                let inside = i + 1 < to && rows[i + 1][0] == rows[i][0];
                need(inside || !sum.negative(), || format!("rows {from}..={i}: their mean is below the value {}", fit[from]))?;
            }
        }
        if v < high || high == f64::MAX {
            let mut sum = Exact::default();
            for i in (from..to).rev() {
                sum.add(rows[i][2], -s * rows[i][1]);
                sum.add(rows[i][2], most);
                let inside = i > from && rows[i - 1][0] == rows[i][0];
                need(inside || !sum.negative(), || format!("rows {i}..{to}: their mean is above the value {}", fit[from]))?;
            }
        }
        from = to;
    }
    Ok(())
}

/// The plain regression in the given order.
pub fn check_regression(y: &[f64], w: Option<&[f64]>, increasing: bool, fit: &[f64]) -> Verdict {
    sound(&[y], y.len(), w)?;
    need(fit.len() == y.len(), || "length".into())?;
    let rows: Vec<_> = y.iter().enumerate().map(|(i, &y)| [i as f64, y, w.map_or(1.0, |w| w[i])]).collect();
    certify(&rows, fit, increasing, f64::MIN, f64::MAX)
}

/// The thresholds of a fit to points (x, y): the least and the largest x of positive weight are among them, all of them are such x, and the function through them
/// has the right value at each such x. It must be constant between neighbours if there are other points between.
pub fn check_isotonic(x: &[f64], y: &[f64], w: Option<&[f64]>, increasing: bool, bounds: (f64, f64), tx: &[f64], ty: &[f64]) -> Verdict {
    sound(&[x, y], x.len(), w)?;
    let mut rows: Vec<[f64; 3]> = (0..x.len()).map(|i| [x[i], y[i], w.map_or(1.0, |w| w[i])]).filter(|r| r[2] > 0.0).collect();
    rows.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap());
    need(!tx.is_empty() && tx.len() == ty.len(), || "no thresholds, or not as many values".into())?;
    need(tx.windows(2).all(|t| t[0] < t[1]), || "thresholds do not increase".into())?;
    need(tx[0] == rows[0][0] && tx[tx.len() - 1] == rows[rows.len() - 1][0], || "the ends are not the least and the largest x".into())?;
    need(!(2..ty.len()).any(|i| ty[i] == ty[i - 1] && ty[i] == ty[i - 2]), || "a threshold that is not needed".into())?;
    let (mut fit, mut j) = (Vec::new(), 0);
    let mut used = 1;
    for r in &rows {
        if j + 1 < tx.len() && r[0] >= tx[j + 1] {
            j += 1;
            used += 1;
            need(r[0] == tx[j], || format!("threshold {} is no point", tx[j]))?;
        }
        need(r[0] == tx[j] || ty[j] == ty[j + 1], || format!("the point {} is left out between different values", r[0]))?;
        fit.push(ty[j]);
    }
    need(used == tx.len(), || "a threshold is no point".into())?;
    certify(&rows, &fit, increasing, bounds.0, bounds.1)
}

/// `v` is the value at x of the line between two thresholds, up to 2^-49 of the larger |y| and the least double; both thresholds enclose x.
pub fn check_line(x: f64, v: f64, a: (f64, f64), b: (f64, f64)) -> Verdict {
    need([x, a.0, a.1, b.0, b.1].iter().all(|v| v.is_finite()), || "input: thresholds".into())?;
    need(a.0 <= x && x <= b.0 && a.0 < b.0, || "x is not between the thresholds".into())?;
    let d = 2f64.powi(-49) * a.1.abs().max(b.1.abs()) + 5e-324;
    // (v - a1)(b0 - a0) - (x - a0)(b1 - a1), multiplied out.
    let side = |v: f64| sign(&[(v, b.0), (-v, a.0), (-a.1, b.0), (a.1, a.0), (-x, b.1), (x, a.1), (a.0, b.1), (-a.0, a.1)]);
    need((v - d).is_finite() && (v + d).is_finite(), || format!("value {v}"))?;
    need(side(v - d).is_le() && side(v + d).is_ge(), || format!("{v} is not on the line at {x}"))
}

/// What a fit through these thresholds must say at x: the line between two of them; outside, NaN, or with `clip` the value at the nearer end. A single threshold is
/// a constant.
pub fn check_value(tx: &[f64], ty: &[f64], clip: bool, x: f64, v: f64) -> Verdict {
    sound(&[tx, ty, &vec![x; tx.len()]], tx.len(), None)?;
    let last = tx.len() - 1;
    let same = |want: f64| need(v == want, || format!("{v} at {x}, not {want}"));
    if last == 0 {
        return same(ty[0]);
    }
    if x < tx[0] || x > tx[last] {
        return match (clip, x < tx[0]) {
            (false, _) => need(v.is_nan(), || format!("{v} at {x}, outside")),
            (true, true) => same(ty[0]),
            (true, false) => same(ty[last]),
        };
    }
    match (0..last).find(|&i| x < tx[i + 1]) {
        Some(i) if x > tx[i] => check_line(x, v, (tx[i], ty[i]), (tx[i + 1], ty[i + 1])),
        Some(i) => same(ty[i]),
        None => same(ty[last]),
    }
}

/// The first of the points outside the thresholds is the one that a prediction refused, None if it refused none.
pub fn check_refused(tx: &[f64], x: &[f64], row: Option<usize>) -> Verdict {
    let first = x.iter().position(|&x| tx.len() > 1 && !(tx[0] <= x && x <= tx[tx.len() - 1]));
    need(row == first, || format!("refused {row:?}, not {first:?}"))
}

/// The sign of Spearman's rank correlation, from ranks by counting; quadratic.
pub fn check_direction(x: &[f64], y: &[f64], increasing: bool) -> Verdict {
    sound(&[x, y], x.len(), None)?;
    let place = |v: &[f64], i: usize| v.iter().map(|a| (*a < v[i]) as i128 - (*a > v[i]) as i128).sum::<i128>();
    let sum: i128 = (0..x.len()).map(|i| place(x, i) * place(y, i)).sum();
    need((sum >= 0) == increasing, || format!("the rank correlation has the sign of {sum}"))
}

/// How the edges of the bins are given: i/m, or the quantiles i/m of the scores; exactly, or as NumPy computes both in doubles.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edges {
    pub quantile: bool,
    pub numpy: bool,
}

/// The bins of a calibration curve as (index, count, positives, mean score, share).
#[allow(clippy::too_many_arguments)]
pub fn check_curve(p: &[f64], positive: &[bool], m: usize, edges: Edges, bins: &[(usize, u64, u64, f64, f64)], expected: f64, maximum: f64) -> Verdict {
    sound(&[p], p.len(), None)?;
    need(m > 0 && positive.len() == p.len() && p.iter().all(|p| (0.0..=1.0).contains(p)), || "input: scores or bins".into())?;
    let Edges { quantile, numpy } = edges;
    let mut sorted = p.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
    // p > edge i, both multiplied by m.
    let above = |p: f64, i: usize| {
        if numpy {
            // linspace(0, 1, m + 1)[i], and for quantiles the interpolation from the nearer neighbour.
            let level = i as f64 * (1.0 / m as f64);
            if !quantile {
                return p > level;
            }
            let rank = (sorted.len() - 1) as f64 * (level * 100.0 / 100.0);
            let r = rank as usize;
            let (t, s, next) = (rank - r as f64, sorted[r.min(sorted.len() - 1)], sorted[(r + 1).min(sorted.len() - 1)]);
            return p > if t < 0.5 { (next - s) * t + s } else { next - (1.0 - t) * (next - s) };
        }
        if !quantile {
            return sign(&[(p, m as f64), (-(i as f64), 1.0)]).is_gt();
        }
        let place = (sorted.len() - 1) as u128 * i as u128;
        let (r, t) = ((place / m as u128) as usize, (place % m as u128) as f64);
        let next = sorted[(r + 1).min(sorted.len() - 1)];
        sign(&[(p, m as f64), (-sorted[r], m as f64 - t), (-next, t)]).is_gt()
    };
    let inner: Vec<usize> = (1..m).collect();
    let mut all = vec![(Exact::default(), 0u64, 0u64); m];
    for (&p, &yes) in p.iter().zip(positive) {
        let s = &mut all[inner.partition_point(|&i| above(p, i))];
        s.0.add(p, 1.0);
        s.1 += 1;
        s.2 += yes as u64;
    }
    // The largest number that an error in a bin may have; it overflows for a maximum near the largest double.
    let most = maximum * (1.0 + 2.0 * ULP) + 1e-30;
    need(most.is_finite(), || format!("maximum error {maximum}"))?;
    let mut given = bins.iter();
    let (mut total, mut largest) = (Exact::default(), 0f64);
    for (i, (sum, count, yes)) in all.iter().enumerate().filter(|(_, s)| s.1 > 0) {
        let b = given.next().ok_or("a bin is missing")?;
        need((b.0, b.1, b.2) == (i, *count, *yes), || format!("bin {i} has {count} rows, {yes} positive; given: {b:?}"))?;
        need(is_quotient(b.3, sum, *count as f64, ULP, 5e-324), || format!("bin {i}: mean {}", b.3))?;
        let mut share = Exact::default();
        share.add(*yes as f64, 1.0);
        need(is_quotient(b.4, &share, *count as f64, ULP, 0.0), || format!("bin {i}: share {}", b.4))?;
        let mut off = sum.clone();
        off.add(-(*yes as f64), 1.0);
        if off.negative() {
            off.negate();
        }
        total.plus(&off);
        // The maximum is at least each error, and equal to one.
        let mut rest = off.clone();
        rest.add(-most, *count as f64);
        need(rest.negative() || rest.zero(), || format!("bin {i} has a larger error than {maximum}"))?;
        if is_quotient(maximum, &off, *count as f64, 2.0 * ULP, 1e-30) {
            largest = maximum;
        }
    }
    need(given.next().is_none(), || "too many bins".into())?;
    need(largest == maximum, || format!("maximum error {maximum}"))?;
    need(is_quotient(expected, &total, p.len() as f64, 2.0 * ULP, 1e-28), || format!("expected error {expected}"))
}

/// Rows of `out` are rows of `raw` divided by their sums, or uniform if all are 0.
pub fn check_shares(raw: &[f64], k: usize, out: &[f64]) -> Verdict {
    need(k > 0 && raw.len() == out.len() && raw.len().is_multiple_of(k), || "length".into())?;
    for (i, (r, o)) in raw.chunks(k).zip(out.chunks(k)).enumerate() {
        need(r.iter().all(|&r| r >= 0.0 && r.is_finite()), || format!("row {i}: no shares"))?;
        let sum: f64 = r.iter().rev().sum();
        for (r, o) in r.iter().zip(o) {
            let want = if sum == 0.0 { 1.0 / k as f64 } else { *r };
            let scale = if sum == 0.0 { 1.0 } else { sum };
            need((o * scale - want).abs() <= (k as f64 + 4.0) * ULP * want + 1e-320, || format!("row {i}: {o} for {r} of {sum}"))?;
        }
    }
    Ok(())
}

/// The two outputs for a single column are the calibrated probability and what is missing to 1.
pub fn check_pair(p: f64, out: &[f64]) -> Verdict {
    need(out.len() == 2 && (out[1] - p).abs() <= 4.0 * ULP * p && (out[0] - (1.0 - p)).abs() <= ULP, || format!("{out:?} for {p}"))
}

/// Coefficients and probabilities belong to the margins: a f + b is the margin, up to a rounding of the largest of its terms among all rows, unless a is outside
/// the range of normal doubles; and p is (e^m, 1) / (1 + e^m) to 16 ulp.
pub fn check_probabilities(f: &[f64], margins: &[f64], a: f64, b: f64, p: &[[f64; 2]]) -> Verdict {
    sound(&[f, margins], f.len(), None)?;
    need(p.len() == f.len(), || "length".into())?;
    need(!a.is_nan() && b.is_finite(), || format!("coefficients {a}, {b}"))?;
    let top = f.iter().fold(0f64, |t, f| t.max(f.abs()));
    if a == 0.0 || a.is_normal() {
        let size = (a * top).abs() + b.abs();
        need(size.is_finite(), || format!("coefficients {a}, {b}"))?;
        for (f, m) in f.iter().zip(margins) {
            need((a * f + b - m).abs() <= 8.0 * ULP * size + 1e-300, || format!("{a} * {f} + {b} is not the margin {m}"))?;
        }
    }
    if a == 0.0 || !a.is_normal() {
        // a is 0 for equal margins only, or too small to be written; it is infinite if it is too large.
        let (i, j) = (0..f.len()).fold((0, 0), |(i, j), k| (if f[k] < f[i] { k } else { i }, if f[k] > f[j] { k } else { j }));
        let (rise, run) = (margins[j] - margins[i], f[j] / 4.0 - f[i] / 4.0);
        let right = if a.is_infinite() { rise.abs() >= f64::MAX * run * 3.9 } else { rise.abs() <= run * 4.1 * f64::MIN_POSITIVE };
        need(right && (rise == 0.0 || a == 0.0 || (rise > 0.0) == (a > 0.0)), || format!("coefficient {a} for margins that rise by {rise}"))?;
    }
    for (m, p) in margins.iter().zip(p) {
        // 1/(1 + e^x), by e^-x where e^x is larger than all doubles.
        let share = |x: f64| if x > 700.0 { (-x).exp() } else { 1.0 / (1.0 + x.exp()) };
        for (p, want) in [(p[0], share(-m)), (p[1], share(*m))] {
            need((p - want).abs() <= 16.0 * ULP * want + 1e-320, || format!("probability {p} for the margin {m}, not {want}"))?;
        }
    }
    Ok(())
}

/// Margins m_i = ln((1 - p_i)/p_i) of a sigmoid fit: they are affine in the scores, and one step of Newton's method moves none of them by more than
/// 3 `error` max(1, |m_i|). In doubles: right fits can be refused if weights differ by many powers of ten. Targets, derivatives and scaling are computed here in another way: scores as numbers in [0, 1], and derivatives as one quotient.
pub fn check_sigmoid(f: &[f64], positive: &[bool], w: Option<&[f64]>, margins: &[f64], error: f64) -> Verdict {
    sound(&[f], f.len(), w)?;
    need(positive.len() == f.len(), || "length".into())?;
    need((0.0..1e-5).contains(&error), || format!("error bound {error}"))?;
    need(margins.len() == f.len(), || "length".into())?;
    let weight = |i: usize| w.map_or(1.0, |w| w[i]);
    let rows: Vec<usize> = (0..f.len()).filter(|&i| weight(i) > 0.0).collect();
    need(rows.iter().all(|&i| margins[i].is_finite()), || "a margin is not finite".into())?;
    let count = |yes: bool| rows.iter().filter(|&&i| positive[i] == yes).map(|&i| weight(i)).sum::<f64>();
    let (n1, n0) = (count(true), count(false));
    let first = rows.iter().copied().reduce(|a, b| if f[b] < f[a] { b } else { a }).unwrap();
    let last = rows.iter().copied().reduce(|a, b| if f[b] > f[a] { b } else { a }).unwrap();
    let top = f[first].abs().max(f[last].abs());
    let unit = if top > 1e200 { 2f64.powi(-600) } else if top < 1e-200 { 2f64.powi(600) } else { 1.0 };
    let width = f[last] * unit - f[first] * unit;
    let u: Vec<f64> = rows.iter().map(|&i| if width == 0.0 { 0.0 } else { (f[i] * unit - f[first] * unit) / width }).collect();
    let (m0, m1) = (margins[first], margins[last]);
    // The rounded score is off by an ulp of the largest score, not of the difference.
    let coarse = 1.0 + if width == 0.0 { 0.0 } else { top * unit / width };
    for (&i, u) in rows.iter().zip(&u) {
        let line = m0 * (1.0 - u) + m1 * u;
        need((margins[i] - line).abs() <= 16.0 * ULP * (1.0 + (m0.abs() + m1.abs()) * coarse), || format!("row {i}: margin {} is not on the line, {line}", margins[i]))?;
    }
    // The derivative by m of -t ln p - q ln(1 - p).
    let (mut d, mut h) = (Vec::new(), Vec::new());
    for &i in &rows {
        let m = margins[i];
        let (t, q) = if positive[i] { ((n1 + 1.0) / (n1 + 2.0), 1.0 / (n1 + 2.0)) } else { (1.0 / (n0 + 2.0), (n0 + 1.0) / (n0 + 2.0)) };
        d.push(weight(i) * if m <= 0.0 { (t * m.exp() - q) / (1.0 + m.exp()) } else { (t - q * (-m).exp()) / (1.0 + (-m).exp()) });
        h.push(weight(i) / 4.0 / (m / 2.0).cosh().powi(2));
    }
    // Compensated: the derivatives cancel, and the error of a plain sum grows with the number of rows.
    let sum = |g: &dyn Fn(usize) -> f64| {
        let (total, rest) = (0..rows.len()).map(g).fold((0.0, 0.0), |(s, r): (f64, f64), v| {
            let t = s + v;
            (t, r + if s.abs() >= v.abs() { (s - t) + v } else { (v - t) + s })
        });
        total + rest
    };
    // Scores from their mean weighted by h, found from the score with the largest h: the mean can be very near to it. Their unit makes the largest term of
    // the second derivative 1.
    let heavy = (0..rows.len()).fold(0, |a, j| if h[j] > h[a] { j } else { a });
    let from: Vec<f64> = rows.iter().map(|&i| if width == 0.0 { 0.0 } else { (f[i] * unit - f[rows[heavy]] * unit) / width }).collect();
    let all = sum(&|j| h[j]);
    let mean = sum(&|j| h[j] * from[j]) / all;
    let largest = (0..rows.len()).fold(0f64, |a, j| a.max((from[j] - mean).abs() * h[j].sqrt()));
    let v: Vec<f64> = from.iter().map(|x| if largest == 0.0 { 0.0 } else { (x - mean) / largest }).collect();
    let curved = if largest == 0.0 { 1.0 } else { sum(&|j| (h[j].sqrt() * v[j]).powi(2)) };
    let (level, slope) = (-sum(&|j| d[j]) / all, -sum(&|j| d[j] * v[j]) / curved);
    for (j, &i) in rows.iter().enumerate() {
        let step = level + slope * v[j];
        need(step.abs() <= 3.0 * error * margins[i].abs().max(1.0), || format!("row {i}: Newton's method moves the margin {} by {step:e}", margins[i]))?;
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Place {
    Inside,
    Lower,
    Upper,
    Flat,
}

/// What the numbers of a table are.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Form {
    /// k >= 2 columns.
    Logits,
    /// One column z for the logits (-z, z).
    Scores,
    /// k >= 2 columns, or one column p for (1 - p, p); the logits are ln(p + 1e-12).
    Probabilities,
}

/// A table as it was given to a fit. Differences of logits come from its own numbers, not from logits that were rounded before.
#[derive(Clone, Copy, Debug)]
pub struct Table<'a> {
    pub form: Form,
    pub numbers: &'a [f64],
    pub columns: usize,
}

/// ln(a/b) for a - b = d and a >= b > 0: by a series for 2 artanh(d/(a + b)) if a <= 2 b.
fn log_ratio(a: f64, b: f64, d: f64) -> f64 {
    if a > 2.0 * b {
        return (a / b).ln();
    }
    let x = d / (a + b);
    2.0 * x * (0..18).rev().fold(0.0, |s, i| s * x * x + 1.0 / (2 * i + 1) as f64)
}

impl Table<'_> {
    fn sound(&self, rows: usize) -> Verdict {
        let one = match self.form {
            Form::Logits => false,
            Form::Scores => true,
            Form::Probabilities => self.columns == 1,
        };
        need(self.columns > 0 && (self.columns == 1) == one, || "input: columns".into())?;
        sound(&[self.numbers], rows.saturating_mul(self.columns), None)?;
        need(self.form != Form::Probabilities || self.numbers.iter().all(|p| (0.0..=1.0).contains(p)), || "input: probabilities".into())
    }
    pub fn classes(&self) -> usize {
        self.columns.max(2)
    }
    /// Logit a minus logit b in row i.
    fn difference(&self, i: usize, a: usize, b: usize) -> f64 {
        let row = &self.numbers[i * self.columns..(i + 1) * self.columns];
        if a == b {
            return 0.0;
        }
        let (p, q, d) = match (self.form, self.columns) {
            (Form::Logits, _) => return row[a] - row[b],
            (Form::Scores, _) => return if a == 1 { 2.0 * row[0] } else { -2.0 * row[0] },
            (_, 1) if a == 1 => (row[0], 1.0 - row[0], 2.0 * row[0] - 1.0),
            (_, 1) => (1.0 - row[0], row[0], 1.0 - 2.0 * row[0]),
            _ => (row[a], row[b], row[a] - row[b]),
        };
        if d >= 0.0 { log_ratio(p + 1e-12, q + 1e-12, d) } else { -log_ratio(q + 1e-12, p + 1e-12, -d) }
    }
}

/// `out` is the softmax of beta times the logits, row by row, and a largest logit has a largest probability.
pub fn check_softmax(z: &Table, beta: f64, out: &[f64]) -> Verdict {
    let k = z.classes();
    need(out.len().is_multiple_of(k), || "length".into())?;
    z.sound(out.len() / k)?;
    for (i, p) in out.chunks(k).enumerate() {
        let largest = p.iter().fold(0f64, |a, &p| a.max(p));
        for (j, p) in p.iter().enumerate() {
            let above = (0..k).map(|l| z.difference(i, l, j)).fold(0f64, f64::max);
            let want = 1.0 / (0..k).map(|l| (beta * z.difference(i, l, j)).exp()).sum::<f64>();
            let off = (2.0 * k as f64 + 16.0 + 8.0 * (beta * above).min(800.0)) * ULP * want + 1e-300;
            need((p - want).abs() <= off, || format!("row {i}: {p}, not {want}"))?;
            need(above > 0.0 || *p == largest, || format!("row {i}: the largest logit has {p}, not {largest}"))?;
        }
    }
    Ok(())
}

/// The derivative of the cross-entropy by the inverse temperature, and the sum of the sizes of its terms, both over `unit`. Probabilities are
/// 1 / sum of exp(b (z_j - z_k)).
fn derivative(z: &Table, labels: &[usize], w: Option<&[f64]>, b: f64, unit: f64) -> (f64, f64) {
    let (mut sum, mut size) = (0.0, 0.0);
    for (i, &label) in labels.iter().enumerate() {
        let w = w.map_or(1.0, |w| w[i]);
        for j in (0..z.classes()).filter(|_| w > 0.0) {
            let p = 1.0 / (0..z.classes()).map(|l| (b * z.difference(i, l, j)).exp()).sum::<f64>();
            let term = w * (z.difference(i, j, label) / unit) * p;
            sum += term;
            size += term.abs() * (1.0 + p.ln().abs().min(800.0));
        }
    }
    (sum, size)
}

/// A temperature fit: the stated place is right, and an inside minimum is between the ends of the bracket, which are at most a factor 1 + `width`
/// apart and enclose `beta`.
#[allow(clippy::too_many_arguments)]
pub fn check_temperature(z: &Table, labels: &[usize], w: Option<&[f64]>, range: (f64, f64), place: Place, beta: f64, bracket: (f64, f64), width: f64) -> Verdict {
    z.sound(labels.len())?;
    let k = z.classes();
    need(labels.iter().all(|&y| y < k), || "input: labels".into())?;
    need(w.is_none_or(|w| w.len() == labels.len()), || "input: weights".into())?;
    let used: Vec<usize> = (0..labels.len()).filter(|&i| w.is_none_or(|w| w[i] > 0.0)).collect();
    let above = |i: usize| (0..k).map(move |j| z.difference(i, j, labels[i]));
    let gap = used.iter().flat_map(|&i| above(i)).fold(0f64, |a, d| a.max(d.abs()));
    need((gap == 0.0) == (place == Place::Flat), || format!("{place:?} with the largest gap {gap}"))?;
    if gap == 0.0 {
        return need(beta == 1f64.max(range.0).min(range.1) && bracket == range, || format!("flat, beta {beta}, bracket {bracket:?}"));
    }
    // A power of two near the gap, for exact differences.
    let gap = f64::from_bits(gap.max(f64::MIN_POSITIVE).to_bits() >> 52 << 52);
    // Terms can underflow: as in SPEC.md, a derivative of 1e-190, of logits with a largest gap in [1, 2), counts as 0. Here that gap can be half as large.
    let small = 2e-190;
    let sign = |b: f64| {
        let (value, size) = derivative(z, labels, w, b, gap);
        (value, 4.0 * k as f64 * ULP * size + small)
    };
    let right = used.iter().all(|&i| above(i).all(|d| d <= 0.0));
    need(!right || place == Place::Upper, || "all labels have the largest logit: the minimum is the upper end".into())?;
    need(place == Place::Inside || bracket == (beta, beta), || format!("bracket {bracket:?} at an end"))?;
    match place {
        Place::Upper => {
            let (d, e) = sign(range.1);
            need(beta == range.1 && (right || d < e), || format!("derivative {d:e} at the upper end, beta {beta}"))
        }
        Place::Lower => {
            let (d, e) = sign(range.0);
            need(beta == range.0 && d > -e, || format!("derivative {d:e} at the lower end, beta {beta}"))
        }
        _ => {
            let (low, high) = bracket;
            need(range.0 <= low && low <= beta && beta <= high && high <= range.1, || format!("{beta} in {bracket:?} in {range:?}"))?;
            need(high - low <= width * low, || format!("bracket {bracket:?} is wide"))?;
            let ((d, e), (c, f)) = (sign(low), sign(high));
            need(d <= e && c >= -f, || format!("derivatives {d:e}, {c:e} at the ends of {bracket:?}"))
        }
    }
}
