//! The one-pass engine. A window [s, e) is held as a sum over [s, c) and a sum over [c, e), where the centre c is a row of
//! the window; both only ever grow by additions, so nothing that left a window is still in a sum.
use crate::num::{reaches, Dd, Exact, Real, Xd};
use crate::{Error, Infinite, Missing, Options, PairStat, Poll, Stat, CHUNK, MAX_ROWS};
use std::borrow::Cow;
use std::marker::PhantomData;

/// Running counts of the rows by what they hold.
#[derive(Clone, Copy, Default)]
struct Seen {
    finite: usize,
    plus: usize,
    minus: usize,
    missing: usize,
}
impl Seen {
    fn since(self, o: Seen) -> Seen {
        Seen { finite: self.finite - o.finite, plus: self.plus - o.plus, minus: self.minus - o.minus, missing: self.missing - o.missing }
    }
}
/// The finite values without gaps; `seen[i]` counts rows 0..i (None: every row is finite).
struct Columns<'a, const C: usize> {
    v: [Cow<'a, [f64]>; C],
    seen: Option<Vec<Seen>>,
}
impl<'a, const C: usize> Columns<'a, C> {
    fn new(x: [&'a [f64]; C], infinite: Infinite, poll: &mut Poll) -> Result<Self, Error> {
        let n = x.first().map_or(0, |c| c.len());
        let mut whole = true;
        for c in x.iter().flat_map(|c| c.chunks(CHUNK)) {
            poll.work(c.len())?;
            whole &= c.iter().all(|v| v.is_finite());
        }
        if whole {
            return Ok(Columns { v: x.map(Cow::Borrowed), seen: None });
        }
        let mut v = [const { Vec::new() }; C];
        let mut seen = Vec::new();
        seen.try_reserve_exact(n + 1).map_err(|_| Error::Memory)?;
        for d in &mut v {
            d.try_reserve_exact(n).map_err(|_| Error::Memory)?;
        }
        let mut at = Seen::default();
        seen.push(at);
        for i in 0..n {
            poll.work(1)?;
            let row = x.map(|c| c[i]);
            if row.iter().all(|a| a.is_finite()) {
                at.finite += 1;
                for (d, a) in v.iter_mut().zip(row) {
                    d.push(a);
                }
            } else if row.iter().any(|a| a.is_nan()) || infinite == Infinite::AsMissing {
                at.missing += 1;
            } else if row.contains(&f64::INFINITY) {
                at.plus += 1;
            } else {
                at.minus += 1;
            }
            seen.push(at);
        }
        Ok(Columns { v: v.map(Cow::Owned), seen: Some(seen) })
    }
    /// The window's counts and its range in the columns without gaps
    #[inline(always)]
    fn window(&self, s: usize, e: usize) -> (Seen, usize, usize) {
        match &self.seen {
            None => (Seen { finite: e - s, ..Seen::default() }, s, e),
            Some(t) => (t[e].since(t[s]), t[s].finite, t[e].finite),
        }
    }
}

/// All finite, and 0 or within 2^-lo ..= 2^hi in size: then no intermediate result leaves the range of f64.
pub(crate) fn within(x: &[f64], lo: i32, hi: i32, poll: &mut Poll) -> Result<bool, Error> {
    let (lo, hi) = (2f64.powi(-lo), 2f64.powi(hi));
    for c in x.chunks(CHUNK) {
        poll.work(c.len())?;
        if !c.iter().all(|v| *v == 0.0 || (lo <= v.abs() && v.abs() <= hi)) {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Whether every sum of up to `rows` of the values is exact in an `Acc`: they are multiples of the last place of the smallest
/// one, and so many of the largest are below 2^102 of that. (SPEC.md, "Cancelling")
fn narrow(x: &[f64], rows: usize, poll: &mut Poll) -> Result<bool, Error> {
    let (mut least, mut most) = (f64::INFINITY, 0.0f64);
    for c in x.chunks(CHUNK) {
        poll.work(c.len())?;
        for v in c {
            let v = v.abs();
            most = most.max(v);
            least = if v > 0.0 && v < least { v } else { least };
        }
    }
    Ok(most * rows as f64 <= least * 2f64.powi(49))
}

/// The largest finite |x|
pub(crate) fn largest(x: &[f64], poll: &mut Poll) -> Result<f64, Error> {
    let mut m = 0.0f64;
    for c in x.chunks(CHUNK) {
        poll.work(c.len())?;
        m = c.iter().filter(|v| v.is_finite()).fold(m, |m, v| m.max(v.abs()));
    }
    Ok(m)
}
/// size * c * 1.02 u^2
pub(crate) fn error(size: Xd, c: f64) -> Xd {
    size.mul(Xd::of(c * 1.02 * 2f64.powi(-106)))
}
/// Whether an error of this size can hide that a result overflows
pub(crate) fn matters(err: Xd) -> bool {
    reaches(err, 970)
}
/// v is a computed value with this error: 'yes' if it is certain whether the exact one overflows, and with which sign
pub(crate) fn certain(v: Xd, err: Xd) -> bool {
    let v = if v.positive() { v } else { v.neg() };
    reaches(v.sub(err), 1024) || !v.add(err).sub(Xd::of(f64::MAX)).positive()
}
/// The exact sum of a[i] b[i], rounded once
pub(crate) fn exact_sum(terms: impl Iterator<Item = (f64, f64)>, poll: &mut Poll) -> Result<f64, Error> {
    let mut s = Exact::new();
    for (i, (a, b)) in terms.enumerate() {
        poll.work(1)?;
        s.add(a, b);
        if i % CHUNK == CHUNK - 1 {
            s.tidy();
        }
    }
    Ok(s.round(1, 1))
}
/// Exact sums over the rows from .. to: of x y, x and y, or of x alone. Integers, so a row can be taken out again without a trace.
struct Rolled {
    xy: Exact,
    x: Exact,
    y: Exact,
    from: usize,
    to: usize,
}
/// What computing a result from the sums counts as work
const EVALUATE: usize = 64;
impl Rolled {
    fn new() -> Rolled {
        Rolled { xy: Exact::new(), x: Exact::new(), y: Exact::new(), from: 0, to: 0 }
    }
    /// Moves to the rows a..b, or starts again there if that is less work: with monotone windows at most 2 n steps in all
    fn go(&mut self, x: &[f64], y: Option<&[f64]>, a: usize, b: usize, poll: &mut Poll) -> Result<(), Error> {
        if a.abs_diff(self.from) + b.abs_diff(self.to) > b - a {
            *self = Rolled { from: a, to: a, ..Rolled::new() };
        }
        let (from, to) = (self.from, self.to);
        for (rows, sign) in [(to..b, 1.0), (a..from, 1.0), (from..a, -1.0), (b..to, -1.0)] {
            let mut i = rows.start;
            while i < rows.end {
                let next = (i + CHUNK).min(rows.end);
                poll.work(next - i)?;
                for j in i..next {
                    let v = sign * x[j];
                    match y {
                        None => self.x.add(v, 1.0),
                        Some(y) => {
                            let unit = f64::from_bits(1);
                            self.xy.add(v, y[j]);
                            self.x.add(v, unit);
                            self.y.add(sign * y[j], unit);
                        }
                    }
                }
                self.tidy(y.is_some());
                i = next;
            }
        }
        (self.from, self.to) = (a, b);
        poll.work(EVALUATE)
    }
    fn tidy(&mut self, pair: bool) {
        self.x.tidy();
        if pair {
            self.xy.tidy();
            self.y.tidy();
        }
    }
    fn sum(&mut self, x: &[f64], a: usize, b: usize, poll: &mut Poll) -> Result<f64, Error> {
        self.go(x, None, a, b, poll)?;
        Ok(self.x.clone().round(1, 1) + 0.0)
    }
    fn mean(&mut self, x: &[f64], a: usize, b: usize, poll: &mut Poll) -> Result<f64, Error> {
        self.go(x, None, a, b, poll)?;
        let (x, n) = (self.x.clone(), b - a);
        Ok(if n <= MAX_ROWS { x.round(n, 1) } else { x.total::<Xd>().div_f64(n as f64).to_f64() } + 0.0)
    }
    fn cov(&mut self, x: &[f64], y: &[f64], ddof: usize, a: usize, b: usize, poll: &mut Poll) -> Result<f64, Error> {
        let n = b - a;
        if n > MAX_ROWS {
            return Err(Error::TooLong);
        }
        self.go(x, Some(y), a, b, poll)?;
        // (+ 0.0: a covariance of 0 is not -0)
        Ok(Exact::second(n, self.xy.clone(), self.x.clone(), self.y.clone()).round(n, n - ddof) + 0.0)
    }
}

/// K power sums over a set of rows, all taken about the values in row c
trait Kernel<const K: usize> {
    type R: Real;
    fn term(&self, i: usize, c: usize) -> [Self::R; K];
    /// Of n >= 1 rows, and at least the number the statistic needs
    fn value(&self, s: [Self::R; K], n: usize) -> f64;
    /// Whether a finite value has to be settled too
    #[inline(always)]
    fn risky(&self) -> bool {
        false
    }
    /// Whether rounding errors may be seen in the value: then it is computed in integers
    #[inline(always)]
    fn unsure(&self, _s: &[Self::R; K], _n: usize) -> bool {
        false
    }
    #[cold]
    fn exactly(&self, v: f64, _a: usize, _b: usize, _exact: &mut Rolled, _poll: &mut Poll) -> Result<f64, Error> {
        Ok(v)
    }
    /// v = value(s, b - a) of the rows a..b, corrected if rounding errors may have made or hidden an infinity
    #[cold]
    fn settle(&self, v: f64, _s: [Self::R; K], _a: usize, _b: usize, _exact: &mut Rolled, _poll: &mut Poll) -> Result<f64, Error> {
        Ok(v)
    }
}
type Sums<R, const K: usize> = [<R as Real>::Acc; K];
#[inline(always)]
fn push<R: Real, const K: usize>(mut a: Sums<R, K>, x: [R; K]) -> Sums<R, K> {
    for (a, x) in a.iter_mut().zip(x) {
        *a = R::push(*a, x);
    }
    a
}
#[inline(always)]
fn tidy<R: Real, const K: usize>(a: Sums<R, K>) -> Sums<R, K> {
    a.map(R::tidy)
}
fn count<R: Real>(n: usize) -> R {
    // (n < 2^53: there is a Vec of that length)
    R::of(n as f64)
}
/// x / (n^k (n - ddof)) for n > ddof and k = 1, 2
#[inline(always)]
fn over<R: Real>(x: R, n: usize, k: u32, ddof: usize) -> R {
    if n < 1 << 17 {
        // (a divisor below 2^51)
        let d = n as f64 * (n - ddof) as f64;
        return x.div_f64(if k == 2 { d * n as f64 } else { d });
    }
    let d = count::<R>(n - ddof).mul(count(n));
    x.div(if k == 2 { d.mul(count(n)) } else { d })
}
/// n * ab - a * b
#[inline(always)]
fn second<R: Real>(n: R, ab: R, a: R, b: R) -> R {
    n.mul(ab).sub(a.mul(b))
}

/// Sum or mean. K = 2 where sums of the column may be inexact: the second is the sum of |x|, which bounds the window's error
struct Total<'a, R, const K: usize> {
    x: &'a [f64],
    mean: bool,
    /// max |x|, if it is large
    size: Xd,
    /// Whether the errors of the longest window there can be may hide an overflow: from about 1.9e7 rows on
    risky: bool,
    r: PhantomData<R>,
}
/// A bound for the error of a sum of n values, none above `size`
fn sum_error(size: Xd, n: usize) -> Xd {
    let n = n as f64;
    error(size, n * (12.0 * n + 21.0))
}
impl<'a, R, const K: usize> Total<'a, R, K> {
    /// size: max |x| or 0 if it can't matter; n: the number of values in all
    fn new(x: &'a [f64], mean: bool, size: f64, n: usize) -> Self {
        let size = Xd::of(size);
        Total { x, mean, size, risky: !mean && matters(sum_error(size, n)), r: PhantomData }
    }
}
impl<R: Real, const K: usize> Kernel<K> for Total<'_, R, K> {
    type R = R;
    #[inline(always)]
    fn term(&self, i: usize, _: usize) -> [R; K] {
        let x = self.x[i];
        std::array::from_fn(|k| R::of(if k == 0 { x } else { x.abs() }))
    }
    #[inline(always)]
    fn value(&self, s: [R; K], n: usize) -> f64 {
        if self.mean { s[0].div_f64(n as f64) } else { s[0] }.to_f64()
    }
    /// The error is 12 n + 24 units of the sum of |x|, or of the mean of |x|
    #[inline(always)]
    fn unsure(&self, s: &[R; K], n: usize) -> bool {
        let [sum, .., size] = s.as_slice() else { return false };
        let (n, over) = (n as f64, |v: R, n: f64| if self.mean { v.div_f64(n) } else { v });
        !over(*sum, n).settled(over(size.mul(R::of((12.0 * n + 24.0) * 1.02 * 2f64.powi(-106))), n))
    }
    fn exactly(&self, _: f64, a: usize, b: usize, exact: &mut Rolled, poll: &mut Poll) -> Result<f64, Error> {
        if self.mean { exact.mean(self.x, a, b, poll) } else { exact.sum(self.x, a, b, poll) }
    }
    #[inline(always)]
    fn risky(&self) -> bool {
        self.risky
    }
    fn settle(&self, v: f64, s: [R; K], a: usize, b: usize, exact: &mut Rolled, poll: &mut Poll) -> Result<f64, Error> {
        if self.mean || certain(s[0].wide(), sum_error(self.size, b - a)) {
            return Ok(v);
        }
        exact.sum(self.x, a, b, poll)
    }
}

struct Spread<'a, R> {
    x: &'a [f64],
    stat: Stat,
    r: PhantomData<R>,
}
impl<R: Real> Kernel<2> for Spread<'_, R> {
    type R = R;
    #[inline(always)]
    fn term(&self, i: usize, c: usize) -> [R; 2] {
        let d = R::diff(self.x[i], self.x[c]);
        [d, d.mul(d)]
    }
    #[inline(always)]
    fn value(&self, [a, b]: [R; 2], n: usize) -> f64 {
        let v = second(count(n), b, a, a);
        match self.stat {
            Stat::Var { ddof } => over(v, n, 1, ddof),
            Stat::Std { ddof } => over(v, n, 1, ddof).sqrt(),
            Stat::Sem { ddof } => over(v, n, 2, ddof).sqrt(),
            _ => R::ZERO,
        }
        .to_f64()
    }
}

