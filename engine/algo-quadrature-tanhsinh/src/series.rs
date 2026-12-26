//! Series: terms added one by one, then Euler and Maclaurin's formula with an integral for the rest (SPEC.md, "Series").

use crate::quad::{self, Failure, Piece, Tables};
use crate::sum::{two_sum, Sum};
use crate::{dequad, At, Error, Log, Outcome, Signs, Status, Stop, SumOptions};

/// Terms on either side of the junction that the differences there need.
const K: usize = 4;
/// The sum of f(N), f(N + 1), ... is the integral from N on + f(N)/2 - sum C[j] d_j, d_j the central difference of order 2j + 1.
/// tools/coefficients.py
const PLAIN: [f64; K] = [1.0 / 12.0, -11.0 / 720.0, 191.0 / 60480.0, -2497.0 / 3628800.0];
/// f(N) - f(N + 1) + ... is f(N)/2 - sum C[j] d_j.
const ALTERNATING: [f64; K] = [1.0 / 4.0, -1.0 / 16.0, 1.0 / 64.0, -1.0 / 256.0];
/// The first two numbers of terms added one by one, and the growth from then on.
const FIRST: u64 = 256;
const GROWTH: u64 = 4;
/// Values asked for at once.
const BLOCK: u64 = 1 << 16;
/// The finest level of the integral for the rest: dequad's default.
pub(crate) const LEVEL: u32 = 10;
/// So many terms in a row that are negligible come before one that isn't finite, if the series is taken to end there.
const QUIET: usize = 16;
/// The limit of an alternating f is 0 if it is estimated below this part of f at the end of the first terms added: 2^-39, the default tolerance.
const VANISHES: f64 = 1.0 / (1u64 << 39) as f64;
/// Below this part of the sum of all sizes a term is negligible.
const TINY: f64 = 1.0 / (1u64 << 60) as f64;
/// The look at the rest of a series: up to 2^32 times the number of terms added, 128 points or more to a factor e: 0.8 % of k apart.
const FAR: f64 = 32.0 * std::f64::consts::LN_2;
const DENSE: f64 = 128.0;
/// The same with alternating signs: 128 terms to a factor e. A polynomial through six of them is good to 0.05/128^6 = 1e-14 of the sixth derivative.
const STEPS: f64 = 128.0;

/// Terms beside one at an end of a sum among which there are two at other f64, if there are any: 2, or 4 where the terms meet in pairs. (Not more than K + 1.)
const BESIDE: u64 = 4;

/// Terms whose roundings are added up for a group, and the least growth of k over a group.
const WINDOW: f64 = 1024.0;
const GROUP: f64 = 1.0625;
/// The largest `max_terms`, 2^51: the number of every term, and the x of every term next to one of the ends, is known to less than a step.
const MOST_TERMS: u64 = 1 << 51;
/// 2^53: whole numbers below it are f64, and so is each of them plus 1.
const COUNT: f64 = (1u64 << 53) as f64;

type Block<'a> = dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop> + 'a;

/// Terms that start at one end: number k is at anchor + (start + dir k) step.
#[derive(Clone, Copy, Debug)]
struct Side {
    anchor: f64,
    start: f64,
    dir: f64,
    step: f64,
    alternating: bool,
}

impl Side {
    fn x(&self, k: f64) -> f64 {
        let k = self.start + self.dir * k;
        let off = k * self.step;
        // (between limits further apart than the largest f64: by halves)
        if off.is_finite() { self.anchor + off } else { (self.anchor / 2.0 + k / 2.0 * self.step) * 2.0 }
    }

    /// anchor + (start + dir k) step less `x(k)`, for a whole start + dir k: exact but for the rounding of the difference itself.
    fn lost(&self, k: f64) -> f64 {
        let k = self.start + self.dir * k;
        // (k step may be beyond the largest f64: then in quarters)
        let c = if (k * self.step).is_finite() { 1.0 } else { 0.25 };
        let (a, h) = (c * self.anchor, c * self.step);
        let off = k * h;
        (two_sum(a, off).1 + k.mul_add(h, -off)) / c
    }

    /// 0 if x(k) is exact for all k between these two; else a unit in the last place of the largest number there. (No x and no k step is larger than `high`, and all
    /// are multiples of its unit if a and the step are.)
    fn unit(&self, from: f64, to: f64) -> f64 {
        let far = |k: f64| self.x(k).abs().max(((self.start + self.dir * k) * self.step).abs());
        let high = far(from).max(far(to)).max(self.anchor.abs());
        let unit = high.next_up() - high;
        if unit.is_finite() && (self.anchor / unit).fract() == 0.0 && (self.step / unit).fract() == 0.0 { 0.0 } else { unit }
    }

    fn sign(&self, k: u64) -> f64 {
        if self.alternating && (self.start.abs() % 2.0 == 1.0) != (k % 2 == 1) { -1.0 } else { 1.0 }
    }
}

struct Run<'a> {
    f: &'a mut Block<'a>,
    cancel: &'a mut dyn FnMut() -> bool,
    evaluations: u64,
    x: Vec<f64>,
    y: Vec<f64>,
}

impl Run<'_> {
    /// f at the points of `x`, into `y`. The points go outwards; f is not asked where they have left the range of f64: `beyond` stands there.
    fn ask(&mut self, beyond: f64) -> Result<(), Error> {
        if (self.cancel)() {
            return Err(Error::Cancelled);
        }
        self.y.clear();
        self.y.resize(self.x.len(), f64::NAN);
        let n = self.x.iter().position(|x| !x.is_finite()).unwrap_or(self.x.len());
        self.y[n..].fill(beyond);
        if n > 0 {
            (self.f)(&self.x[..n], &mut self.y[..n]).map_err(|Stop| Error::Stopped)?;
        }
        self.evaluations += n as u64;
        Ok(())
    }
}

/// The terms of one side, as far as they were added.
struct Terms {
    side: Side,
    /// with the signs of the series, of the terms before `next` - `ahead`
    sum: Sum,
    /// the number of terms asked for
    next: u64,
    /// the last terms asked for, without signs, the oldest first
    last: Vec<f64>,
    /// how many of them are not in the sum yet
    ahead: usize,
    /// the terms after these were negligible, and then f was not finite
    ended: bool,
    /// what the rounding of x does to the terms before number `settled` (`off`)
    moved: Moved,
    settled: u64,
}

