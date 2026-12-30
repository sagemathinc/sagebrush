//! Moving median, median absolute deviation, mean and standard deviation.

use crate::dd::{ldexp, midpoint, norm3, two_sum};
use crate::{empty, sort_by, Cancel, Error, NanFlag};

/// A window around each element.  Without sample points the lengths are integers.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Window {
    /// `k` elements centered on the element; for even k, on it and the previous one.  With sample points t: the
    /// interval [t_i - k/2, t_i + k/2).
    Length(f64),
    /// `b` elements before the element and `f` after it.  With sample points: [t_i - b, t_i + f].
    Around(f64, f64),
}

/// What stands beyond the ends of the data.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub enum Endpoints {
    /// Nothing: the window is cut there.
    #[default]
    Shrink,
    /// Windows that pass an end give no output.
    Discard,
    /// NaN.
    Fill,
    /// This value.
    Value(f64),
}

/// The elements lo..hi of a window, and how many of its places lie before and after the data.
#[derive(Clone, Copy)]
pub(crate) struct Span {
    lo: usize,
    hi: usize,
    outside: u64,
}

const LONGEST: f64 = 9007199254740992.0;

pub(crate) fn check_samples(t: &[f64], n: usize) -> Result<(), Error> {
    if t.len() != n {
        return Err(Error::Shape("there must be one sample point for each element"));
    }
    if t.iter().any(|v| !v.is_finite()) || t.windows(2).any(|p| p[0] >= p[1]) {
        return Err(Error::Argument("the sample points must be finite and strictly increasing"));
    }
    Ok(())
}

pub(crate) fn spans(n: usize, window: Window, samples: Option<&[f64]>) -> Result<Vec<Span>, Error> {
    let bad = Error::Argument("the window must be a positive length or two nonnegative ones");
    let (b, f, open) = match window {
        Window::Length(k) if k > 0.0 && k.is_finite() => (k / 2.0, k / 2.0, true),
        Window::Around(b, f) if b >= 0.0 && f >= 0.0 && b.is_finite() && f.is_finite() => (b, f, false),
        _ => return Err(bad),
    };
    let mut out = empty(n, 1, "too many elements")?;
    if let Some(t) = samples {
        check_samples(t, n)?;
        let (mut lo, mut hi) = (0, 0);
        for i in 0..n {
            while t[i] - t[lo] > b {
                lo += 1;
            }
            hi = hi.max(i + 1);
            while hi < n && (t[hi] - t[i] < f || !open && t[hi] - t[i] <= f) {
                hi += 1;
            }
            out.push(Span { lo, hi, outside: 0 });
        }
        return Ok(out);
    }
    let (b, f) = match window {
        Window::Length(k) => {
            // (k odd: (k - 1)/2 on both sides; k even: k/2 before and k/2 - 1 after)
            let h = (k / 2.0).floor();
            (h, if k % 2.0 == 0.0 { h - 1.0 } else { h })
        }
        Window::Around(b, f) => (b, f),
    };
    let whole = |v: f64| v.fract() == 0.0 && v <= LONGEST;
    if !whole(b) || !whole(f) || matches!(window, Window::Length(k) if k.fract() != 0.0) {
        return Err(Error::Argument("without sample points the window lengths must be integers up to 2^53"));
    }
    let (b, f) = (b as u64, f as u64);
    for i in 0..n {
        let (before, after) = (i as u64, (n - 1 - i) as u64);
        out.push(Span {
            lo: i - before.min(b) as usize,
            hi: i + after.min(f) as usize + 1,
            outside: b.saturating_sub(before) + f.saturating_sub(after),
        });
    }
    Ok(out)
}

/// A multiset of values with access by rank.
trait Ranked {
    fn len(&self) -> u64;
    /// The k-th smallest value, k < len.
    fn at(&self, k: u64) -> f64;
    /// How many values are at most v.
    fn at_most(&self, v: f64) -> u64;
}

/// A sorted array: quick for short windows.
struct Short {
    v: Vec<f64>,
}

impl Ranked for Short {
    fn len(&self) -> u64 {
        self.v.len() as u64
    }
    fn at(&self, k: u64) -> f64 {
        self.v[k as usize]
    }
    fn at_most(&self, v: f64) -> u64 {
        self.v.partition_point(|&a| a <= v) as u64
    }
}