/// K = 3: skewness, K = 4: kurtosis
struct Shape<'a, R, const K: usize> {
    x: &'a [f64],
    unbiased: bool,
    r: PhantomData<R>,
}
impl<R: Real, const K: usize> Kernel<K> for Shape<'_, R, K> {
    type R = R;
    #[inline(always)]
    fn term(&self, i: usize, c: usize) -> [R; K] {
        let d = R::diff(self.x[i], self.x[c]);
        let d2 = d.mul(d);
        std::array::from_fn(|k| match k {
            0 => d,
            1 => d2,
            2 => d2.mul(d),
            _ => d2.mul(d2),
        })
    }
    fn value(&self, s: [R; K], rows: usize) -> f64 {
        let at = |k: usize| s.get(k).copied().unwrap_or(R::ZERO);
        let (a, b, c) = (at(0), at(1), at(2));
        let f = rows as f64;
        let small = |k: usize| R::of(k as f64);
        let (n, n2, n3): (R, R, R) = if rows < 1 << 17 {
            (R::of(f), R::of(f * f), R::of(f * f * f))
        } else {
            (R::of(f), R::of(f).mul(R::of(f)), R::of(f).mul(R::of(f)).mul(R::of(f)))
        };
        let aa = a.mul(a);
        let v2 = n.mul(b).sub(aa); // n^2 m2
        if v2.is_zero() {
            return f64::NAN;
        }
        let twice = v2.add(v2);
        if K == 3 {
            // n^3 m3 = n^2 c - a (3 v2 + a^2)
            let v3 = n2.mul(c).sub(a.mul(small(3).mul(v2).add(aa)));
            let g = v3.div(v2.mul(v2.sqrt()));
            if self.unbiased {
                g.mul(n.mul(small(rows - 1)).sqrt()).div_f64((rows - 2) as f64)
            } else {
                g
            }
            .to_f64()
        } else {
            // n^4 m4 = n^3 d - a (4 n^2 c - a (6 v2 + 3 a^2))
            let inner = small(4).mul(n2.mul(c)).sub(a.mul(small(3).mul(twice.add(aa))));
            let v4 = n3.mul(at(3)).sub(a.mul(inner));
            let g = v4.div(v2.mul(v2)); // m4 / m2^2
            if self.unbiased {
                let t = small(rows + 1).mul(g).sub(small(3 * (rows - 1)));
                t.mul(small(rows - 1)).div(small(rows - 2).mul(small(rows - 3)))
            } else {
                g.sub(small(3))
            }
            .to_f64()
        }
    }
}