/// What the rounding of x does to a sum of terms.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Moved {
    /// the sum of +-e f', with the signs of the series
    first: f64,
    /// the root of the sum of the (e g)^2, g the steepest slope of f next to the term: what is left where the e f' cancel by chance, or f' is not well known
    spread: f64,
    /// the sum of e^2 |f''|/2
    second: f64,
}

impl Moved {
    fn add(&mut self, sign: f64, m: Moved) {
        self.first += sign * m.first;
        self.spread = self.spread.hypot(m.spread);
        self.second += m.second;
    }

    /// The part of the estimate: 0 if it is not above `floor`, infinite if values near the largest f64 left no number.
    fn total(&self, floor: f64) -> f64 {
        let t = self.first.abs() + self.spread + self.second;
        if t.is_nan() { f64::INFINITY } else if t > floor { t } else { 0.0 }
    }
}

impl Terms {
    fn new(side: Side) -> Terms {
        Terms { side, sum: Sum::default(), next: 0, last: Vec::new(), ahead: 0, ended: false, moved: Moved::default(), settled: 0 }
    }

    /// Adds the terms before number n, and asks for those up to number n + `more` - 1. `end`: the series may end at a term that isn't finite.
    fn to(&mut self, n: u64, more: usize, run: &mut Run, end: bool) -> Result<(), Failure> {
        // those asked for already
        let at = self.last.len() - self.ahead;
        for (i, v) in self.last[at..].iter().enumerate() {
            self.sum.add(self.side.sign(self.next - (self.ahead - i) as u64) * v);
        }
        self.ahead = 0;
        let stop = n + more as u64;
        let exact = self.side.unit(0.0, stop as f64) == 0.0;
        while self.next < stop && !self.ended {
            let count = (stop - self.next).min(BLOCK);
            run.x.clear();
            run.x.extend((0..count).map(|i| self.side.x((self.next + i) as f64)));
            run.ask(f64::NAN)?;
            for i in 0..run.y.len() {
                let v = run.y[i];
                if !v.is_finite() {
                    if end && self.quiet() {
                        self.ended = true;
                        self.ahead = 0;
                        return Ok(());
                    }
                    return Err(Failure::Status(Status::NotFinite(run.x[i]), 0));
                }
                if self.last.len() >= 2 * QUIET {
                    self.last.drain(..QUIET);
                }
                self.last.push(v);
                if self.next < n {
                    self.sum.add(self.side.sign(self.next) * v);
                } else {
                    self.ahead += 1;
                }
                self.next += 1;
                if !exact {
                    self.settle(n, BESIDE);
                }
            }
        }
        if exact {
            self.settled = n;
        } else if more == 0 {
            // (no term comes after the last one)
            self.settle(n, 0);
        }
        if !self.sum.value().is_finite() {
            return Err(Failure::Status(Status::NotFinite(self.side.x(self.next as f64 - 1.0)), 0));
        }
        Ok(())
    }

    /// f at a + k step less f at x(k), the f64 next to it, for one of the last terms asked for. The derivatives are those of the parabola through this term and the two
    /// beside it (at an end: the next two), at the x where f was asked. (Quarters of f: differences may be beyond the largest f64.)
    fn off(&self, k: u64) -> Moved {
        let s = &self.side;
        // (lengths in steps, in the direction of the terms)
        let e = s.dir * s.lost(k as f64) / s.step;
        if e == 0.0 {
            return Moved::default();
        }
        // (counted from the end: k itself may be more than usize has room for)
        let value = |i: u64| self.last[self.last.len() - (self.next - i) as usize] / 4.0;
        let (x, v) = (s.x(k as f64), value(k));
        // the distance of the term number i from this one, and the rise of f/4 from this one to it
        let to = |i: u64| (s.dir * (s.x(i as f64) - x) / s.step, value(i) - v);
        let slope = |(h, rise): (f64, f64)| if h == 0.0 { 0.0 } else { rise / h };
        let (u, w) = if k == 0 || k + 1 == self.next {
            // the nearest two at other f64 (two terms may meet in one)
            let mut near = (1..=BESIDE).filter_map(|j| if k == 0 { (j < self.next).then(|| to(j)) } else { k.checked_sub(j).map(to) }).filter(|n| n.0 != 0.0);
            let u = near.next();
            let Some((u, w)) = u.and_then(|u| near.find(|w| w.0 != u.0).map(|w| (u, w))) else {
                // two places show no slope at a place: f is taken to change by the size of its values over a step
                let (p, size) = u.map_or((0.0, 0.0), |u| (slope(u), (u.1 + v).abs()));
                return Moved { first: 4.0 * e * p, spread: 4.0 * e.abs() * p.abs().max(v.abs() + size), second: 0.0 };
            };
            (u, w)
        } else {
            (to(k - 1), to(k + 1))
        };
        let both = w.0 - u.0;
        let (p, q, across) = (slope(u), slope(w), (w.1 - u.1) / both);
        let steep = p.abs().max(across.abs());
        if u.0 == 0.0 || w.0 == 0.0 {
            // (two terms at the same f64: the slope over both steps, and the terms taken to be a step apart for the second derivative, which gives too much)
            return Moved { first: 4.0 * e * across, spread: 4.0 * e.abs() * steep.max(q.abs()), second: 2.0 * e * e * (u.1 + w.1).abs() };
        }
        let here = (p * w.0 - q * u.0) / both;
        Moved { first: 4.0 * e * here, spread: 4.0 * e.abs() * steep.max(q.abs()).max(here.abs()), second: 4.0 * e * e * ((q - p) / both).abs() }
    }

    /// Adds up `off` for the terms before number n that have `after` terms behind them.
    fn settle(&mut self, n: u64, after: u64) {
        while self.settled < n && self.settled + after < self.next {
            let m = self.off(self.settled);
            self.moved.add(self.side.sign(self.settled), m);
            self.settled += 1;
        }
    }

    /// The last terms asked for are negligible.
    fn quiet(&self) -> bool {
        self.sum.size > 0.0 && self.last.len() >= QUIET && self.last[self.last.len() - QUIET..].iter().all(|v| v.abs() <= TINY * self.sum.size)
    }

    /// The part of the rest that comes from the terms next to number n (without the integral), and the size of its last correction. Asked for after `to(n, K + 1)`.
    fn corner(&self, c: &[f64; K]) -> (f64, f64) {
        around(&self.last[self.last.len() - (2 * K + 1)..], c)
    }