/// A Fenwick tree of counts over the ranks of all the data (P. M. Fenwick, 1994).
struct Tree {
    values: Vec<f64>,
    tree: Vec<u64>,
    len: u64,
}

impl Tree {
    fn change(&mut self, rank: usize, by: u64, add: bool) {
        let mut i = rank + 1;
        while i < self.tree.len() {
            self.tree[i] = if add { self.tree[i] + by } else { self.tree[i] - by };
            i += i & i.wrapping_neg();
        }
        self.len = if add { self.len + by } else { self.len - by };
    }
}

impl Ranked for Tree {
    fn len(&self) -> u64 {
        self.len
    }
    fn at(&self, mut k: u64) -> f64 {
        let n = self.tree.len() - 1;
        let mut step = if n == 0 { 0 } else { 1usize << (usize::BITS - 1 - n.leading_zeros()) };
        let mut i = 0;
        while step > 0 {
            if i + step <= n && self.tree[i + step] <= k {
                i += step;
                k -= self.tree[i];
            }
            step >>= 1;
        }
        self.values[i.min(self.values.len() - 1)]
    }
    fn at_most(&self, v: f64) -> u64 {
        let mut i = self.values.partition_point(|&a| a <= v);
        let mut s = 0;
        while i > 0 {
            s += self.tree[i];
            i &= i - 1;
        }
        s
    }
}

fn middle(s: &impl Ranked) -> f64 {
    let n = s.len();
    if n == 0 {
        return f64::NAN;
    }
    let hi = s.at(n / 2);
    if n % 2 == 1 {
        hi
    } else {
        midpoint(s.at(n / 2 - 1), hi)
    }
}

/// The median of |v - m| over the values: they form two sorted runs, below and above m, whose middle elements a
/// binary search finds.
fn deviation(s: &impl Ranked, m: f64) -> f64 {
    let n = s.len();
    if n == 0 || !m.is_finite() {
        return f64::NAN;
    }
    let below = s.at_most(m);
    let above = n - below;
    let left = |j: u64| (s.at(below - 1 - j) - m).abs();
    let right = |j: u64| (s.at(below + j) - m).abs();
    // (the h smallest deviations are the i first of the left run and the h - i first of the right one)
    let h = n / 2 + 1;
    let (mut lo, mut hi) = (h.saturating_sub(above), h.min(below));
    while lo < hi {
        let i = (lo + hi) / 2;
        // (i is too small when the left run's next is smaller than the right run's last taken)
        if left(i) < right(h - i - 1) {
            lo = i + 1;
        } else {
            hi = i;
        }
    }
    let (i, j) = (lo, h - lo);
    let a = if i > 0 { left(i - 1) } else { -1.0 };
    let b = if j > 0 { right(j - 1) } else { -1.0 };
    if n % 2 == 1 {
        return a.max(b);
    }
    // (the one before the largest of the h)
    let (top, c, d) = if a >= b {
        (a, if i > 1 { left(i - 2) } else { -1.0 }, b)
    } else {
        (b, a, if j > 1 { right(j - 2) } else { -1.0 })
    };
    midpoint(c.max(d), top)
}

