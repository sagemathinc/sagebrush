//! Checks results of mini-batch, bisecting and spherical k-means without the pack's code. Sums are exact (a long fixed-point number).
//! Each check has two parts: certificates that hold whatever rounding did, and plain replays. A replay asks about each decision that rounding could turn;
//! all answers are tried, and the result must be that of one of these runs. `Exact` and `first_past` are from the check of the author's pack al.l-kmeans.

use std::cmp::Ordering;

/// How a result was found right.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Verdict {
    /// Every decision was clear, and all agrees with the one possible run.
    Clear,
    /// It agrees with one of the runs that rounding leaves possible.
    Possible,
    /// Too many runs to try: only the certificates were checked.
    Open,
}

/// The answers to the unclear decisions of one replay.
#[derive(Default)]
struct Answers {
    turned: Vec<bool>,
    at: usize,
}

impl Answers {
    fn ask(&mut self, likely: bool, clear: bool) -> bool {
        if clear {
            return likely;
        }
        if self.at == self.turned.len() {
            self.turned.push(false);
        }
        self.at += 1;
        likely != self.turned[self.at - 1]
    }
}

/// Runs the replay with all answers, at most `most` times, until it says `Ok`.
fn any_run(most: usize, mut replay: impl FnMut(&mut Answers) -> Result<(), String>) -> Result<Verdict, String> {
    let mut a = Answers::default();
    let mut first = None;
    for t in 0..most {
        a.at = 0;
        let r = replay(&mut a);
        a.turned.truncate(a.at);
        match r {
            Ok(()) if t == 0 && a.turned.is_empty() => return Ok(Verdict::Clear),
            Ok(()) => return Ok(Verdict::Possible),
            Err(e) => first = first.or(Some(e)),
        }
        while a.turned.last() == Some(&true) {
            a.turned.pop();
        }
        match a.turned.last_mut() {
            Some(x) => *x = true,
            None => return Err(format!("{} (none of {} possible runs agrees)", first.unwrap_or_default(), t + 1)),
        }
    }
    Ok(Verdict::Open)
}

/// So many replays of one pass over n k d numbers.
fn tries(n: usize, k: usize, d: usize) -> usize {
    (10_000_000 / (n * k * d)).clamp(1, 500)
}

/// n rows of d numbers, and their weights.
#[derive(Clone, Copy)]
pub struct Problem<'a> {
    pub x: &'a [f64],
    pub n: usize,
    pub d: usize,
    pub w: Option<&'a [f64]>,
}

/// Weights are brought to at most 2^(LIFT + 1). They are never more than 2^500 apart, so none is below 1 and no product with one underflows.
const LIFT: i32 = 500;

/// The problem, and centres with it, brought near 1 by powers of two; the weights near 2^LIFT.
struct Scaled {
    x: Vec<f64>,
    d: usize,
    w: Vec<f64>,
    e: i32,
    ew: i32,
    /// The same for the running weights of mini-batch: `ew` if the steps use the weights.
    eu: i32,
    /// The largest |value| of each column.
    wide: Vec<f64>,
    /// The error of the entries of each column: not 0 where a number was too small for the scale used here.
    lost: Vec<f64>,
    /// The power of two that SPEC.md, Section 2, takes out of the values.
    shift: i32,
    /// Distances below this can lose digits or vanish: their squares can be subnormal, here or on the scale of SPEC.md, which is at most 2^100 times smaller.
    floor: f64,
}

/// Is |sqrt(p) - sqrt(q)| more than `blur` and the relative error of both?
fn apart(p: f64, q: f64, blur: f64, relative: f64, floor: f64) -> bool {
    let (p, q) = (p.sqrt(), q.sqrt());
    (p - q).abs() > blur + relative * p.max(q) + floor
}
/// The relative error of the root of a squared distance.
fn relative(d: usize) -> f64 {
    (d as f64 + 8.0) * f64::EPSILON
}
/// What an error `blur` of the centre, and rounding, can change in a squared distance t.
fn spread(t: f64, blur: f64, d: usize) -> f64 {
    2.0 * t.sqrt() * blur + blur * blur + 2.0 * relative(d) * t
}
fn norm(v: &[f64]) -> f64 {
    // errors of 1e-250 count too, so no square may underflow
    let top = v.iter().fold(0f64, |m, x| m.max(x.abs()));
    if top == 0.0 { 0.0 } else { top * v.iter().map(|x| (x / top).powi(2)).sum::<f64>().sqrt() }
}

fn log2(t: f64) -> i32 {
    if t == 0.0 { 0 } else { t.log2().floor() as i32 }
}