/// Correlation (K = 5) or covariance (K = 3, or 5 if it is risky: the sums of squares bound the window's error)
struct Joint<'a, R, const K: usize, const CORR: bool> {
    x: &'a [f64],
    y: &'a [f64],
    ddof: usize,
    r: PhantomData<R>,
}
impl<R: Real, const K: usize, const CORR: bool> Kernel<K> for Joint<'_, R, K, CORR> {
    type R = R;
    #[inline(always)]
    fn term(&self, i: usize, c: usize) -> [R; K] {
        let a = R::diff(self.x[i], self.x[c]);
        let b = R::diff(self.y[i], self.y[c]);
        std::array::from_fn(|k| match k {
            0 => a,
            1 => b,
            2 => a.mul(b),
            3 => a.mul(a),
            _ => b.mul(b),
        })
    }
    #[inline(always)]
    fn value(&self, s: [R; K], rows: usize) -> f64 {
        let at = |k: usize| s.get(k).copied().unwrap_or(R::ZERO);
        let (a, b, n) = (at(0), at(1), count(rows));
        let xy = second(n, at(2), a, b);
        if !CORR {
            return over(xy, rows, 1, self.ddof).to_f64();
        }
        let (xx, yy) = (second(n, at(3), a, a), second(n, at(4), b, b));
        if xx.is_zero() || yy.is_zero() {
            return f64::NAN;
        }
        xy.div(xx.sqrt()).div(yy.sqrt()).to_f64().clamp(-1.0, 1.0)
    }
    #[inline(always)]
    fn risky(&self) -> bool {
        !CORR && K == 5
    }
    fn settle(&self, v: f64, s: [R; K], a: usize, b: usize, exact: &mut Rolled, poll: &mut Poll) -> Result<f64, Error> {
        if CORR {
            return Ok(v); // (a correlation is finite, or NaN because a variance is exactly 0)
        }
        let at = |k: usize| s.get(k).copied().unwrap_or(R::ZERO);
        let (rows, n) = (b - a, (b - a) as f64);
        let cov = over(second(count(rows), at(2), at(0), at(1)), rows, 1, self.ddof);
        // C u^2 sqrt(Var x Var y); for K = 3 the error is below 2^970, less than the distance from 2^1024 to the overflow limit
        let err = if K == 5 {
            let var = |sum: R, squares: R| over(second(count(rows), squares, sum, sum), rows, 1, self.ddof).wide();
            error(var(at(0), at(3)).mul(var(at(1), at(4))).sqrt(), (36.0 * n + 119.0) * n)
        } else {
            Xd::ZERO
        };
        if certain(cov.wide(), err) {
            return Ok(v);
        }
        exact.cov(self.x, self.y, self.ddof, a, b, poll)
    }
}