/// Over each window: its median, and with `spread` the median absolute deviation from it.
pub(crate) fn medians(
    x: &[f64], spans: &[Span], fill: Option<f64>, nan: NanFlag, spread: bool, cancel: Cancel,
) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let n = x.len();
    let (mut med, mut dev) = (Vec::with_capacity(n), Vec::with_capacity(if spread { n } else { 0 }));
    let longest = spans.iter().map(|s| (s.hi - s.lo) as u64 + if fill.is_some() { s.outside } else { 0 }).max().unwrap_or(0);
    let short = longest <= 128;
    let mut small = Short { v: Vec::new() };
    let mut tree = Tree { values: Vec::new(), tree: Vec::new(), len: 0 };
    let (mut rank, mut fill_rank) = (Vec::new(), 0);
    if !short {
        // (each element has its own rank, equal ones in their order; the fill value has one of its own)
        let mut order: Vec<usize> = (0..n).filter(|&i| !x[i].is_nan()).collect();
        sort_by(&mut order, cancel, |&a, &b| x[a].total_cmp(&x[b]))?;
        tree.values = order.iter().map(|&i| x[i]).collect();
        if let Some(v) = fill.filter(|v| !v.is_nan()) {
            fill_rank = tree.values.partition_point(|&a| a <= v);
            tree.values.insert(fill_rank, v);
        }
        rank = vec![0; n];
        for (r, &i) in order.iter().enumerate() {
            rank[i] = r + usize::from(fill.is_some_and(|v| !v.is_nan()) && r >= fill_rank);
        }
        tree.tree = vec![0; tree.values.len() + 1];
    }
    let (mut lo, mut hi, mut missing, mut filled) = (0, 0, 0usize, 0u64);
    for (step, s) in spans.iter().enumerate() {
        cancel.every(step)?;
        while hi < s.hi {
            if x[hi].is_nan() {
                missing += 1;
            } else if short {
                let at = small.v.partition_point(|&a| a <= x[hi]);
                small.v.insert(at, x[hi]);
            } else {
                tree.change(rank[hi], 1, true);
            }
            hi += 1;
        }
        while lo < s.lo {
            if x[lo].is_nan() {
                missing -= 1;
            } else if short {
                let at = small.v.partition_point(|&a| a < x[lo]);
                small.v.remove(at);
            } else {
                tree.change(rank[lo], 1, false);
            }
            lo += 1;
        }
        let mut gap = false;
        if let Some(v) = fill {
            if v.is_nan() {
                gap = s.outside > 0;
            } else if short {
                for _ in filled..s.outside {
                    let at = small.v.partition_point(|&a| a <= v);
                    small.v.insert(at, v);
                }
                for _ in s.outside..filled {
                    let at = small.v.partition_point(|&a| a < v);
                    small.v.remove(at);
                }
            } else if s.outside >= filled {
                tree.change(fill_rank, s.outside - filled, true);
            } else {
                tree.change(fill_rank, filled - s.outside, false);
            }
            filled = s.outside;
        }
        let (m, d) = if nan == NanFlag::Include && (missing > 0 || gap) {
            (f64::NAN, f64::NAN)
        } else if short {
            let m = middle(&small);
            (m, if spread { deviation(&small, m) } else { 0.0 })
        } else {
            let m = middle(&tree);
            (m, if spread { deviation(&tree, m) } else { 0.0 })
        };
        med.push(m);
        if spread {
            dev.push(d);
        }
    }
    Ok((med, dev))
}

fn moving(
    x: &[f64], window: Window, nan: NanFlag, ends: Endpoints, samples: Option<&[f64]>, spread: bool, cancel: Cancel,
) -> Result<Vec<f64>, Error> {
    if samples.is_some() && ends != Endpoints::Shrink {
        return Err(Error::Argument("with sample points the windows shrink at the ends"));
    }
    let s = spans(x.len(), window, samples)?;
    let fill = match ends {
        Endpoints::Fill => Some(f64::NAN),
        Endpoints::Value(v) => Some(v),
        _ => None,
    };
    let (m, d) = medians(x, &s, fill, nan, spread, cancel)?;
    let r = if spread { d } else { m };
    Ok(if ends == Endpoints::Discard { r.into_iter().zip(&s).filter(|(_, s)| s.outside == 0).map(|(v, _)| v).collect() } else { r })
}

/// The median absolute deviation (unscaled) of each window.
pub fn movmad(
    x: &[f64], window: Window, nan: NanFlag, ends: Endpoints, samples: Option<&[f64]>, cancel: Cancel,
) -> Result<Vec<f64>, Error> {
    moving(x, window, nan, ends, samples, true, cancel)
}

/// The median of each window.
pub fn movmedian(
    x: &[f64], window: Window, nan: NanFlag, ends: Endpoints, samples: Option<&[f64]>, cancel: Cancel,
) -> Result<Vec<f64>, Error> {
    moving(x, window, nan, ends, samples, false, cancel)
}

/// Count, mean and the root of the sum of squared deviations of some values, with the infinite ones counted apart.
/// The mean has two words, so that the deviations of data far from 0 keep their digits.
#[derive(Clone, Copy, Default)]
pub(crate) struct Moments {
    n: f64,
    mean: f64,
    low: f64,
    root: f64,
    up: u32,
    down: u32,
}

impl Moments {
    pub fn one(v: f64) -> Moments {
        if v.is_nan() {
            Moments::default()
        } else if v.is_infinite() {
            Moments { up: u32::from(v > 0.0), down: u32::from(v < 0.0), ..Moments::default() }
        } else {
            Moments { n: 1.0, mean: v, ..Moments::default() }
        }
    }