    /// What the rounding of x does to that part.
    fn corner_moved(&self, c: &[f64; K]) -> Moved {
        let off: Vec<Moved> = (self.next - (2 * K as u64 + 1)..self.next).map(|k| self.off(k)).collect();
        let mut all = Moved::default();
        off.iter().for_each(|m| all.add(1.0, *m));
        Moved { first: around(&off.iter().map(|m| m.first).collect::<Vec<_>>(), c).0, ..all }
    }
}

/// Half of the middle one of these 2K + 1 values less the corrections with the coefficients c, and the size of the last correction.
fn around(v: &[f64], c: &[f64; K]) -> (f64, f64) {
    let mut row = v.to_vec();
    let mut sum = 0.5 * v[K];
    let mut size = 0.0f64;
    for c in c {
        // the mean of the two differences next to the middle, then second differences
        let m = row.len() / 2;
        size = (c * 0.5 * (row[m + 1] - row[m - 1])).abs();
        sum -= c * 0.5 * (row[m + 1] - row[m - 1]);
        row = row.windows(3).map(|r| r[0] - 2.0 * r[1] + r[2]).collect();
    }
    (sum, size)
}

/// What is left of the interval after the terms added, in units of the step.
#[derive(Clone, Copy)]
enum Rest {
    /// from number n of a side on; and whether the terms before it are negligible: then values that are not finite count as 0
    Open(Side, f64, bool),
    /// from number n of the first side to number n of the second, and the distance
    Between(Side, Side, f64, f64),
}

struct Integral {
    value: f64,
    size: f64,
    error: f64,
    status: Status,
}

/// The integral of f over the rest, divided by the step.
fn integral(rest: Rest, run: &mut Run, o: &SumOptions, goal: f64, tables: &mut Tables) -> Result<Integral, Failure> {
    let (hi, unit) = match rest {
        Rest::Open(_, n, _) => (f64::INFINITY, n),
        Rest::Between(_, _, _, d) => (d, 1.0),
    };
    // a sixteenth of what is allowed for the sum
    let options = dequad::Options { atol: goal / 16.0 / unit, rtol: (o.rtol / 16.0).max(1e-15), reach: dequad::Reach::Dist, max_level: LEVEL, max_bytes: o.max_bytes, ..Default::default() };
    let (mut x, mut y, mut place) = (Vec::new(), Vec::new(), Vec::new());
    let mut evaluations = 0u64;
    // (what f is not finite at is wanted in x, not in the variable of the integral)
    let mut bad = None;
    // the outermost point before x leaves the range of f64, and |f| there; whether that happened
    let (mut outermost, mut left) = ((0.0, 0.0), false);
    let f = &mut *run.f;
    // (x at the junction is rounded, and all points of that side would be shifted by that: it is given back before the only rounding of the point)
    let (from, back) = match rest {
        Rest::Open(s, n, _) => ([s.x(n); 2], [s.lost(n); 2]),
        Rest::Between(s, t, n, _) => ([s.x(n), t.x(n)], [s.lost(n), t.lost(n)]),
    };
    let mut g = |at: &[At], out: &mut [f64]| {
        x.clear();
        place.clear();
        for (i, p) in at.iter().enumerate() {
            let here = match rest {
                Rest::Open(s, n, _) => from[0] + (back[0] + s.dir * s.step * n * p.x),
                Rest::Between(s, ..) if p.offset > 0.0 => from[0] + (back[0] + s.step * p.offset),
                Rest::Between(_, t, ..) => from[1] + (back[1] + t.step * p.offset),
            };
            if here.is_finite() {
                x.push(here);
                place.push(i);
            } else {
                left = true;
            }
            out[i] = 0.0;
        }
        y.clear();
        y.resize(x.len(), f64::NAN);
        if !x.is_empty() {
            f(&x, &mut y)?;
        }
        evaluations += x.len() as u64;
        if let Rest::Open(_, _, true) = rest {
            y.iter_mut().filter(|y| !y.is_finite()).for_each(|y| *y = 0.0);
        }
        bad = x.iter().zip(&y).find(|(_, y)| !y.is_finite()).map(|(x, _)| *x);
        for (i, v) in place.iter().zip(&y) {
            out[*i] = *v;
            if at[*i].x > outermost.0 {
                outermost = (at[*i].x, v.abs());
            }
        }
        Ok(())
    };
    let r = quad::piece(&mut g, 0.0, hi, &options, tables, run.cancel);
    run.evaluations += evaluations;
    let p: Piece = r.map_err(|e| match (e, bad) {
        (Failure::Status(Status::NotFinite(_), _), Some(x)) => Failure::Status(Status::NotFinite(x), 0),
        (Failure::Status(s, _), _) => Failure::Status(s, 0),
        (e, _) => e,
    })?;
    // (as for an f that breaks off far out)
    let (last, value) = outermost;
    let lost = if left { last * value * last.max(1.0).ln().max(1.0) } else { 0.0 };
    Ok(Integral { value: p.r.value.re * unit, size: p.r.ln_size.exp() * unit, error: (p.ln_error.exp() + lost) * unit, status: if lost * unit > goal { Status::Ends } else { quad::status(&p) } })
}