impl Scaled {
    /// `counts` and whether the steps use the weights matter to mini-batch only.
    fn new(p: &Problem, more: &[f64], counts: &[f64], weighted: bool) -> Self {
        let top = p.x.iter().chain(more).fold(0f64, |m, x| m.max(x.abs()));
        let w = p.w.map_or(vec![1.0; p.n], |w| w.to_vec());
        let most = |v: &[f64]| v.iter().copied().fold(0.0, f64::max);
        let (e, heavy, running) = (log2(top), most(&w), most(counts));
        let (ew, eu) = if weighted { (log2(heavy.max(running)) - LIFT, log2(heavy.max(running)) - LIFT) } else { (log2(heavy) - LIFT, log2(running.max(1.0)) - LIFT) };
        let mut s = Scaled { x: vec![], d: p.d, w: w.iter().map(|w| times_power(*w, -ew)).collect(), e, ew, eu, wide: vec![], lost: vec![], shift: if e > 400 { e - 400 } else if e < -100 { e } else { 0 }, floor: 0.0 };
        s.floor = 2f64.powi((s.shift - e).max(0) - 511);
        s.x = s.values(p.x);
        let gone = |f: usize| p.x.iter().chain(more).skip(f).step_by(p.d).any(|x| *x != 0.0 && times_power(*x, -e).abs() < f64::MIN_POSITIVE);
        s.lost = (0..p.d).map(|f| if gone(f) { 1e-250 } else { 0.0 }).collect();
        let more = s.values(more);
        s.wide = (0..p.d).map(|f| s.x.iter().chain(&more).skip(f).step_by(p.d).fold(0f64, |m, x| m.max(x.abs()))).collect();
        s
    }
    fn values(&self, v: &[f64]) -> Vec<f64> {
        v.iter().map(|x| times_power(*x, -self.e)).collect()
    }
    fn row(&self, i: usize) -> &[f64] {
        &self.x[i * self.d..(i + 1) * self.d]
    }
    /// What rounding a returned centre to a subnormal number can move it.
    fn coarse(&self, centers: &[f64]) -> f64 {
        let unit = times_power(f64::from_bits(1), -self.e);
        if unit > 1e-290 && centers.iter().any(|x| x.abs() < f64::MIN_POSITIVE) { unit * (self.d as f64).sqrt() } else { 0.0 }
    }
    /// What rounding squares to subnormal numbers can change in w D(x, c): half a unit 2^-1074 for each square here and there. None where x_i = c.
    fn dust(&self, w: f64, x: &[f64], c: &[f64]) -> f64 {
        if x == c { 0.0 } else { times_power(w, -LIFT) * times_power((self.d + 1) as f64, LIFT - 1074 + 2 * (self.shift - self.e).max(0)) }
    }
    /// A sum of w D in the caller's unit.
    fn inertia(&self, t: f64) -> f64 {
        times_power(t, 2 * self.e + self.ew)
    }
    /// The nearest centre, the smallest index if equal. `error`: of each entry of c.
    fn nearest(&self, x: &[f64], c: &[f64], error: &[f64], a: &mut Answers) -> usize {
        let mut best = 0;
        let at = |j: usize| (&c[j * self.d..(j + 1) * self.d], norm(&error[j * self.d..(j + 1) * self.d]));
        for j in 1..c.len() / self.d {
            let sure = compare(x, at(j), at(best), self.floor);
            let less = sure.map_or(square(x, at(j).0) < square(x, at(best).0), |o| o == Ordering::Less);
            if a.ask(less, sure.is_some()) {
                best = j;
            }
        }
        best
    }
    /// The mean of rows with these weights in column f, and how far another program's may be from it.
    fn mean(&self, items: &[(f64, f64)], f: usize) -> (f64, f64) {
        let items: Vec<(f64, f64)> = items.iter().copied().filter(|t| t.0 > 0.0).collect();
        // below this a mean can lose digits to underflow, here or there
        let exact = |m: f64| if m == 0.0 || m.abs() > 1e-250 { self.lost[f] } else { 1e-250 };
        // equal numbers have that number as their mean
        if let Some((_, x)) = items.first().filter(|(_, x)| items.iter().all(|t| t.1 == *x)) {
            return (*x, exact(*x));
        }
        let m = mean(&items);
        // and where nothing at all is rounded there is one answer
        let mut rest = Exact::default();
        items.iter().for_each(|(w, x)| { rest.add(*w, *x); rest.add(*w, -m); });
        let sharp = rest.value() == 0.0 && without_rounding(items.iter().copied()) && without_rounding(items.iter().map(|t| (t.0, 1.0)));
        (m, if sharp { exact(m) } else { slack(items.len(), m, items.iter().fold(0.0, |m, t| m.max(t.1.abs()))) })
    }
    /// Is j a nearest centre of x, up to rounding, and the first one where that can be told?
    fn is_nearest(&self, x: &[f64], c: &[f64], j: usize, blur: f64) -> Result<(), String> {
        let row = |j: usize| &c[j * self.d..(j + 1) * self.d];
        let own = square(x, row(j)).sqrt();
        let rounding = relative(self.d);
        for o in 0..c.len() / self.d {
            let other = square(x, row(o)).sqrt();
            if own * (1.0 - rounding) > other * (1.0 + rounding) + blur + self.floor {
                return Err(format!("nearer to centre {o} than to its own, {j}"));
            }
            if o < j && blur == 0.0 && (row(o) == row(j) || exact_square(x, row(j)).is_some_and(|a| exact_square(x, row(o)) == Some(a))) {
                return Err(format!("as near to centre {o} as to {j}"));
            }
        }
        Ok(())
    }
}

/// |a - b| <= r max(|a|, |b|) + t; not for NaN.
fn near(a: f64, b: f64, r: f64, t: f64) -> bool {
    if a.is_infinite() || b.is_infinite() {
        // only at the end of the range can rounding turn a number into an infinity
        return a == b || a.min(b) + t > f64::MAX * (1.0 - r - f64::EPSILON);
    }
    a == b || (a - b).abs() <= r * a.abs().max(b.abs()) + t
}
/// The error allowed for a mean of n numbers up to `size`.
fn slack(n: usize, value: f64, size: f64) -> f64 {
    let m = n as f64 * f64::EPSILON;
    2.0 * f64::EPSILON * value.abs() + (4.0 * m * m + 8.0 * m * f64::EPSILON) * size + 1e-250
}

/// An exact sum of products of two f64: digits of 32 bits, the lowest worth 2^-2200.
#[derive(Clone)]
pub struct Exact(Vec<i64>);
const LOW: i32 = -2200;

fn parts(x: f64) -> (i128, i32) {
    let b = x.to_bits();
    let (e, m) = ((b >> 52 & 0x7ff) as i32, (b & ((1 << 52) - 1)) as i128);
    let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
    (if x < 0.0 { -m } else { m }, e)
}

impl Default for Exact {
    fn default() -> Self {
        Exact(vec![0; 150])
    }
}

impl Exact {
    pub fn add(&mut self, a: f64, b: f64) {
        let ((ma, ea), (mb, eb)) = (parts(a), parts(b));
        let (m, at) = (ma * mb, (ea + eb - LOW) as usize);
        let (mut rest, s) = (m.unsigned_abs(), if m < 0 { -1 } else { 1 });
        // the first piece fills up a digit
        let (mut q, shift) = (at / 32, at % 32);
        self.0[q] += s * (((rest << shift) & 0xffff_ffff) as i64);
        rest >>= 32 - shift;
        while rest > 0 {
            q += 1;
            self.0[q] += s * ((rest & 0xffff_ffff) as i64);
            rest >>= 32;
        }
    }
    /// Within a unit or so in the last place; exact zero stays zero.
    pub fn value(&self) -> f64 {
        let mut d = self.0.clone();
        let mut carry = 0i64;
        for x in d.iter_mut() {
            let t = *x + carry;
            *x = t & 0xffff_ffff;
            carry = t >> 32;
        }
        if carry < 0 {
            let mut minus = self.clone();
            minus.0.iter_mut().for_each(|x| *x = -*x);
            return -minus.value();
        }
        let Some(top) = d.iter().rposition(|x| *x != 0) else { return 0.0 };
        let digit = |q: usize| if q <= top { d[top - q] as f64 } else { 0.0 };
        let v = digit(0) + digit(1) * 2f64.powi(-32) + digit(2) * 2f64.powi(-64);
        times_power(v, 32 * top as i32 + LOW)
    }
}

pub fn times_power(mut x: f64, mut e: i32) -> f64 {
    while e.abs() > 500 {
        x *= 2f64.powi(500 * e.signum());
        e -= 500 * e.signum();
    }
    x * 2f64.powi(e)
}

fn square(x: &[f64], c: &[f64]) -> f64 {
    x.iter().zip(c).map(|(x, c)| (x - c).powi(2)).sum()
}

/// The squared distance if no order of f64 operations can round it.
fn exact_square(x: &[f64], c: &[f64]) -> Option<f64> {
    let (mut sum, mut unit) = (0f64, i32::MAX);
    for (x, c) in x.iter().zip(c) {
        let t = x - c;
        let mut e = Exact::default();
        e.add(*x, 1.0);
        e.add(*c, -1.0);
        e.add(t, -1.0);
        let (m, q) = parts(t);
        if e.value() != 0.0 || m == 0 && t != 0.0 {
            return None;
        }
        if m != 0 {
            let z = m.trailing_zeros() as i32;
            // too many digits for its square, or a square that would be rounded among the subnormal numbers, or to 0, perhaps on a scale 2^100 smaller
            if 53 - z > 26 || 2 * (q + z) < -874 {
                return None;
            }
            unit = unit.min(2 * (q + z));
            sum += t * t;
        }
    }
    (sum == 0.0 || sum < 2f64.powi(52) * 2f64.powi(unit)).then_some(sum)
}