/// What the rules on missing values and infinities say about a window before anything is computed
enum Plan {
    Known(f64),
    Compute,
}

struct Job<'a, 'b, const C: usize> {
    cols: &'a Columns<'a, C>,
    start: &'a [usize],
    end: &'a [usize],
    poll: Poll<'b>,
}
impl<const C: usize> Job<'_, '_, C> {
    fn run<const K: usize, F: Kernel<K>>(mut self, k: F, plan: impl Fn(Seen, usize) -> Plan) -> Result<Vec<f64>, Error> {
        let mut out = Vec::new();
        out.try_reserve_exact(self.start.len()).map_err(|_| Error::Memory)?;
        // before[j] sums the j rows in front of the centre c, after sums c .. to
        let mut before: Vec<Sums<F::R, K>> = Vec::new();
        let (mut c, mut to, mut after) = (0usize, 0usize, [F::R::NONE; K]);
        let mut exact = Rolled::new();
        for (&s, &e) in self.start.iter().zip(self.end) {
            self.poll.work(1)?;
            let (seen, a, b) = self.cols.window(s.min(e), e);
            if let Plan::Known(v) = plan(seen, e - s.min(e)) {
                out.push(v);
                continue;
            }
            if a >= b {
                out.push(f64::NAN); // (not reached: every plan answers for no finite values)
                continue;
            }
            if to == 0 || a > c || b < to {
                // A new centre: the window's last row. With monotone bounds each row is in front of a centre once at most.
                c = b - 1;
                to = b;
                before.clear();
                before.try_reserve(b - a).map_err(|_| Error::Memory)?;
                before.push([F::R::NONE; K]);
                after = push([F::R::NONE; K], k.term(c, c));
            }
            let mut have = before.len() - 1;
            let mut sum = before.last().copied().unwrap_or([F::R::NONE; K]);
            if have < c - a {
                before.try_reserve(c - a - have).map_err(|_| Error::Memory)?;
                while have < c - a {
                    let next = (have + CHUNK).min(c - a);
                    self.poll.work(next - have)?;
                    for j in have..next {
                        sum = push(sum, k.term(c - 1 - j, c));
                        if j % 8 == 7 {
                            sum = tidy::<F::R, K>(sum);
                        }
                        before.push(sum);
                    }
                    have = next;
                }
            }
            while to < b {
                let next = (to + CHUNK).min(b);
                self.poll.work(next - to)?;
                for i in to..next {
                    after = push(after, k.term(i, c));
                    if i % 8 == 7 {
                        after = tidy::<F::R, K>(after);
                    }
                }
                to = next;
            }
            let front = before[c - a];
            let sums = std::array::from_fn(|j| F::R::total(front[j], after[j]));
            let v = k.value(sums, b - a);
            out.push(if k.unsure(&sums, b - a) {
                k.exactly(v, a, b, &mut exact, &mut self.poll)?
            } else if F::R::TAME || v.is_finite() && !k.risky() {
                v
            } else {
                k.settle(v, sums, a, b, &mut exact, &mut self.poll)?
            });
        }
        Ok(out)
    }
}