/// The same integral once more by Simpson's rule in ln k (from each end to the middle for a finite rest): its value, and how far that may be off.
/// It is there to find what the points of the other integral miss. And what the rounding of the x_k may do (`rounded`).
fn look(rest: Rest, floor: f64, run: &mut Run) -> Result<(f64, f64, f64), Failure> {
    let (sides, n, length) = match rest {
        Rest::Open(s, n, _) => (vec![s], n, FAR),
        Rest::Between(s, t, n, d) => (vec![s, t], n, (d / 2.0 / n).ln_1p()),
    };
    let open = sides.len() == 1;
    let (mut value, mut error, mut shift) = (0.0, 0.0, 0.0);
    for s in sides {
        let m = 4 * ((length * DENSE / 4.0).ceil() as usize).max(4);
        let h = length / m as f64;
        run.x.clear();
        run.x.extend((0..=m).map(|i| s.x(n) + (s.lost(n) + s.dir * s.step * n * (i as f64 * h).exp_m1())));
        // (0 where x has left the range of f64: `integral` counts what that may lose)
        run.ask(0.0)?;
        // k f(k), the integrand in ln k
        let mut g: Vec<f64> = run.y.iter().enumerate().map(|(i, y)| y * n * (i as f64 * h).exp()).collect();
        if let Some(i) = g.iter().position(|v| !v.is_finite()) {
            let size: f64 = g[..i].iter().map(|v| v.abs()).sum();
            if !(open && i > K && g[i - K..i].iter().all(|v| v.abs() <= TINY * size)) {
                return Err(Failure::Status(Status::NotFinite(run.x[i]), 0));
            }
            g[i..].fill(0.0);
            run.y[i..].fill(0.0);
        }
        let k: Vec<f64> = (0..=m).map(|i| n * (i as f64 * h).exp()).collect();
        shift += rounded(s, &k, &run.y, floor);
        // DLMF 3.5.7, with the step h and with 2 h
        let simpson = |step: usize| {
            // (the factor h/3 first: the sum of the g may be beyond the largest f64 where the integral is not)
            let by = h * step as f64 / 3.0;
            let mut sum = (g[0] + g[m]) * by;
            for (j, i) in (step..m).step_by(step).enumerate() {
                sum += if j % 2 == 0 { 4.0 } else { 2.0 } * by * g[i];
            }
            sum
        };
        let fine = simpson(1);
        // (the error of the finer sum is a sixteenth of that of the coarser if f is smooth; a quarter of the difference is taken)
        error += (fine - simpson(2)).abs() / 4.0;
        value += fine;
        if open && g[m] != 0.0 {
            // beyond the last point f is taken for a power of k: g falls by the same factor on every unit of ln k
            let one = (1.0 / h).round() as usize;
            let fall = (g[m - one] / g[m]).ln() / (one as f64 * h);
            if fall > 0.0 {
                value += g[m] / fall;
                error += (g[m] / fall).abs() / 4.0;
            } else {
                error = f64::INFINITY;
            }
        }
    }
    Ok((value, error, shift))
}

/// With alternating signs: does f vary smoothly beyond the terms added? At terms whose numbers grow by about 1/128 each (every term as long as that is less than one), the
/// largest distance of f from the polynomial in ln k through three such terms on either side. A jump of f by J shows as about J/2, and that is what it can do to the sum.
/// `open`: for a rest without end, whether the terms before it are negligible (as in `Rest::Open`).
fn smooth(s: Side, n: f64, length: f64, open: Option<bool>, floor: f64, run: &mut Run) -> Result<(f64, f64), Failure> {
    const SIDE: usize = 3;
    let m = (length * STEPS).ceil() as i64;
    let term = |i: i64| (n * (i as f64 / STEPS).exp()).round();
    // (no term twice: Lagrange's formula divides by the distances; n >= 16)
    let mut k = vec![n];
    for i in 1..=2 * SIDE as i64 {
        k.push(term(-i).min(k[k.len() - 1] - 1.0));
    }
    k.reverse();
    for i in 1..=m + SIDE as i64 {
        k.push(term(i).max(k[k.len() - 1] + 1.0));
    }
    run.x.clear();
    run.x.extend(k.iter().map(|k| s.x(*k)));
    run.ask(0.0)?;
    if let Some(i) = run.y.iter().position(|v| !v.is_finite()) {
        let size: f64 = run.y[..i].iter().map(|v| v.abs()).sum();
        if !open.is_some_and(|quiet| quiet || i > K && run.y[i - K..i].iter().all(|v| v.abs() <= TINY * size)) {
            return Err(Failure::Status(Status::NotFinite(run.x[i]), 0));
        }
        run.y[i..].fill(0.0);
    }
    let mut most = 0.0f64;
    for i in SIDE..k.len() - SIDE {
        // Lagrange's formula, DLMF 3.3.2, at ln k[i]
        let at: [f64; 2 * SIDE] = std::array::from_fn(|j| if j < SIDE { i - SIDE + j } else { i + 1 + j - SIDE }).map(|j| ((k[j] - k[i]) / k[i]).ln_1p());
        let mut p = 0.0;
        for j in 0..2 * SIDE {
            let w: f64 = (0..2 * SIDE).filter(|l| *l != j).map(|l| at[l] / (at[l] - at[j])).product();
            p += w * run.y[if j < SIDE { i - SIDE + j } else { i + 1 + j - SIDE }];
        }
        let off = (p - run.y[i]).abs();
        most = if off.is_nan() { f64::INFINITY } else { most.max(off) };
    }
    Ok((most, rounded(s, &k, &run.y, floor)))
}

/// How far the rest of a sum of f at the f64 x_k is from the rest of the sum of f at the exact x_k + d_k, which is the one wanted, and the one that the formula for the rest
/// has. So this is more than the estimate needs; `Terms::off` has what the terms added need. The difference is about the
/// sum of +-d_k f'(x_k), with the signs of the series. The d_k are known (`Side::lost`); where they average out, little is left, and where x_k lies half way between two f64
/// they may go with the signs, and all adds up. So: `k`, `y` are places and values of f; over a group of them the slope is at most `steep`, and the sum at most `steep` times
/// the largest partial sum of +-d_k (Abel's summation, for a slope that is monotone there), or the variation of f times the largest d_k. Of a long group the first `WINDOW`
/// terms stand for all.
///
/// 0 if every x_k is exact, or if the result is below `floor`. Only as far as x is from the end of the series no further than that is from 0: a choice.
fn rounded(s: Side, k: &[f64], y: &[f64], floor: f64) -> f64 {
    let end = k.partition_point(|k| *k * s.step <= s.x(0.0).abs());
    if end < 2 {
        return 0.0;
    }
    let (k, y) = (&k[..end], &y[..end]);
    let unit = s.unit(k[0], k[end - 1]);
    if !unit.is_finite() || unit == 0.0 {
        return 0.0;
    }
    let (mut groups, mut worst, mut i) = (Vec::new(), 0.0, 0);
    while i + 1 < end {
        let from = i;
        let (mut steep, mut varies) = (0.0f64, 0.0);
        while i + 1 < end && (k[i] - k[from] < WINDOW || k[i] < k[from] * GROUP) {
            let rise = (y[i + 1] - y[i]).abs();
            steep = steep.max(rise / (k[i + 1] - k[i]));
            varies += rise;
            i += 1;
        }
        worst += varies * unit / s.step;
        groups.push((k[from].ceil(), k[i] - k[from], steep, varies, y[i] >= y[from]));
    }
    if worst <= floor {
        return 0.0;
    }
    // (all groups that this passes over have less than the floor together)
    let few = floor / groups.len() as f64;
    let (mut sum, mut single) = (0.0f64, 0.0f64);
    for (from, count, steep, varies, rises) in groups {
        if varies * unit / s.step <= few {
            continue;
        }
        let terms = count.ceil().min(WINDOW);
        let (mut partial, mut most, mut largest) = (0.0f64, 0.0f64, 0.0f64);
        for j in 0..terms as u64 {
            let d = s.lost(from + j as f64);
            partial += s.sign(from as u64 + j) * d;
            most = most.max(partial.abs());
            largest = largest.max(d.abs());
        }
        if largest == 0.0 {
            // (these x_k are exact; and `varies` may be infinite)
            continue;
        }
        let by = steep / s.step * (count / terms).max(1.0);
        let bound = varies * (largest / s.step);
        single = single.max((by * most).min(bound));
        sum += (by * partial).clamp(-bound, bound) * if rises { 1.0 } else { -1.0 };
    }
    let sum = sum.abs() + single;
    if sum.is_nan() { f64::INFINITY } else if sum <= floor { 0.0 } else { sum }
}