/// Which of two centres, each with the size of its error, is nearer to x? `None` if rounding could decide it.
fn compare(x: &[f64], a: (&[f64], f64), b: (&[f64], f64), floor: f64) -> Option<Ordering> {
    let (p, q) = (square(x, a.0), square(x, b.0));
    if apart(p, q, a.1 + b.1, 2.0 * relative(x.len()), floor) {
        return p.partial_cmp(&q);
    }
    if a.1 + b.1 > 0.0 {
        return None;
    }
    if a.0 == b.0 {
        return Some(Ordering::Equal);
    }
    exact_square(x, a.0)?.partial_cmp(&exact_square(x, b.0)?)
}

fn mean(items: &[(f64, f64)]) -> f64 {
    let (mut s, mut t) = (Exact::default(), Exact::default());
    for (w, x) in items {
        s.add(*w, *x);
        t.add(*w, 1.0);
    }
    let q = s.value() / t.value();
    // one correction by the exact residual
    for (w, _) in items {
        s.add(*w, -q);
    }
    q + s.value() / t.value()
}

/// Are all products a b, and all sums of them, free of rounding in f64? (Whatever the scale: all are multiples of one power of two, and the total is below 2^52 of it.)
fn without_rounding(pairs: impl Iterator<Item = (f64, f64)>) -> bool {
    let (mut sum, mut unit) = (0f64, i32::MAX);
    for (a, b) in pairs.filter(|(a, b)| *a != 0.0 && *b != 0.0) {
        let low = |x: f64| { let (m, e) = parts(x); e + m.trailing_zeros() as i32 };
        unit = unit.min(low(a) + low(b));
        sum += (a * b).abs();
    }
    sum == 0.0 || unit > -970 && sum < 2f64.powi(52) * 2f64.powi(unit)
}

/// The rows that can be the first whose running sum of v passes u times the whole (strictly, or not): one row, or several where rounding leaves it open.
fn first_past(v: &[f64], u: f64, strictly: bool, sharp: bool) -> Vec<usize> {
    let mut all = Exact::default();
    v.iter().for_each(|x| all.add(*x, 1.0));
    let all = all.value();
    let goal = u * all;
    let mut rest = Exact::default();
    rest.add(u, all);
    rest.add(goal, -1.0);
    // sums and a product without rounding, and a comparison with 0, have one answer
    let blur = if sharp && rest.value() == 0.0 || goal == 0.0 { 0.0 } else { 1e-13 * goal };
    let mut run = Exact::default();
    let mut open = vec![];
    for (i, x) in v.iter().enumerate() {
        run.add(*x, 1.0);
        let t = run.value();
        let passes = |goal: f64| t > goal || !strictly && t == goal;
        // a row that adds nothing passes only if the one before it does
        if passes(goal - blur) && (open.is_empty() || *x > 0.0) {
            open.push(i);
        }
        if passes(goal + blur) {
            break;
        }
    }
    if open.is_empty() { vec![v.len() - 1] } else { open }
}


// ---------------------------------------------------------------- mini-batch

pub struct Steps<'a> {
    pub start: &'a [f64],
    pub counts: Option<&'a [f64]>,
    pub k: usize,
    pub rows: &'a [u32],
    pub ends: &'a [usize],
    pub picks: &'a [u32],
    pub tol: f64,
    pub patience: Option<u32>,
    pub ratio: f64,
    pub weighted: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    Batches,
    Tolerance,
    NoImprovement,
}

/// The replay's result, with the errors that rounding allows in the centres and the smoothed inertia.
struct Replay {
    result: MiniBatch,
    error: Vec<f64>,
    smoothed_error: f64,
}

#[derive(Clone, Debug)]
pub struct MiniBatch {
    pub centers: Vec<f64>,
    pub counts: Vec<f64>,
    pub labels: Vec<u32>,
    pub inertia: f64,
    pub steps: usize,
    pub end: End,
    pub smoothed: Option<f64>,
    pub replaced: u64,
}

/// The mean of the variances of the columns: for each column (n sum x^2 - (sum x)^2) / n^2, where any m may be taken off x first. The m here is one of the
/// values, and every sum is exact but for the rounding of x - m.
fn variance(s: &Scaled, n: usize) -> f64 {
    let column = |f: usize| {
        let near_mean = mean(&(0..n).map(|i| (1.0, s.x[i * s.d + f])).collect::<Vec<_>>());
        let x = |i: usize| s.x[i * s.d + f];
        let m = (0..n).map(x).min_by(|a, b| (a - near_mean).abs().total_cmp(&(b - near_mean).abs())).unwrap_or(0.0);
        let (mut one, mut two) = (Exact::default(), Exact::default());
        (0..n).map(|i| x(i) - m).for_each(|t| { one.add(t, 1.0); two.add(t, t) });
        let one = one.value();
        // m is within a few standard deviations of the mean, so little cancels here
        (two.value() - one / n as f64 * one) / n as f64
    };
    (0..s.d).map(column).sum::<f64>() / s.d as f64
}

fn total(v: impl Iterator<Item = f64>) -> f64 {
    let mut t = Exact::default();
    v.for_each(|x| t.add(x, 1.0));
    t.value()
}