fn check(n: usize, start: &[usize], end: &[usize]) -> Result<(), Error> {
    if start.len() != end.len() {
        return Err(Error::Length);
    }
    match end.iter().position(|&e| e > n) {
        Some(row) => Err(Error::Bounds { row }),
        None => Ok(()),
    }
}

/// The statistic of x[start[k]..end[k]] for every k. Monotone bounds cost O(n + rows) in all; others are as accurate, and
/// cost up to the window's length for each row that steps back.
pub fn rolling(x: &[f64], start: &[usize], end: &[usize], stat: Stat, opts: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    check(x.len(), start, end)?;
    // (the passes that read the input once are not counted as work)
    let mut poll = Poll::new(&mut *cancel, u64::MAX);
    // (pandas counts an infinity, although its other statistics skip it)
    let infinite = if stat == Stat::Count { Infinite::Propagate } else { opts.infinite };
    let cols = Columns::new([x], infinite, &mut poll)?;
    let [v] = &cols.v;
    let o = *opts;
    // Fewer values than this give NaN
    let need = match stat {
        Stat::Count | Stat::Sum => 0,
        Stat::Mean => 1,
        Stat::Var { ddof } | Stat::Std { ddof } | Stat::Sem { ddof } => ddof.saturating_add(1),
        Stat::Skew { unbiased } => 1 + 2 * unbiased as usize,
        Stat::Kurt { unbiased } => 1 + 3 * unbiased as usize,
    };
    let single = o.single_is_zero && matches!(stat, Stat::Var { ddof: 1 } | Stat::Std { ddof: 1 } | Stat::Sem { ddof: 1 });
    let plan = move |w: Seen, rows: usize| {
        let n = w.finite + w.plus + w.minus;
        if rows < o.min_rows {
            return Plan::Known(f64::NAN);
        }
        if stat == Stat::Count {
            return Plan::Known(if rows < o.min_periods { f64::NAN } else { n as f64 });
        }
        if n < o.min_periods || (w.missing > 0 && o.missing == Missing::Propagate) {
            return Plan::Known(f64::NAN);
        }
        if w.plus + w.minus > 0 {
            return Plan::Known(match stat {
                Stat::Sum | Stat::Mean if w.minus == 0 => f64::INFINITY,
                Stat::Sum | Stat::Mean if w.plus == 0 => f64::NEG_INFINITY,
                _ => f64::NAN,
            });
        }
        if n == 1 && single {
            return Plan::Known(0.0);
        }
        if n < need {
            return Plan::Known(f64::NAN);
        }
        if n == 0 {
            return Plan::Known(0.0); // (the empty sum)
        }
        Plan::Compute
    };
    let (lo, hi) = match stat {
        Stat::Count | Stat::Sum | Stat::Mean => (900, 980),
        Stat::Var { .. } | Stat::Std { .. } | Stat::Sem { .. } => (400, 400),
        Stat::Skew { .. } | Stat::Kurt { .. } => (180, 180),
    };
    let plain = within(v, lo, hi, &mut poll)?;
    let rows = start.iter().zip(end).map(|(s, e)| e.saturating_sub(*s)).max().unwrap_or(0);
    let exact = plain && matches!(stat, Stat::Sum | Stat::Mean) && narrow(v, rows, &mut poll)?;
    let size = if !plain && stat == Stat::Sum { largest(v, &mut poll)? } else { 0.0 };
    let job = Job { cols: &cols, start, end, poll: Poll::new(cancel, o.max_work) };
    macro_rules! go {
        ($r:ty) => {
            match stat {
                Stat::Count | Stat::Sum | Stat::Mean if exact => job.run(Total::<$r, 1>::new(v, stat == Stat::Mean, size, v.len()), plan),
                Stat::Count | Stat::Sum | Stat::Mean => job.run(Total::<$r, 2>::new(v, stat == Stat::Mean, size, v.len()), plan),
                Stat::Var { .. } | Stat::Std { .. } | Stat::Sem { .. } => job.run(Spread::<$r> { x: v, stat, r: PhantomData }, plan),
                Stat::Skew { unbiased } => job.run(Shape::<$r, 3> { x: v, unbiased, r: PhantomData }, plan),
                Stat::Kurt { unbiased } => job.run(Shape::<$r, 4> { x: v, unbiased, r: PhantomData }, plan),
            }
        };
    }
    if plain {
        go!(Dd)
    } else {
        go!(Xd)
    }
}