/// An alternating series converges only if f goes to 0. An estimate of the limit of |f| from three far points, 2^100, 2^316 and 2^1000 steps out: |f| at the last, or, if that is
/// less, the c of the f = c + d/(ln k + g) that goes through all three (SPEC.md, "The limit of f"). `quiet`: the terms added have become negligible; then f counts as 0
/// where it isn't finite.
fn limit(s: Side, quiet: bool, run: &mut Run) -> Result<f64, Failure> {
    let mut bad = 0.0;
    // the second only if f is not finite at the first: x^3 overflows there
    for (far, nearer) in [(1000.0f64, false), (300.0, true)] {
        // (and no x beyond the largest f64)
        let far = far.min((1020.0 - s.step.log2()).floor()).min((((f64::MAX - s.anchor.abs()) / s.step).log2() - 3.0).floor());
        let e = [far / 10.0, far / 10f64.sqrt(), far];
        run.x.clear();
        run.x.extend(e.map(|e| s.anchor + s.dir * s.step * e.exp2()));
        run.ask(f64::NAN)?;
        if quiet && nearer {
            run.y.iter_mut().filter(|y| !y.is_finite()).for_each(|y| *y = 0.0);
        }
        if let Some(i) = run.y.iter().position(|y| !y.is_finite()) {
            bad = run.x[i];
            continue;
        }
        let y = [run.y[0], run.y[1], run.y[2]];
        // reciprocal differences: r = (e_i - e_j)/(y_i - y_j) = -(e_i + g)(e_j + g)/d
        let r = [(e[0] - e[1]) / (y[0] - y[1]), (e[1] - e[2]) / (y[1] - y[2])];
        let c = y[1] + (e[0] - e[2]) / (r[0] - r[1]);
        // (where f is the same at all three c is NaN, and `min` gives the other)
        return Ok(c.abs().min(y[2].abs()));
    }
    Err(Failure::Status(Status::NotFinite(bad), 0))
}

enum Plan {
    Empty,
    Direct(Side, u64),
    Tails(Vec<Side>, f64),
}

fn plan(a: f64, b: f64, step: f64, signs: Signs, max_terms: u64) -> Result<Plan, Status> {
    if a.is_nan() || b.is_nan() || !(step > 0.0 && step.is_finite()) {
        return Err(Status::Invalid);
    }
    if a > b {
        return Ok(Plan::Empty);
    }
    if a == f64::INFINITY || b == f64::NEG_INFINITY {
        return Err(Status::Invalid);
    }
    let side = |anchor: f64, start: f64, dir: f64| Side { anchor, start, dir, step, alternating: signs == Signs::Alternating };
    let most = [a, b].into_iter().filter(|x| x.is_finite()).map(f64::abs).fold(0.0, f64::max);
    // steps that disappear in the rounding of x, or terms beyond the largest f64
    let blurred = |x: f64| x.next_up() - x > step;
    let reach = (max_terms + 64) as f64 * step;
    match (a.is_finite(), b.is_finite()) {
        (true, true) => {
            let q = if (b - a).is_finite() { (b - a) / step } else { (b / 2.0 - a / 2.0) / step * 2.0 };
            // the number of the last term. From 2^53 on neither it nor b - a is known to a unit, and terms would be lost
            let last = q.floor();
            if last > 0.0 && blurred(most) || !(last < COUNT) {
                Err(Status::Spacing)
            } else if last < (max_terms + 64) as f64 {
                Ok(Plan::Direct(side(a, 0.0, 1.0), last as u64 + 1))
            } else {
                Ok(Plan::Tails(vec![side(a, 0.0, 1.0), side(a, last, -1.0)], last + 1.0))
            }
        }
        _ if !(most + reach).is_finite() || blurred(most + reach) => Err(Status::Spacing),
        (true, false) => Ok(Plan::Tails(vec![side(a, 0.0, 1.0)], f64::INFINITY)),
        (false, true) => Ok(Plan::Tails(vec![side(b, 0.0, -1.0)], f64::INFINITY)),
        (false, false) => Ok(Plan::Tails(vec![side(0.0, 0.0, 1.0), side(0.0, -1.0, -1.0)], f64::INFINITY)),
    }
}

struct Found {
    value: f64,
    error: f64,
    status: Status,
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn series<'a>(f: &'a mut Block<'a>, a: f64, b: f64, step: f64, signs: Signs, o: &SumOptions, tables: &mut Tables, cancel: &'a mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    for (x, name) in [(o.atol, "atol"), (o.rtol, "rtol")] {
        if !(x >= 0.0 && x.is_finite()) {
            return Err(Error::Option(name));
        }
    }
    if !(128..=MOST_TERMS).contains(&o.max_terms) {
        return Err(Error::Option("max_terms"));
    }
    let nan = |status, evaluations: u64| Outcome { value: f64::NAN, error: f64::NAN, status, evaluations, level: 0 };
    let plan = match plan(a, b, step, signs, o.max_terms) {
        Ok(p) => p,
        Err(s) => return Ok(nan(s, 0)),
    };
    let mut run = Run { f, cancel, evaluations: 0, x: Vec::new(), y: Vec::new() };
    let found = match plan {
        Plan::Empty => Ok(Found { value: 0.0, error: 0.0, status: Status::Converged }),
        Plan::Direct(side, n) => direct(side, n, o, &mut run),
        Plan::Tails(sides, n) => tails(sides, n, signs, o, tables, &mut run),
    };
    match found {
        Ok(r) => Ok(Outcome { value: r.value + 0.0, error: r.error, status: r.status, evaluations: run.evaluations, level: 0 }),
        Err(Failure::Status(s, _)) => Ok(nan(s, run.evaluations)),
        Err(Failure::Error(e)) => Err(e),
    }
}