/// The steps done plainly: each centre is the mean of a log of everything that went into it.
fn replay_steps(s: &Scaled, p: &Problem, q: &Steps, ask: &mut Answers) -> Replay {
    let (n, d, k) = (p.n, p.d, q.k);
    let mut c = s.values(q.start);
    let mut error = s.lost.repeat(k);
    let unit = |i: usize| if q.weighted { s.w[i] } else { times_power(1.0, -s.eu) };
    let from = |j: usize| q.counts.map_or(0.0, |v| times_power(v[j], -s.eu));
    // (weight, point) for each centre
    let mut log: Vec<Vec<(f64, Vec<f64>)>> = (0..k).map(|j| vec![(from(j), c[j * d..(j + 1) * d].to_vec())]).collect();
    let weigh = |l: &Vec<(f64, Vec<f64>)>| total(l.iter().map(|e| e.0));
    let limit = q.tol * variance(s, n);
    let (mut a, mut pick, mut since, mut replaced) = (0, 0, 0, 0);
    let (mut smoothed, mut least, mut idle) = (None::<(f64, f64)>, (f64::INFINITY, 0.0), 0);
    let (mut steps, mut end) = (0, End::Batches);
    for &b in q.ends {
        steps += 1;
        let batch: Vec<usize> = q.rows[a..b].iter().map(|i| *i as usize).collect();
        a = b;
        let size = batch.len();
        since += size;
        let test = log.iter().any(|l| weigh(l) == 0.0) || since >= 10 * k;
        if test {
            since = 0;
        }
        let (old, old_error) = (c.clone(), error.clone());
        let (mut inertia, mut loose) = (Exact::default(), 0.0);
        let mut hit = vec![false; k];
        for &i in &batch {
            let j = s.nearest(s.row(i), &old, &old_error, ask);
            let own = &old[j * d..(j + 1) * d];
            let t = square(s.row(i), own);
            inertia.add(unit(i), t);
            loose += unit(i) * spread(t, norm(&old_error[j * d..(j + 1) * d]), d) + s.dust(unit(i), s.row(i), own);
            if unit(i) > 0.0 {
                hit[j] = true;
                log[j].push((unit(i), s.row(i).to_vec()));
            }
        }
        for j in (0..k).filter(|j| hit[*j]) {
            for f in 0..d {
                (c[j * d + f], error[j * d + f]) = s.mean(&log[j].iter().map(|(w, x)| (*w, x[f])).collect::<Vec<_>>(), f);
            }
        }
        if q.ratio > 0.0 {
            let most = k.min(size / 2);
            let picks = &q.picks[pick..pick + most];
            pick += most;
            if test {
                let w: Vec<f64> = log.iter().map(weigh).collect();
                let whole = log.iter().all(|l| without_rounding(l.iter().map(|e| (e.0, 1.0))));
                let bar = q.ratio * w.iter().copied().fold(0.0, f64::max);
                let light_enough = |j: &usize| {
                    let w = w[*j];
                    ask.ask(w < bar, w == bar && whole || !near(w, bar, 1e-12, 0.0) || bar == 0.0)
                };
                let all: Vec<usize> = (0..k).filter(light_enough).collect();
                // the lightest first; by insertion, since the answers need not be those of an order
                let mut light: Vec<usize> = vec![];
                for j in all {
                    let before = |o: usize, a: &mut Answers| a.ask(w[o] <= w[j], whole || w[o] == 0.0 || w[j] == 0.0 || !near(w[o], w[j], 1e-12, 0.0));
                    let mut at = light.len();
                    while at > 0 && !before(light[at - 1], ask) {
                        at -= 1;
                    }
                    light.insert(at, j);
                }
                light.truncate(size / 2);
                light.sort();
                let kept = (0..k).filter(|j| !light.contains(j)).map(|j| w[j]).fold(f64::INFINITY, f64::min);
                for (j, at) in light.iter().zip(picks) {
                    let x = s.row(batch[*at as usize]).to_vec();
                    c[j * d..(j + 1) * d].copy_from_slice(&x);
                    error[j * d..(j + 1) * d].copy_from_slice(&s.lost);
                    hit[*j] = true;
                    log[*j] = vec![(kept, x)];
                    replaced += 1;
                }
            }
        }
        if steps == 1 {
            continue;
        }
        let part = (2.0 * size as f64 / (n as f64 + 1.0)).min(1.0);
        let i = (inertia.value() / size as f64, loose / size as f64);
        let e = smoothed.map_or(i, |e: (f64, f64)| {
            let t = e.0 * (1.0 - part) + i.0 * part;
            (t, e.1 * (1.0 - part) + i.1 * part + 1e-14 * t)
        });
        smoothed = Some(e);
        if q.tol > 0.0 {
            // a centre that got nothing has not moved, whatever its error
            let blur: f64 = (0..k).filter(|j| hit[*j]).map(|j| norm(&error[j * d..(j + 1) * d]) + norm(&old_error[j * d..(j + 1) * d])).sum();
            let moved = square(&c, &old);
            if ask.ask(moved <= limit, c == old && blur == 0.0 || apart(moved, limit, blur, 1e-9, s.floor)) {
                end = End::Tolerance;
                break;
            }
        }
        let clear = least.0 == f64::INFINITY || (e.0 - least.0).abs() > e.1 + least.1 || e == (0.0, 0.0) && least == (0.0, 0.0);
        if ask.ask(e.0 < least.0, clear) {
            (least, idle) = (e, 0);
        } else {
            idle += 1;
        }
        if q.patience.is_some_and(|m| idle >= m) {
            end = End::NoImprovement;
            break;
        }
    }
    let labels = (0..n).map(|i| s.nearest(s.row(i), &c, &error, ask) as u32).collect();
    let counts = log.iter().map(weigh).collect();
    let result = MiniBatch { centers: c, counts, labels, inertia: 0.0, steps, end, smoothed: smoothed.map(|e| e.0), replaced };
    Replay { result, error, smoothed_error: smoothed.map_or(0.0, |e| e.1) }
}

/// Is `got` right? The certificates: labels and inertia belong to the centres, and (unless a centre was replaced) no weight and no moment was lost.
pub fn check_mini_batch(p: &Problem, q: &Steps, got: &MiniBatch) -> Result<Verdict, String> {
    let (n, d, k) = (p.n, p.d, q.k);
    let no = |b: bool, why: &str| if b { Err(why.to_string()) } else { Ok(()) };
    no(got.labels.len() != n || got.centers.len() != k * d || got.counts.len() != k || got.labels.iter().any(|j| *j as usize >= k), "shape")?;
    no(got.centers.iter().any(|x| !x.is_finite()) || got.counts.iter().any(|x| x.is_nan() || *x < 0.0) || got.inertia.is_nan() || got.smoothed.is_some_and(|x| x.is_nan()), "not a number")?;
    no(got.steps == 0 && !q.ends.is_empty() || got.steps > q.ends.len(), "impossible number of steps")?;
    no(match got.end { End::Batches => got.steps != q.ends.len(), End::Tolerance => q.tol == 0.0 || got.steps < 2, End::NoImprovement => q.patience.is_none() || got.steps < 2 }, "impossible end")?;
    no(got.smoothed.is_some() != (got.steps > 1), "smoothed inertia")?;
    no(got.replaced > 0 && q.ratio == 0.0, "replaced without being asked to")?;
    let s = Scaled::new(p, q.start, q.counts.unwrap_or(&[]), q.weighted);
    let c = s.values(&got.centers);
    let counts: Vec<f64> = got.counts.iter().map(|w| times_power(*w, -s.eu)).collect();
    let blur = s.coarse(&got.centers);
    let mut inertia = Exact::default();
    let mut dust = 0.0;
    for i in 0..n {
        let j = got.labels[i] as usize;
        dust += s.dust(s.w[i], s.row(i), &c[j * d..(j + 1) * d]);
        s.is_nearest(s.row(i), &c, j, blur).map_err(|e| format!("point {i}: {e}"))?;
        inertia.add(s.w[i], square(s.row(i), &c[j * d..(j + 1) * d]));
    }
    let (inertia, r) = (inertia.value(), 2.0 * (d as f64 + 8.0) * f64::EPSILON);
    let weight = total(s.w.iter().copied());
    let blurred = 4.0 * blur * inertia.sqrt() * weight.sqrt() + 4.0 * blur * blur * weight;
    no(!near(got.inertia, s.inertia(inertia), r, s.inertia(blurred + dust) + 1e-320), "inertia")?;
    let used = if got.steps == 0 { 0 } else { q.ends[got.steps - 1] };
    let unit = |i: usize| if q.weighted { s.w[i] } else { times_power(1.0, -s.eu) };
    let start = |j: usize| q.counts.map_or(0.0, |v| times_power(v[j], -s.eu));
    // A weight may be too large for f64: then only the replay looks at the weights.
    if got.replaced == 0 && got.counts.iter().all(|w| w.is_finite()) {
        let all = total((0..k).map(start).chain(q.rows[..used].iter().map(|i| unit(*i as usize))));
        no(!near(total(counts.iter().copied()), all, 4.0 * f64::EPSILON, 1e-300), "the weights do not add up to what went in")?;
        let first = s.values(q.start);
        for f in 0..d {
            let (mut m, mut size) = (Exact::default(), 0.0);
            for j in 0..k {
                m.add(start(j), first[j * d + f]);
                m.add(-counts[j], c[j * d + f]);
                size += counts[j] * c[j * d + f].abs();
            }
            for i in q.rows[..used].iter().map(|i| *i as usize) {
                m.add(unit(i), s.x[i * d + f]);
            }
            no(m.value().abs() > 8.0 * f64::EPSILON * size + all * (blur + slack(used + 1, 0.0, s.wide[f])), "the moments do not add up to what went in")?;
        }
    }
    any_run(tries(n + used, k, d), |ask| {
        let Replay { result: right, error, smoothed_error } = replay_steps(&s, p, q, ask);
        no((got.steps, got.end, got.replaced) != (right.steps, right.end, right.replaced), "steps, end or replacements")?;
        no(got.labels != right.labels, "labels")?;
        no(!got.counts.iter().zip(&right.counts).all(|(a, b)| near(*a, times_power(*b, s.eu), 4.0 * f64::EPSILON, 1e-300 * times_power(1.0, s.eu))), "weights of the centres")?;
        no(!c.iter().zip(right.centers.iter().zip(&error)).all(|(a, (b, e))| (a - b).abs() <= blur + e), "centres")?;
        let e = |x: Option<f64>| x.unwrap_or(0.0);
        no(!near(e(got.smoothed), times_power(e(right.smoothed), 2 * s.e + s.eu), 1e-12, times_power(smoothed_error, 2 * s.e + s.eu) + 1e-320), "smoothed inertia")
    })
}