    /// The moments of both sets together (Chan, Golub and LeVeque's pairwise formula, on the root of the sum of
    /// squares so that it neither overflows nor underflows).
    pub fn with(self, o: Moments) -> Moments {
        let (up, down) = (self.up.saturating_add(o.up), self.down.saturating_add(o.down));
        let (a, b) = if self.n >= o.n { (self, o) } else { (o, self) };
        if b.n == 0.0 {
            return Moments { up, down, ..a };
        }
        let n = a.n + b.n;
        let d = (b.mean - a.mean) + (b.low - a.low);
        let (mean, e) = two_sum(a.mean, d * (b.n / n));
        let (mean, low) = two_sum(mean, a.low + e);
        Moments { n, mean, low, root: norm3(a.root, b.root, d * (a.n * (b.n / n)).sqrt()), up, down }
    }

    pub fn mean(&self) -> f64 {
        match (self.up > 0, self.down > 0) {
            (true, true) => f64::NAN,
            (true, false) => f64::INFINITY,
            (false, true) => f64::NEG_INFINITY,
            _ if self.n == 0.0 => f64::NAN,
            _ => self.mean,
        }
    }

    /// The mean's second word.
    pub fn low(&self) -> f64 {
        self.low
    }

    /// The distance of v from the mean (of finite values only).
    pub fn above(&self, v: f64) -> f64 {
        (v - self.mean) - self.low
    }

    /// The standard deviation, normalized by n - 1; 0 for one value.
    pub fn std(&self) -> f64 {
        if self.up > 0 || self.down > 0 || self.n == 0.0 {
            f64::NAN
        } else {
            self.root / (self.n - 1.0).max(1.0).sqrt()
        }
    }
}

/// Mean and standard deviation of each window.
pub(crate) fn means(x: &[f64], spans: &[Span], nan: NanFlag, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let (mut mean, mut std) = window_moments(x, spans, nan, cancel)?;
    let large = |v: f64| v.is_finite() && v.abs() > 1e280;
    if x.iter().any(|&v| large(v)) {
        // (a difference could overflow: the windows with a large value again, over 2^64; the others keep their digits)
        let y: Vec<f64> = x.iter().map(|&v| ldexp(v, -64)).collect();
        let (m, d) = window_moments(&y, spans, nan, cancel)?;
        // (the large values before each element)
        let mut before = Vec::with_capacity(x.len() + 1);
        before.push(0usize);
        x.iter().for_each(|&v| before.push(before[before.len() - 1] + usize::from(large(v))));
        for (i, s) in spans.iter().enumerate() {
            if before[s.hi] > before[s.lo] {
                (mean[i], std[i]) = (ldexp(m[i], 64), ldexp(d[i], 64));
            }
        }
    }
    Ok((mean, std))
}

fn window_moments(x: &[f64], spans: &[Span], nan: NanFlag, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let (mut mean, mut std) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
    // (a queue made of two stacks: the older elements with the moments of all from each to the split, and the moments
    // of the newer ones; nothing is ever subtracted)
    let mut old: Vec<Moments> = Vec::new();
    let mut new = Moments::default();
    let (mut lo, mut hi, mut split, mut missing) = (0, 0, 0, 0usize);
    for (step, s) in spans.iter().enumerate() {
        cancel.every(step)?;
        while hi < s.hi {
            missing += usize::from(x[hi].is_nan());
            new = new.with(Moments::one(x[hi]));
            hi += 1;
        }
        while lo < s.lo {
            if lo == split {
                old.clear();
                let mut m = Moments::default();
                for i in (split..hi).rev() {
                    cancel.every(i)?;
                    m = m.with(Moments::one(x[i]));
                    old.push(m);
                }
                split = hi;
                new = Moments::default();
            }
            missing -= usize::from(x[lo].is_nan());
            old.pop();
            lo += 1;
        }
        let m = old.last().copied().unwrap_or_default().with(new);
        if missing > 0 && nan == NanFlag::Include {
            mean.push(f64::NAN);
            std.push(f64::NAN);
        } else {
            mean.push(m.mean());
            std.push(m.std());
        }
    }
    Ok((mean, std))
}

/// The mean and the standard deviation (normalized by n - 1; 0 for one value) of each window, cut at the ends.
pub fn movmean_std(
    x: &[f64], window: Window, nan: NanFlag, samples: Option<&[f64]>, cancel: Cancel,
) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let s = spans(x.len(), window, samples)?;
    means(x, &s, nan, cancel)
}