/// All terms, one by one.
fn direct(side: Side, n: u64, o: &SumOptions, run: &mut Run) -> Result<Found, Failure> {
    let mut t = Terms::new(side);
    t.to(n, 0, run, false)?;
    let value = t.sum.value();
    // every term is taken to be right to a unit in the last place
    let floor = f64::EPSILON * t.sum.size;
    let error = floor + t.moved.total(floor);
    let status = if error <= o.atol.max(o.rtol * value.abs()) { Status::Converged } else { Status::Roundoff };
    Ok(Found { value, error, status })
}

/// More and more terms one by one, and the formula for the rest.
fn tails(sides: Vec<Side>, count: f64, signs: Signs, o: &SumOptions, tables: &mut Tables, run: &mut Run) -> Result<Found, Failure> {
    let open = count == f64::INFINITY;
    let most = o.max_terms / sides.len() as u64;
    let coefficients = if signs == Signs::Plain { &PLAIN } else { &ALTERNATING };
    let mut terms: Vec<Terms> = sides.into_iter().map(Terms::new).collect();
    let mut n = FIRST.min(most / GROWTH);
    // what the limit of the terms, if it isn't 0, does to an alternating series; it diverges then, whatever the tolerance
    let (mut stray, mut diverges) = (0.0, false);
    let mut before: Option<f64> = None;
    let mut best: Option<Found> = None;
    loop {
        let (mut value, mut size, mut error) = (Sum::default(), 0.0, 0.0);
        let mut moved = Moved::default();
        for t in &mut terms {
            t.to(n, K + 1, run, open)?;
            value.add(t.sum.value());
            size += t.sum.size;
            moved.add(1.0, t.moved);
            if !t.ended {
                let (corner, last) = t.corner(coefficients);
                value.add(t.side.sign(n) * corner);
                error += last;
                moved.add(t.side.sign(n), t.corner_moved(coefficients));
            }
        }
        let mut rests: Vec<Rest> = Vec::new();
        let mut status = Status::Limit;
        if signs == Signs::Plain {
            if open {
                rests.extend(terms.iter().filter(|t| !t.ended).map(|t| Rest::Open(t.side, n as f64, t.quiet())));
            } else {
                rests.push(Rest::Between(terms[0].side, terms[1].side, n as f64, count - 1.0 - 2.0 * n as f64));
            }
        } else if open && before.is_none() {
            for t in terms.iter().filter(|t| !t.ended) {
                let c = limit(t.side, t.quiet(), run)?;
                stray += c;
                diverges |= c > VANISHES * t.last[t.last.len() - K - 1].abs();
            }
        }
        error += stray;
        let mut values = Vec::new();
        for r in &rests {
            let i = integral(*r, run, o, o.atol.max(o.rtol * value.value().abs()).min(f64::MAX), tables)?;
            value.add(i.value);
            size += i.size;
            if i.error > error && i.status != Status::Converged && i.status != Status::AllZero {
                status = i.status;
            }
            error += i.error;
            values.push(i);
        }
        let total = value.value();
        if !total.is_finite() {
            return Err(Failure::Status(Status::NotFinite(terms[0].side.x(n as f64)), 0));
        }
        // rounding: every value of f to a unit in the last place; and numbers below the normal ones
        let floor = f64::EPSILON * size + (4 * n) as f64 * f64::from_bits(1);
        // the rounding of the x_k in the terms added
        let moved = moved.total(floor);
        let goal = o.atol.max(o.rtol * total.abs());
        let last = n >= most;
        if let Some(old) = before {
            error += (total - old).abs() + floor + moved;
            // (what the rounding of the x_k may do in the rest: asked for with the second look only)
            let mut shift = 0.0;
            if error <= goal || last || floor > goal {
                if signs == Signs::Alternating {
                    let mut rough = 0.0;
                    for t in terms.iter().filter(|t| !t.ended) {
                        let length = if open { FAR } else { (count / 2.0 / n as f64).ln() };
                        let (jump, by) = smooth(t.side, n as f64, length, open.then(|| t.quiet()), floor, run)?;
                        rough += jump;
                        shift += by;
                    }
                    error += rough;
                    if error > goal && rough > error / 2.0 {
                        status = Status::Mismatch;
                    }
                }
                for (r, i) in rests.iter().zip(&values) {
                    let (other, off, by) = look(*r, floor, run)?;
                    shift += by;
                    let apart = (other - i.value).abs();
                    // (not a number: nothing was seen, and that is no agreement)
                    let apart = if apart.is_nan() { f64::INFINITY } else { apart };
                    if !(apart <= off + i.error + f64::EPSILON * i.size * 16.0) {
                        error += apart;
                        if error > goal {
                            status = Status::Mismatch;
                        }
                    }
                }
                error += shift;
                if error > goal && shift + moved > error / 2.0 {
                    status = Status::Roundoff;
                }
            }
            let done = error <= goal && !diverges;
            let zero = size == 0.0 && error == floor;
            if zero {
                status = Status::AllZero;
            } else if done {
                status = Status::Converged;
            } else if diverges {
                status = Status::Ends;
            } else if floor > goal && status != Status::Mismatch {
                status = Status::Roundoff;
            }
            // (an earlier result knows nothing of a shift)
            if best.as_ref().is_none_or(|b| error <= b.error || shift > 0.0) || done || zero {
                best = Some(Found { value: total, error, status });
            }
            if done || zero || diverges || last || floor > goal {
                if let Some(b) = best {
                    return Ok(b);
                }
            }
        }
        before = Some(total);
        n = (n * GROWTH).min(most);
    }
}