// ---------------------------------------------------------------- bisecting

pub struct Cuts<'a> {
    pub k: usize,
    pub draws: &'a [f64],
    pub trials: usize,
    pub max_iter: u32,
    pub tol: f64,
    /// `tol` is a squared length, not a part of the variance.
    pub absolute: bool,
    pub by_size: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Fixed,
    Tolerance,
    MaxIter,
    Rounding,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Cut {
    pub leaf: usize,
    pub trial: usize,
    pub start: [u32; 2],
    pub iterations: u32,
    pub why: Why,
}

#[derive(Clone, Debug)]
pub struct Bisecting {
    pub labels: Vec<u32>,
    pub centers: Vec<f64>,
    pub inertias: Vec<f64>,
    pub sizes: Vec<usize>,
    pub inertia: f64,
    pub cuts: Vec<Cut>,
    /// For each node its children or its leaf number, and its centre.
    pub nodes: Vec<Result<[u32; 2], u32>>,
    pub node_centers: Vec<f64>,
}

struct Run {
    centers: Vec<f64>,
    right: Vec<bool>,
    iterations: u32,
    why: Why,
    inertia: f64,
    /// What rounding can change in the entries of the centres, and in the inertia.
    error: Vec<f64>,
    loose: f64,
}

/// 2-means, plainly.
fn two_means(s: &Scaled, rows: &[usize], start: [usize; 2], limit: f64, most: u32, ask: &mut Answers) -> Run {
    let d = s.d;
    let mut c = [s.row(start[0]), s.row(start[1])].concat();
    let mut error = s.lost.repeat(2);
    let sides = |c: &[f64], e: &[f64], ask: &mut Answers| rows.iter().map(|i| s.nearest(s.row(*i), c, e, ask) == 1).collect::<Vec<bool>>();
    let heavy = |right: &[bool]| [false, true].iter().all(|side| rows.iter().zip(right).any(|(i, r)| r == side && s.w[*i] > 0.0));
    // the sides of the points that count
    let count = |right: &[bool]| rows.iter().zip(right).filter(|(i, _)| s.w[**i] > 0.0).map(|(_, r)| *r).collect::<Vec<bool>>();
    let mut right = sides(&c, &error, ask);
    let mut last = vec![];
    let (mut t, mut why) = (0, Why::MaxIter);
    while t < most {
        t += 1;
        let (mut new, mut new_error) = (vec![], vec![]);
        for side in [false, true] {
            for f in 0..d {
                let (m, e) = s.mean(&rows.iter().zip(&right).filter(|(_, r)| **r == side).map(|(i, _)| (s.w[*i], s.x[i * d + f])).collect::<Vec<_>>(), f);
                new.push(m);
                new_error.push(e);
            }
        }
        // the same sides give the same means, bit for bit
        let mut blur = new_error.iter().zip(&error).map(|(a, b)| a + b);
        let same = count(&right) == last;
        let other = new.iter().zip(&c).any(|(a, b)| (a - b).abs() > blur.next().unwrap_or(0.0));
        if ask.ask(new == c, same || other || new == c && new_error.iter().chain(&error).all(|e| *e == 0.0)) {
            why = Why::Fixed;
            break;
        }
        let next = sides(&new, &new_error, ask);
        if !heavy(&next) {
            why = Why::Rounding;
            break;
        }
        let (moved, blur) = (square(&new, &c), norm(&new_error) + norm(&error));
        let still = new == c && blur == 0.0;
        last = count(&right);
        (c, error, right) = (new, new_error, next);
        if ask.ask(moved <= limit, still || apart(moved, limit, blur, 1e-9, s.floor)) {
            why = Why::Tolerance;
            break;
        }
    }
    let (mut inertia, mut loose) = (Exact::default(), 0.0);
    for (i, r) in rows.iter().zip(&right) {
        let at = usize::from(*r) * d;
        let own = &c[at..at + d];
        let t = square(s.row(*i), own);
        inertia.add(s.w[*i], t);
        loose += s.w[*i] * spread(t, norm(&error[at..at + d]), d) + s.dust(s.w[*i], s.row(*i), own);
    }
    Run { centers: c, right, iterations: t, why, inertia: inertia.value(), error, loose }
}