/// The same for two columns: a row counts when neither value is missing.
pub fn rolling_pair(x: &[f64], y: &[f64], start: &[usize], end: &[usize], stat: PairStat, opts: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    if x.len() != y.len() {
        return Err(Error::Length);
    }
    check(x.len(), start, end)?;
    let mut poll = Poll::new(&mut *cancel, u64::MAX);
    let cols = Columns::new([x, y], opts.infinite, &mut poll)?;
    let [v, w] = &cols.v;
    let o = *opts;
    let (need, ddof) = match stat {
        PairStat::Cov { ddof } => (ddof.saturating_add(1), ddof),
        PairStat::Corr => (1, 0),
    };
    let single = o.single_is_zero && stat == PairStat::Cov { ddof: 1 };
    let plan = move |w: Seen, rows: usize| {
        let n = w.finite + w.plus + w.minus;
        if rows < o.min_rows || n < o.min_periods || (w.missing > 0 && o.missing == Missing::Propagate) || w.plus + w.minus > 0 {
            Plan::Known(f64::NAN)
        } else if n == 1 && single {
            Plan::Known(0.0)
        } else if n < need {
            Plan::Known(f64::NAN)
        } else {
            Plan::Compute
        }
    };
    let plain = within(v, 400, 400, &mut poll)? && within(w, 400, 400, &mut poll)?;
    let mut risky = false;
    if let (false, PairStat::Cov { .. }) = (plain, stat) {
        let size = Xd::of(largest(v, &mut poll)?).mul(Xd::of(largest(w, &mut poll)?));
        // (for the longest window there can be)
        let n = v.len() as f64;
        risky = matters(error(size, (36.0 * n + 119.0) * n * n));
    }
    let job = Job { cols: &cols, start, end, poll: Poll::new(cancel, o.max_work) };
    macro_rules! go {
        ($r:ty, $k:literal, $corr:literal) => {
            job.run(Joint::<$r, $k, $corr> { x: v, y: w, ddof, r: PhantomData }, plan)
        };
    }
    match (plain, stat) {
        (true, PairStat::Cov { .. }) => go!(Dd, 3, false),
        (true, PairStat::Corr) => go!(Dd, 5, true),
        (false, PairStat::Cov { .. }) if risky => go!(Xd, 5, false),
        (false, PairStat::Cov { .. }) => go!(Xd, 3, false),
        (false, PairStat::Corr) => go!(Xd, 5, true),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A sum over so many rows that its errors can hide an overflow needs gigabytes (examples/long_sum.rs), so its parts are tested
    #[test]
    fn long_sums_are_asked_about() {
        let total = |mean, size, n| Total::<Xd, 2>::new(&[], mean, size, n);
        assert!(total(false, f64::MAX, 20_000_000).risky() && !total(false, f64::MAX, 19_000_000).risky());
        assert!(!total(true, f64::MAX, 1 << 40).risky() && !total(false, 1e290, 1 << 28).risky());
        // the case of long_sum.rs: the computed sum is the largest f64, the exact one 2^1024 - 2^970
        let max = Xd::of(f64::MAX);
        assert!(!certain(max, sum_error(max, 402_653_205)) && certain(max, Xd::ZERO));
        // 12 n + 21 units of n max |x|, by hand for n = 2^20
        let (e, n) = (sum_error(Xd::of(1.0), 1 << 20).to_f64(), 1048576.0);
        assert!(e >= n * (12.0 * n + 21.0) * 2f64.powi(-106) && e < n * 12.5 * n * 2f64.powi(-106));
    }
    #[test]
    fn certainty() {
        let max = Xd::of(f64::MAX);
        let p = |k: i32| Xd::of(2f64.powi(k));
        let top = max.add(p(970)).add(p(970));
        for flip in [false, true] {
            let sure = |v: Xd, err| certain(if flip { v.neg() } else { v }, err);
            assert!(sure(top, Xd::ZERO) && sure(top.add(p(960)), p(959)) && !sure(top.add(p(960)), p(961)));
            assert!(sure(max.sub(p(971)), p(970)) && !sure(max, p(940)) && !sure(max.add(p(960)), Xd::ZERO) && !sure(top.sub(p(960)), Xd::ZERO));
        }
        assert!(certain(Xd::ZERO, p(1000)) && !certain(Xd::ZERO, top));
    }
    /// Digits that aren't carried would overflow after some 2^29 steps, too many for a test
    #[test]
    fn exact_sums_are_carried() {
        let x: Vec<f64> = (0..10_000).map(|i| if i % 3 == 0 { -0.1 } else { 1.1 * i as f64 }).collect();
        let never = &mut || false;
        let mut poll = Poll::new(never, u64::MAX);
        for y in [None, Some(&x[..])] {
            let mut r = Rolled::new();
            for (a, b) in [(0, 9000), (100, 10_000), (50, 9990)] {
                r.go(&x, y, a, b, &mut poll).unwrap();
                assert!(r.x.is_tidy() && r.y.is_tidy() && r.xy.is_tidy());
            }
        }
    }
}