/// The same for terms given by their logarithms: they are divided by the largest one seen, again and again if a larger one comes.
#[allow(clippy::too_many_arguments)]
pub(crate) fn in_logs(f: &mut dyn FnMut(&[f64], &mut [Log]) -> Result<(), Stop>, a: f64, b: f64, step: f64, signs: Signs, o: &SumOptions, tables: &mut Tables, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<Log>, Error> {
    if o.atol.is_nan() || o.atol == f64::INFINITY {
        return Err(Error::Option("atol"));
    }
    let rtol = o.rtol.exp();
    if !rtol.is_finite() {
        return Err(Error::Option("rtol"));
    }
    let mut top: Option<f64> = None;
    let mut logs = Vec::new();
    let mut evaluations = 0u64;
    // a term may be e^600 times the largest one of the first block: 2^20 of them stay below the largest f64
    const ROOM: f64 = 600.0;
    for _ in 0..TRIES {
        let old = top;
        let mut higher = None;
        // (no estimate is larger than the largest f64: that one is as good as any beyond)
        let atol = top.map_or(0.0, |t| (o.atol - t).exp().min(f64::MAX));
        let options = SumOptions { atol, rtol, ..*o };
        let mut g = |x: &[f64], y: &mut [f64]| {
            logs.clear();
            logs.resize(x.len(), Log { ln_abs: f64::NAN, sign: f64::NAN });
            f(x, &mut logs)?;
            evaluations += x.len() as u64;
            let most = logs.iter().filter(|v| v.sign != 0.0 && v.ln_abs < f64::INFINITY).map(|v| v.ln_abs).fold(f64::NEG_INFINITY, f64::max);
            if most > f64::NEG_INFINITY && top.is_none_or(|t| most > t + ROOM) {
                higher = Some(most);
                return Err(Stop);
            }
            let t = top.unwrap_or(0.0);
            for (v, y) in logs.iter().zip(y) {
                *y = if v.ln_abs == f64::NEG_INFINITY || v.sign == 0.0 { 0.0 } else { v.sign * (v.ln_abs - t).exp() };
            }
            Ok(())
        };
        let r = series(&mut g, a, b, step, signs, &options, tables, &mut || cancel());
        if let (Err(Error::Stopped), Some(t)) = (&r, higher) {
            top = Some(t);
            continue;
        }
        let r = r?;
        let t = old.unwrap_or(0.0);
        let value = if r.value.is_nan() { Log { ln_abs: f64::NAN, sign: f64::NAN } } else { Log { ln_abs: r.value.abs().ln() + t, sign: if r.value == 0.0 { 0.0 } else { r.value.signum() } } };
        let error = r.error.ln() + t;
        return Ok(Outcome { value, error, status: r.status.told(error, o.atol.max(o.rtol + value.ln_abs)), evaluations, level: 0 });
    }
    let nan = Log { ln_abs: f64::NAN, sign: f64::NAN };
    Ok(Outcome { value: nan, error: f64::NAN, status: Status::Ends, evaluations, level: 0 })
}

/// How often `in_logs` starts again with a larger unit: a series whose terms rise by e^600 so often is not one that ends.
const TRIES: usize = 100;

#[cfg(test)]
mod tests {
    use super::*;

    fn terms(f: &mut Block, side: Side, n: u64) -> Terms {
        let mut never = || false;
        let mut g = |x: &[f64], y: &mut [f64]| f(x, y);
        let mut run = Run { f: &mut g, cancel: &mut never, evaluations: 0, x: Vec::new(), y: Vec::new() };
        let mut t = Terms::new(side);
        t.to(5, K + 1, &mut run, false).unwrap_or_else(|_| panic!());
        t.to(n, K + 1, &mut run, false).unwrap_or_else(|_| panic!());
        assert_eq!(run.evaluations, n + K as u64 + 1);
        t
    }

    /// Every coefficient shows: with f = exp(-r k) the first term left out is 14797/95800320 r^9 f(n) (1/1024 r^9 f(n) with signs), a thousandth or less of the last one taken.
    #[test]
    fn corners() {
        let r = 0.25f64;
        let mut f = |x: &[f64], y: &mut [f64]| {
            x.iter().zip(y).for_each(|(x, y)| *y = (-r * x.abs()).exp());
            Ok(())
        };
        let d = 2.0 * (r / 2.0).sinh();
        for dir in [1.0, -1.0] {
            for n in [16, 17] {
                let side = Side { anchor: 0.0, start: 0.0, dir, step: 1.0, alternating: false };
                let at = (-r * n as f64).exp();
                let (c, last) = terms(&mut f, side, n).corner(&PLAIN);
                let want = 1.0 / -(-r).exp_m1() - 1.0 / r;
                let next = 14797.0 / 95800320.0 * r.sinh() * d.powi(8);
                assert!((c / at - want).abs() < 1.1 * next && (c / at - want).abs() > 0.8 * next, "{c} {want} {next}");
                assert!((last / at / (2497.0 / 3628800.0 * r.sinh() * d.powi(6)) - 1.0).abs() < 1e-3);
                let (c, _) = terms(&mut f, Side { alternating: true, ..side }, n).corner(&ALTERNATING);
                let want = 1.0 / (1.0 + (-r).exp());
                let next = r.sinh() * d.powi(8) / 1024.0;
                assert!((c / at - want).abs() < 1.1 * next && (c / at - want).abs() > 0.8 * next, "{c} {want} {next}");
            }
        }
    }

    /// Simpson's rule for the rest agrees with closed forms, for open and closed rests, and says how well.
    #[test]
    fn looks() {
        let mut never = || false;
        let mut f = |x: &[f64], y: &mut [f64]| {
            x.iter().zip(y).for_each(|(x, y)| *y = x.powf(-1.25));
            Ok(())
        };
        let mut run = Run { f: &mut f, cancel: &mut never, evaluations: 0, x: Vec::new(), y: Vec::new() };
        let s = Side { anchor: 1.0, start: 0.0, dir: 1.0, step: 2.0, alternating: false };
        let (n, whole) = (100.0, |x: f64| 4.0 * x.powf(-0.25) / 2.0);
        // (a power beyond the last point: 4 (n 2^33)^(-1/4)/2, exact)
        let (v, e, _) = look(Rest::Open(s, n, false), 0.0, &mut run).unwrap_or_else(|_| panic!());
        assert!((v / whole(201.0) - 1.0).abs() < 1e-4 && e < 2e-3 * v, "{v} {e}");
        let t = Side { start: 1e6, dir: -1.0, ..s };
        let (v, e, _) = look(Rest::Between(s, t, n, 1e6 - 200.0), 0.0, &mut run).unwrap_or_else(|_| panic!());
        let want = whole(201.0) - whole(2.0 * (1e6 - 100.0) + 1.0);
        assert!((v / want - 1.0).abs() < 1e-8 && e < 1e-7 * v, "{v} {want} {e}");
    }

    /// x(k) + lost(k) is a + k step, to the last bit: in whole numbers of 2^-60 for a step of 53 bits.
    #[test]
    fn what_rounding_loses() {
        let whole = |x: f64| (x * 2f64.powi(60)) as i128;
        let step = 0.1;
        let mut some = 0;
        for a in [1.0, -300.7, 1e6 / 3.0] {
            for k in [1u64, 3, 7, 1001, 99_999] {
                let s = Side { anchor: a, start: 0.0, dir: 1.0, step, alternating: false };
                let (x, l) = (s.x(k as f64), s.lost(k as f64));
                assert_eq!(whole(x) + whole(l), whole(a) + k as i128 * whole(step), "{a} {k}");
                some += usize::from(l != 0.0);
            }
        }
        assert!(some > 12);
    }

    /// 0 up to the floor, the three parts together above it, and never NaN: values near the largest f64 can leave infinity less infinity.
    #[test]
    fn what_moved_terms_add() {
        let m = Moved { first: -3.0, spread: 4.0, second: 0.5 };
        assert_eq!([m.total(7.4), m.total(7.5)], [7.5, 0.0]);
        assert_eq!(Moved { first: f64::NAN, ..m }.total(1.0), f64::INFINITY);
        let mut s = m;
        s.add(-1.0, Moved { first: 1.0, spread: 3.0, second: 0.25 });
        assert_eq!(s, Moved { first: -4.0, spread: 5.0, second: 0.75 });
    }

    /// Beyond 2^32 terms, where usize may have 32 bits (there `last` was indexed with a sum that overflowed): a line, all terms moved by e = -0.05 or so.
    #[test]
    fn terms_beyond_32_bits() {
        let side = Side { anchor: 0.0, start: 0.0, dir: 1.0, step: 0.1, alternating: false };
        for next in [(1u64 << 32) - 3, (1 << 32) + 1, (1 << 32) + 4] {
            let last: Vec<f64> = (next - 20..next).map(|k| 3.0 * side.x(k as f64)).collect();
            let t = Terms { next, last, ..Terms::new(side) };
            for k in next - 12..next {
                let (m, e) = (t.off(k), side.lost(k as f64));
                assert!((m.first - 3.0 * e).abs() <= 1e-5 * e.abs() && (m.spread - 3.0 * e.abs()).abs() <= 1e-5 * e.abs() && m.second <= 1e-5 * e.abs(), "{k}: {m:?} {e}");
            }
        }
    }

    /// Neither the integral nor the look is shifted by the rounding of the x at its ends: f = x - a, a = 2^52 + 1, step 1.5, where a shift by 1/2 on half of the rest is
    /// 335,000 of 1.35*10^12. n even and odd: one end or the other is rounded.
    #[test]
    fn ends_that_are_rounded() {
        let a = 4503599627370497.0;
        let mut never = || false;
        let mut f = |x: &[f64], y: &mut [f64]| {
            x.iter().zip(y).for_each(|(x, y)| *y = x - a);
            Ok(())
        };
        let mut run = Run { f: &mut f, cancel: &mut never, evaluations: 0, x: Vec::new(), y: Vec::new() };
        let s = Side { anchor: a, start: 0.0, dir: 1.0, step: 1.5, alternating: false };
        let last = 1343131.0;
        let t = Side { start: last, dir: -1.0, ..s };
        for (s, t, last) in [(s, t, last), (s, Side { start: last - 1.0, ..t }, last - 1.0)] {
            for n in [4096.0, 4097.0] {
                let want = 0.75 * ((last - n) * (last - n) - n * n);
                let rest = Rest::Between(s, t, n, last - 2.0 * n);
                let i = integral(rest, &mut run, &SumOptions::default(), 1e3, &mut Tables::default()).unwrap_or_else(|_| panic!());
                let (v, _, _) = look(rest, 0.0, &mut run).unwrap_or_else(|_| panic!());
                assert!((i.value - want).abs() < 6e4 && (v - want).abs() < 6e4, "{last} {n}: {} {}", i.value - want, v - want);
            }
        }
    }

    /// From 2^52 - 1/2 on, x_k = 2^52 - 1/2 + k step is half way between two f64: with step 1 it is moved down and up in turn, with step 2 always the same way, by 1/2.
    #[test]
    fn what_rounding_does() {
        let k: Vec<f64> = (0..=896).map(|i| 1024.0 * (i as f64 / 128.0).exp()).collect();
        let falls: Vec<f64> = (0..=896).map(|i| 1.0 - i as f64 / 896.0).collect();
        let peak: Vec<f64> = falls.iter().map(|y| 1.0 - (2.0 * y - 1.0).abs()).collect();
        let s = |step: f64, alternating: bool| Side { anchor: 4503599627370495.5, start: 0.0, dir: 1.0, step, alternating };
        // half a unit times the fall of f, in steps, and a tenth of it for the first group, from 1024 to 2048
        for (side, want) in [(s(1.0, true), 0.5), (s(2.0, false), 0.25)] {
            let r = rounded(side, &k, &falls, 1e-12);
            assert!(r > 1.05 * want && r < 1.15 * want, "{r} {want}");
            // up and down again: only the share of the first group is left, a fifth
            let r = rounded(side, &k, &peak, 1e-12);
            assert!(r > 0.15 * want && r < 0.25 * want, "{r} {want}");
            assert_eq!(rounded(side, &k, &falls, 1.0), 0.0);
        }
        for side in [s(1.0, false), s(2.0, true)] {
            let r = rounded(side, &k, &falls, 1e-12);
            assert!(r < 0.01, "{r}");
        }
        assert_eq!(rounded(Side { anchor: 4503599627370496.0, ..s(2.0, false) }, &k, &falls, 0.0), 0.0);
    }

    /// What the rounding does is counted in steps: a, the step and x times a power of 2 leave the same bits, and here nothing is cut off by the bound by the variation.
    #[test]
    fn rounding_is_counted_in_steps() {
        let k: Vec<f64> = (0..=896).map(|i| 1024.0 * (i as f64 / 128.0).exp()).collect();
        let y: Vec<f64> = k.iter().map(|k| 1.0 / k).collect();
        for alternating in [false, true] {
            let r = [0.0625, 1.0, 16.0].map(|c| rounded(Side { anchor: c * 1000000.3, start: 0.0, dir: 1.0, step: c * 0.1, alternating }, &k, &y, 0.0));
            assert!(r[0] > 0.0 && r[0] == r[1] && r[1] == r[2], "{r:?}");
        }
    }

    #[test]
    fn signs() {
        let s = |start: f64, alternating: bool| Side { anchor: 0.0, start, dir: 1.0, step: 1.0, alternating };
        assert_eq!([s(0.0, true).sign(0), s(0.0, true).sign(1), s(-1.0, true).sign(0), s(-1.0, true).sign(1), s(9.0, true).sign(2), s(9.0, false).sign(2)], [1.0, -1.0, -1.0, 1.0, -1.0, 1.0]);
    }
}