/// Follows the splits of `got`: each must be one that the rule can make after those before it.
pub fn check_bisecting(p: &Problem, q: &Cuts, got: &Bisecting) -> Result<Verdict, String> {
    let (n, d) = (p.n, p.d);
    let no = |b: bool, why: &str| if b { Err(why.to_string()) } else { Ok(()) };
    let count = got.cuts.len() + 1;
    no(count > q.k || got.labels.len() != n || got.centers.len() != count * d || got.inertias.len() != count || got.sizes.len() != count, "shape")?;
    no(got.nodes.len() != 2 * count - 1 || got.node_centers.len() != got.nodes.len() * d || got.labels.iter().any(|j| *j as usize >= count), "shape")?;
    no(got.centers.iter().chain(&got.node_centers).any(|x| !x.is_finite()) || got.inertias.iter().any(|x| x.is_nan()) || got.inertia.is_nan(), "not a number")?;
    let s = Scaled::new(p, &[], &[], true);
    let c = s.values(&got.node_centers);
    let center = |v: usize| &c[v * d..(v + 1) * d];
    let blur = s.coarse(&got.node_centers);
    let limit = if q.absolute { times_power(q.tol, -2 * s.e) } else { q.tol * variance(&s, n) };
    let mut verdict = Verdict::Clear;
    // the tree that the splits make, and the leaves at its end
    let mut leaves = vec![0usize];
    let mut nodes: Vec<Result<[u32; 2], u32>> = vec![Err(0)];
    for cut in &got.cuts {
        no(cut.leaf >= leaves.len(), "split of a leaf that is not there")?;
        let v = nodes.len();
        nodes[leaves[cut.leaf]] = Ok([v as u32, v as u32 + 1]);
        nodes.extend([Err(0), Err(0)]);
        leaves.splice(cut.leaf..=cut.leaf, [v, v + 1]);
    }
    leaves.iter().enumerate().for_each(|(j, v)| nodes[*v] = Err(j as u32));
    no(nodes != got.nodes, "the tree is not that of the splits")?;
    // the rows below each node, by the labels
    let mut rows: Vec<Vec<usize>> = vec![vec![]; nodes.len()];
    for v in (0..nodes.len()).rev() {
        rows[v] = match nodes[v] {
            Err(j) => (0..n).filter(|i| got.labels[*i] == j).collect(),
            Ok([a, b]) => { let mut r = [&rows[a as usize][..], &rows[b as usize][..]].concat(); r.sort(); r }
        };
    }
    let scatter = |v: usize| { let mut t = Exact::default(); rows[v].iter().for_each(|i| t.add(s.w[*i], square(s.row(*i), center(v)))); t.value() };
    let dust = |v: usize| rows[v].iter().map(|i| s.dust(s.w[*i], s.row(*i), center(v))).sum::<f64>();
    let score: Vec<f64> = (0..nodes.len()).map(|v| if q.by_size { rows[v].len() as f64 } else { scatter(v) }).collect();
    let rounding = 2.0 * (d as f64 + 8.0) * f64::EPSILON;
    let most = times_power(n as f64 * 2.0, LIFT); // no more than this is the weight of all
    let loose = |t: f64| 4.0 * blur * t.sqrt() * most.sqrt() + 4.0 * blur * blur * most;
    // D > 0 between two rows? One square decides it, and on the scale of SPEC.md it is formed in one way only.
    let plain = p.x.iter().map(|x| times_power(*x, -s.shift)).collect::<Vec<f64>>();
    let differ = |i: usize, j: usize| square(&plain[i * d..(i + 1) * d], &plain[j * d..(j + 1) * d]) > 0.0;
    let heavy = |v: usize| rows[v].iter().copied().filter(|i| s.w[*i] > 0.0).collect::<Vec<usize>>();
    let splits = |v: usize| { let h = heavy(v); h.iter().any(|i| differ(h[0], *i)) };
    let is_mean = |v: usize| {
        (0..d).all(|f| { let (m, e) = s.mean(&rows[v].iter().map(|i| (s.w[*i], s.x[i * d + f])).collect::<Vec<_>>(), f); (center(v)[f] - m).abs() <= blur + e })
    };
    no(!is_mean(0), "the root is not the mean")?;
    let mut open = vec![0usize];
    for (t, cut) in got.cuts.iter().enumerate() {
        let v = open[cut.leaf];
        no(!splits(v), "split of a leaf without two points")?;
        for (j, o) in open.iter().enumerate().filter(|(j, o)| *j != cut.leaf && splits(**o)) {
            let (a, b) = (score[*o], score[v]);
            let same = !q.by_size && near(a, b, 4.0 * rounding, loose(a.max(b)));
            // equal and exactly so: whole numbers all the way
            let sharp = q.by_size || a == b && [v, *o].iter().all(|v| rows[*v].iter().all(|i| exact_square(s.row(*i), center(*v)).is_some_and(|t| t * 1024.0 % 1.0 == 0.0) && times_power(s.w[*i], 10 - LIFT) % 1.0 == 0.0)) && blur == 0.0;
            if same && !sharp {
                verdict = verdict.max(Verdict::Possible);
            } else if a > b || a == b && j < cut.leaf {
                return Err(format!("split {t}: leaf {j} goes before leaf {}", cut.leaf));
            }
        }
        let Ok([l, r]) = nodes[v] else { return Err("tree".into()) };
        let (l, r) = (l as usize, r as usize);
        let pair = [center(l), center(r)].concat();
        for (side, u) in [l, r].into_iter().enumerate() {
            no(!rows[u].iter().any(|i| s.w[*i] > 0.0), "a side without weight")?;
            for i in &rows[u] {
                s.is_nearest(s.row(*i), &pair, side, blur).map_err(|e| format!("split {t}, point {i}: {e}"))?;
            }
        }
        no(cut.why == Why::Fixed && !(is_mean(l) && is_mean(r)), "the centres of a finished split are not the means")?;
        no(cut.iterations == 0 || cut.iterations > q.max_iter || cut.why == Why::MaxIter && cut.iterations != q.max_iter || cut.trial >= q.trials, "impossible iterations or trial")?;
        // every trial again
        let whole = |w: &[f64]| without_rounding(w.iter().map(|w| (*w, 1.0)));
        let one_of = |v: &[usize], ask: &mut Answers| *v.iter().find(|_| !ask.ask(false, v.len() == 1) && v.len() > 1).unwrap_or(&v[v.len() - 1]);
        let mine: Vec<bool> = rows[v].iter().map(|i| rows[r].binary_search(i).is_ok()).collect();
        let answer = any_run(tries(rows[v].len() * q.trials, 2, d), |ask| {
            let mut best: Option<(Run, usize, [usize; 2])> = None;
            for m in 0..q.trials {
                let u = &q.draws[2 * (t * q.trials + m)..][..2];
                let draw = |w: Vec<f64>, u: f64, ask: &mut Answers| -> Option<usize> {
                    let open: Vec<usize> = first_past(&w, u, true, whole(&w)).into_iter().filter(|q| w[*q] > 0.0).collect();
                    (!open.is_empty() && w.iter().any(|w| *w > 0.0)).then(|| rows[v][one_of(&open, &mut *ask)])
                };
                let a = draw(rows[v].iter().map(|i| s.w[*i]).collect(), u[0], ask).ok_or("no first point")?;
                let others: Vec<f64> = rows[v].iter().map(|i| if s.w[*i] > 0.0 && differ(a, *i) { s.w[*i] } else { 0.0 }).collect();
                let start = if others.iter().any(|w| *w > 0.0) {
                    [a, draw(others, u[1], ask).ok_or("no second point")?]
                } else {
                    // no row differs from this one: the first two that do
                    let h = heavy(v);
                    [h[0], *h.iter().find(|i| differ(h[0], **i)).ok_or("no second point")?]
                };
                let run = two_means(&s, &rows[v], start, limit, q.max_iter, ask);
                let better = best.as_ref().is_none_or(|(b, _, _)| {
                    let bar = b.inertia * (1.0 - 1e-6);
                    let sure = b.inertia == 0.0 && b.loose == 0.0;
                    ask.ask(run.inertia < bar, sure || (run.inertia - bar).abs() > run.loose + b.loose + 1e-15 * bar)
                });
                if better {
                    best = Some((run, m, start));
                }
            }
            let (run, trial, start) = best.ok_or("no trial")?;
            no(trial != cut.trial, "another trial is better")?;
            no(start != cut.start.map(|i| i as usize), "other start points")?;
            no(mine != run.right, "other sides than a replay")?;
            no((cut.iterations, cut.why) != (run.iterations, run.why), "other iterations or end than a replay")?;
            no(!run.centers.iter().zip(&run.error).zip(&pair).all(|((a, e), b)| (a - b).abs() <= blur + e), "other centres than a replay")
        });
        verdict = verdict.max(answer.map_err(|e| format!("split {t}: {e}"))?);
        open.splice(cut.leaf..=cut.leaf, [l, r]);
    }
    no(count < q.k && leaves.iter().any(|v| splits(*v)), "fewer clusters than possible")?;
    for (j, v) in leaves.iter().enumerate() {
        no(got.centers[j * d..(j + 1) * d] != got.node_centers[v * d..(v + 1) * d], "centre of a leaf")?;
        no(got.sizes[j] != rows[*v].len(), "size of a leaf")?;
        let t = scatter(*v);
        no(!near(got.inertias[j], s.inertia(t), rounding, s.inertia(loose(t) + dust(*v)) + 1e-320), "inertia of a leaf")?;
    }
    let t = total(leaves.iter().map(|v| scatter(*v)));
    no(!near(got.inertia, s.inertia(t), rounding, s.inertia(loose(t) + leaves.iter().map(|v| dust(*v)).sum::<f64>()) + 1e-320), "inertia")?;
    Ok(verdict)
}

/// Both predictions for the rows of `y`, from the nodes and their centres.
pub fn check_predict(nodes: &[Result<[u32; 2], u32>], centers: &[f64], y: &Problem, down: &[u32], nearest: &[u32]) -> Result<(), String> {
    let (n, d) = (y.n, y.d);
    if down.len() != n || nearest.len() != n {
        return Err("shape".into());
    }
    let leaf = |j: u32| nodes.iter().position(|v| *v == Err(j)).ok_or("no such leaf");
    let count = nodes.iter().filter(|v| v.is_err()).count();
    let order = (0..count).map(|j| leaf(j as u32)).collect::<Result<Vec<usize>, _>>()?;
    for i in 0..n {
        // each row on its own scale: beside a huge one the distances of the others would vanish
        let one = Problem { x: &y.x[i * d..(i + 1) * d], n: 1, d, w: None };
        let s = Scaled::new(&one, centers, &[], true);
        let c = s.values(centers);
        let blur = s.coarse(centers);
        let flat = order.iter().flat_map(|v| &c[v * d..(v + 1) * d]).copied().collect::<Vec<f64>>();
        if nearest[i] as usize >= count {
            return Err("no such leaf".into());
        }
        s.is_nearest(s.row(0), &flat, nearest[i] as usize, blur).map_err(|e| format!("point {i}: {e}"))?;
        // up from the leaf to the root
        let mut v = leaf(down[i])?;
        while let Some((parent, side)) = nodes.iter().enumerate().find_map(|(q, x)| x.ok().and_then(|x| x.iter().position(|c| *c as usize == v).map(|side| (q, side)))) {
            let x = nodes[parent].unwrap().map(|v| &c[v as usize * d..(v as usize + 1) * d]).concat();
            s.is_nearest(s.row(0), &x, side, blur).map_err(|e| format!("point {i} in the tree: {e}"))?;
            v = parent;
        }
        if v != 0 {
            return Err("not below the root".into());
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- spherical

pub struct Turns<'a> {
    pub start: &'a [f64],
    pub k: usize,
    pub max_iter: u32,
    pub tol: f64,
}

#[derive(Clone, Debug)]
pub struct Spherical {
    pub labels: Vec<u32>,
    pub centers: Vec<f64>,
    pub objective: f64,
    pub iterations: u32,
    pub why: Why,
}

/// The largest entry brought to [1, 2) by a power of two.
fn level(v: &[f64]) -> Vec<f64> {
    let top = v.iter().fold(0f64, |m, x| m.max(x.abs()));
    v.iter().map(|x| times_power(*x, -log2(top))).collect()
}
/// The direction of a vector, by exact sums.
fn direction(v: &[f64]) -> Vec<f64> {
    let v = level(v);
    let mut t = Exact::default();
    v.iter().for_each(|x| t.add(*x, *x));
    let length = t.value().sqrt();
    v.iter().map(|x| x / length).collect()
}
/// The length, without a square that underflows or overflows.
fn length(v: &[f64]) -> f64 {
    let e = log2(v.iter().fold(0f64, |m, x| m.max(x.abs())));
    let v: Vec<f64> = v.iter().map(|x| times_power(*x, -e)).collect();
    times_power(dot(&v, &v).sqrt(), e)
}
fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut t = Exact::default();
    a.iter().zip(b).for_each(|(a, b)| t.add(*a, *b));
    t.value()
}
/// The sum of w y over the points of cluster j, and their weight.
fn pull(y: &[f64], w: &[f64], d: usize, labels: &[u32], j: usize) -> (Vec<f64>, f64) {
    let mut s = vec![Exact::default(); d];
    let of = || labels.iter().enumerate().filter(|(_, l)| **l as usize == j).map(|(i, _)| i);
    of().for_each(|i| (0..d).for_each(|f| s[f].add(w[i], y[i * d + f])));
    (s.iter().map(|s| s.value()).collect(), total(of().map(|i| w[i])))
}

/// 2 - 2 cos of two unit vectors, and its error where they have errors of size `blur` together, as SPEC.md, Section 5, forms it: near 0 from the squared
/// differences, whose error shrinks with the angle, else from the cosine.
fn angle(x: &[f64], c: &[f64], blur: f64) -> (f64, f64) {
    let (d, t) = (x.len(), square(x, c));
    if t < 0.9 * 2f64.powi(-19) {
        (t, spread(t, blur, d) + 1e-300)
    } else {
        // rounded rows, and an inner product
        (2.0 - 2.0 * dot(x, c), 2.0 * ((d as f64 / 16.0 + 32.0) * f64::EPSILON + blur))
    }
}

/// Smallest angle, the length of the centres, the objective, and at the end `Fixed` the direction of the sum of each cluster; and one of the possible runs.
pub fn check_spherical(p: &Problem, q: &Turns, got: &Spherical) -> Result<Verdict, String> {
    let (n, d, k) = (p.n, p.d, q.k);
    let no = |b: bool, why: &str| if b { Err(why.to_string()) } else { Ok(()) };
    no(got.labels.len() != n || got.centers.len() != k * d || got.labels.iter().any(|j| *j as usize >= k), "shape")?;
    no(got.centers.iter().any(|x| !x.is_finite()) || got.objective.is_nan(), "not a number")?;
    no(got.iterations == 0 || got.iterations > q.max_iter || got.why == Why::MaxIter && got.iterations != q.max_iter || got.why == Why::Rounding, "impossible iterations or end")?;
    let y: Vec<f64> = p.x.chunks(d).flat_map(direction).collect();
    let ones = vec![1.0; n];
    let ew = p.w.map_or(0, |w| log2(w.iter().copied().fold(0.0, f64::max))) - LIFT;
    let w: Vec<f64> = p.w.unwrap_or(&ones).iter().map(|w| times_power(*w, -ew)).collect();
    let row = |i: usize| &y[i * d..(i + 1) * d];
    // the error of a cosine: rounded rows, and an inner product
    let eps = (d as f64 / 16.0 + 32.0) * f64::EPSILON;
    // the error of a row of length 1, here and there together
    let rows_error = 4.0 * f64::EPSILON;
    let center = |j: usize| &got.centers[j * d..(j + 1) * d];
    for j in 0..k {
        no((dot(center(j), center(j)) - 1.0).abs() > 8.0 * f64::EPSILON, "a centre is not of length 1")?;
    }
    let mut objective = Exact::default();
    for i in 0..n {
        let mine = got.labels[i] as usize;
        let own = dot(row(i), center(mine));
        objective.add(w[i], own);
        for j in 0..k {
            let ((near, a), (other, b)) = (angle(row(i), center(mine), rows_error), angle(row(i), center(j), rows_error));
            no(near - a > other + b, "a centre has a larger cosine")?;
            no(j < mine && center(j) == center(mine), "an equal centre has a smaller index")?;
        }
    }
    let weight = total(w.iter().copied());
    let (objective, w_of) = (objective.value(), &w[..]);
    let off = if got.objective.is_infinite() {
        got.objective.signum() != objective.signum() || times_power(objective.abs() + eps * weight, ew) < f64::MAX
    } else {
        (times_power(got.objective, -ew) - objective).abs() > eps * weight + times_power(f64::from_bits(1), -ew)
    };
    no(off, "objective")?;
    // The error of the entries of a new centre: that of the rounded rows, each entry in proportion to itself, over the length of their sum, and that of this length.
    let turned = |labels: &[u32], j: usize, s: &[f64], c: &[f64], w: f64| -> Vec<f64> {
        let mut size = vec![0.0; d];
        labels.iter().enumerate().filter(|(_, l)| **l as usize == j).for_each(|(i, _)| size.iter_mut().zip(row(i)).for_each(|(t, y)| *t += w_of[i] * y.abs()));
        let length = length(s);
        size.iter().zip(c).map(|(t, c)| f64::EPSILON * (8.0 * c.abs() + 16.0 * (t + c.abs() * w) / length) + 1e-280).collect()
    };
    let turn = |labels: &[u32], j: usize, old: &[f64]| -> (Vec<f64>, bool, Vec<f64>) {
        let (s, w) = pull(&y, w_of, d, labels, j);
        let length = length(&s);
        let bar = 2f64.powi(-46) * w;
        let sure = length == 0.0 || !(0.1 * bar..10.0 * bar).contains(&length);
        if length <= bar { return (old.to_vec(), sure, vec![]) }
        let c = direction(&s);
        let e = turned(labels, j, &s, &c, w);
        (c, sure, e)
    };
    if got.why == Why::Fixed {
        for j in 0..k {
            let (c, sure, e) = turn(&got.labels, j, center(j));
            no(sure && !e.is_empty() && !c.iter().zip(center(j)).zip(&e).all(|((a, b), e)| (a - b).abs() <= 2.0 * e), "a centre is not the direction of its points")?;
        }
    }
    any_run(tries(n, k, d), |ask| {
        let mut c: Vec<f64> = q.start.chunks(d).flat_map(direction).collect();
        let (mut t, mut why) = (0, Why::MaxIter);
        let mut error: Vec<f64> = c.iter().map(|x| 4.0 * f64::EPSILON * x.abs() + 1e-280).collect(); // rows that nearly cancel in one centre say nothing about the others
        // Equal centres are surely equal in the result too only while both are what they were at the start.
        let mut moved_once = vec![false; k];
        let label = |c: &[f64], error: &[f64], moved_once: &[bool], ask: &mut Answers| -> Vec<u32> {
            let blur: Vec<f64> = error.chunks(d).map(|e| 2.0 * norm(e) + rows_error).collect();
            let center = |j: usize| &c[j * d..(j + 1) * d];
            // Directions of an axis have no rounding, and their cosines are entries of the row.
            let twins = |a: usize, b: usize| level(&q.start[a * d..(a + 1) * d]) == level(&q.start[b * d..(b + 1) * d]);
            let axis = |j: usize| center(j).iter().filter(|x| **x != 0.0).count() == 1;
            (0..n)
                .map(|i| {
                    let v: Vec<(f64, f64)> = c.chunks(d).zip(&blur).map(|(c, b)| angle(row(i), c, *b)).collect();
                    let mut best = 0;
                    for j in 1..k {
                        let tie = v[j].0 == v[best].0 && axis(j) && axis(best) || twins(j, best) && !moved_once[j] && !moved_once[best];
                        if ask.ask(v[j].0 < v[best].0, tie || (v[j].0 - v[best].0).abs() > v[j].1 + v[best].1) {
                            best = j;
                        }
                    }
                    best as u32
                })
                .collect()
        };
        let mut labels = label(&c, &error, &moved_once, ask);
        let mut last = vec![];
        while t < q.max_iter {
            t += 1;
            let (mut new, mut new_error) = (vec![], error.clone());
            for j in 0..k {
                let old = &c[j * d..(j + 1) * d];
                let (v, sure, e) = turn(&labels, j, old);
                if ask.ask(false, sure) {
                    // near the bar, either may be right
                    if v == old {
                        let (s, w) = pull(&y, w_of, d, &labels, j);
                        let v = direction(&s);
                        new_error[j * d..(j + 1) * d].copy_from_slice(&turned(&labels, j, &s, &v, w));
                        new.extend(v);
                    } else {
                        new.extend(old);
                    }
                    continue;
                }
                if !e.is_empty() {
                    new_error[j * d..(j + 1) * d].copy_from_slice(&e);
                }
                moved_once[j] |= labels.contains(&(j as u32));
                new.extend(v);
            }
            let moved = square(&new, &c);
            // the same labels give the same centres, bit for bit
            let other = new.iter().zip(&c).zip(new_error.iter().zip(&error)).any(|((a, b), (e, g))| (a - b).abs() > 2.0 * (e + g));
            if ask.ask(new == c, other || labels == last) {
                why = Why::Fixed;
                break;
            }
            let blur = 2.0 * (norm(&new_error) + norm(&error));
            (c, error) = (new, new_error);
            last = labels;
            labels = label(&c, &error, &moved_once, ask);
            if ask.ask(moved <= q.tol, apart(moved, q.tol, blur, 1e-9, 1e-150)) {
                why = Why::Tolerance;
                break;
            }
        }
        no((got.iterations, got.why) != (t, why), "other iterations or end than a replay")?;
        no(got.labels != labels, "other labels than a replay")?;
        no(!c.iter().zip(&got.centers).enumerate().all(|(q, (a, b))| (a - b).abs() <= 2.0 * error[q]), "other centres than a replay")
    })
}
