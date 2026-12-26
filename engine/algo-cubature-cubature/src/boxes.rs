//! Boxes: the Genz-Malik rules of degree 7 and 5, products of Gauss-Kronrod rules, infinite sides.

use crate::engine::{adapt, check_control, max_regions, zero_outcome, zeroed, Cell, Integrand, Shape, NO_SPLIT};
use crate::num::{long_sum, Acc, Scaled, TINY, U};
use crate::{tables, Control, CubatureError, Outcome};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum BoxRule {
    /// Gk15 for n = 1, GenzMalik for n >= 2.
    #[default]
    Auto,
    /// Degree 7 with embedded degree 5; 2 <= n <= 31.
    GenzMalik,
    /// Product of the 15-point Kronrod rule, n <= 8.
    Gk15,
    /// Product of the 21-point Kronrod rule, n <= 7.
    Gk21,
}

#[derive(Clone, Debug, Default)]
pub struct BoxOptions {
    pub control: Control,
    pub rule: BoxRule,
    /// Points (n finite coordinates each) that become corners of regions before the first evaluation.
    pub points: Vec<f64>,
}

/// How a variable t of the rule gives the user's x.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Axis {
    Finite,
    /// x = t / (1 - t^2), -1 < t < 1
    Whole,
    /// x = a + (1 - t) / t, 0 < t < 1
    Above(f64),
    /// x = b - (1 - t) / t, 0 < t < 1
    Below(f64),
}

impl Axis {
    #[inline]
    fn x(self, t: f64) -> f64 {
        match self {
            Axis::Finite => t,
            Axis::Whole => t / ((1.0 - t) * (1.0 + t)),
            Axis::Above(a) => a + (1.0 - t) / t,
            Axis::Below(b) => b - (1.0 - t) / t,
        }
    }
    /// v * dx/dt; the factors are >= 1, so an overflow is one of the result.
    #[inline]
    fn times_jacobian(self, t: f64, v: f64) -> f64 {
        match self {
            Axis::Finite => v,
            Axis::Whole => {
                let q = (1.0 - t) * (1.0 + t);
                v * (1.0 + t * t) / q / q
            }
            Axis::Above(_) | Axis::Below(_) => v / t / t,
        }
    }
    /// The t of a finite x; NaN when x is outside a half-infinite side.
    fn t(self, x: f64) -> f64 {
        match self {
            Axis::Finite => x,
            // 2x / (1 + sqrt(1 + 4x^2)) without overflow
            Axis::Whole => {
                let h = (2.0 * x.abs()).hypot(1.0);
                if h.is_finite() { 2.0 * (x / (1.0 + h)) } else { x.signum() }
            }
            // tested in x: just outside, t can round to a limit
            Axis::Above(a) if x < a => f64::NAN,
            Axis::Below(b) if x > b => f64::NAN,
            Axis::Above(a) => 1.0 / ((x - a) + 1.0),
            Axis::Below(b) => 1.0 / ((b - x) + 1.0),
        }
    }
}

struct Gm {
    pairs: Vec<(u8, u8)>,
    high: [f64; 5],
    diff: [f64; 5],
}

struct Gk {
    x: &'static [f64],
    /// weights / 2, and 1 - (Gauss weight) / (Kronrod weight)
    w: Vec<f64>,
    r: Vec<f64>,
}

enum Rule {
    Gm(Gm),
    Gk(Gk),
}

struct Boxes<'a, F> {
    n: usize,
    axes: Vec<Axis>,
    /// half widths of the whole box
    width: Vec<f64>,
    rule: Rule,
    points: usize,
    f: Integrand<'a, F>,
    sums: Vec<Acc>,
    abs: Vec<f64>,
    /// n x m direction scores
    score: Vec<Acc>,
    t: Vec<f64>,
}

/// More variables than any rule takes: the numbers of a rule's points are below 2^32, the range of wasm32's usize.
const N: usize = 32;

const L2: f64 = 0.358_568_582_800_318_1; // sqrt(9/70)
const L3: f64 = 0.948_683_298_050_513_8; // sqrt(9/10)
const L5: f64 = 0.688_247_201_611_685_3; // sqrt(9/19)

fn genz_malik(n: usize) -> Gm {
    let k = n as f64;
    let c = (0.5f64).powi(n as i32);
    // fractions of the volume; numerators are exact integers
    let high = [
        (12824.0 - 9120.0 * k + 400.0 * k * k) / 19683.0,
        980.0 / 6561.0,
        (1820.0 - 400.0 * k) / 19683.0,
        200.0 / 19683.0,
        6859.0 / 19683.0 * c,
    ];
    // degree 7 minus degree 5
    let diff = [
        (-6859.0 + 16530.0 * k - 950.0 * k * k) / 19683.0,
        -4655.0 / 13122.0,
        (1900.0 * k - 3515.0) / 39366.0,
        -475.0 / 19683.0,
        high[4],
    ];
    let pairs = (0..n as u8).flat_map(|i| (i + 1..n as u8).map(move |j| (i, j))).collect();
    Gm { pairs, high, diff }
}

impl<F> Boxes<'_, F> {
    /// Can side i be divided?  Not when its nodes would no longer be distinct inside points.
    fn divisible(&self, i: usize, lo: f64, hi: f64) -> bool {
        let mid = lo / 2.0 + hi / 2.0;
        let floor = if self.axes[i] == Axis::Finite { 1e-290 } else { 1e-150 };
        let w = hi / 2.0 - lo / 2.0;
        lo < mid && mid < hi && w > floor && w > 512.0 * U * lo.abs().max(hi.abs())
    }
}

impl<F, E> Shape<E> for Boxes<'_, F>
where
    F: FnMut(&[f64], &mut [f64]) -> Result<(), E>,
{
    type G = f64;
    fn geom_len(&self) -> usize {
        2 * self.n
    }
    fn points(&self) -> u64 {
        self.points as u64
    }
    fn low_degree(&self) -> i32 {
        match &self.rule {
            Rule::Gm(_) => 5,
            // Gauss with k points of the 2k + 1
            Rule::Gk(gk) => gk.x.len() as i32 - 2,
        }
    }

    fn eval(&mut self, g: &[f64], weight: &[f64], out: Cell) -> Result<u32, CubatureError<E>> {
        let (n, m) = (self.n, self.f.m);
        let (lo, hi) = g.split_at(n);
        let mut vol = Scaled::ONE;
        let mut centre = [0.0; N];
        let mut half = [0.0; N];
        for i in 0..n {
            let w = hi[i] - lo[i];
            vol = if w.is_finite() { vol.times(w) } else { vol.times(hi[i] / 2.0 - lo[i] / 2.0).shifted(1) };
            half[i] = if w.is_finite() { w / 2.0 } else { hi[i] / 2.0 - lo[i] / 2.0 };
            centre[i] = if w.is_finite() { lo[i] + half[i] } else { lo[i] / 2.0 + hi[i] / 2.0 };
        }
        let node = |i: usize, u: f64| (centre[i] + half[i] * u).clamp(lo[i], hi[i]);
        self.sums.fill(Acc::default());
        self.abs.fill(0.0);
        self.score.fill(Acc::default());
        let (axes, rule, sums, abs, score) = (&self.axes, &self.rule, &mut self.sums, &mut self.abs, &mut self.score);
        let finite = axes.iter().all(|a| *a == Axis::Finite);
        let total = self.points;
        let block = self.f.block;
        // the t of every point of the block (needed for the Jacobian)
        let ts = std::cell::RefCell::new(&mut self.t);
        let mut from = 0;
        while from < total {
            let to = (from + block).min(total);
            let place = |p: usize, x: &mut [f64]| {
                match rule {
                    Rule::Gm(gm) => {
                        x.copy_from_slice(&centre[..n]);
                        let axis_end = 1 + 4 * n;
                        let pair_end = axis_end + 4 * gm.pairs.len();
                        if p == 0 {
                        } else if p < axis_end {
                            let (i, k) = ((p - 1) / 4, (p - 1) % 4);
                            x[i] = node(i, [-L2, L2, -L3, L3][k]);
                        } else if p < pair_end {
                            let (i, j) = gm.pairs[(p - axis_end) / 4];
                            let k = (p - axis_end) % 4;
                            x[i as usize] = node(i as usize, if k & 1 == 0 { -L3 } else { L3 });
                            x[j as usize] = node(j as usize, if k & 2 == 0 { -L3 } else { L3 });
                        } else {
                            let bits = p - pair_end;
                            for (i, v) in x.iter_mut().enumerate() {
                                *v = node(i, if bits >> i & 1 == 0 { -L5 } else { L5 });
                            }
                        }
                    }
                    Rule::Gk(gk) => {
                        let mut q = p;
                        for (i, v) in x.iter_mut().enumerate() {
                            *v = node(i, gk.x[q % gk.x.len()]);
                            q /= gk.x.len();
                        }
                    }
                }
                if !finite {
                    let mut ts = ts.borrow_mut();
                    let row = (p - from) * n;
                    ts[row..row + n].copy_from_slice(x);
                    for (v, a) in x.iter_mut().zip(axes) {
                        *v = a.x(*v);
                    }
                }
            };
            let take = |p: usize, y: &[f64]| {
                let ts = ts.borrow();
                let row = (p - from) * n;
                let value = |j: usize| {
                    let mut v = y[j];
                    if !finite && v != 0.0 {
                        for (a, &t) in axes.iter().zip(&ts[row..row + n]) {
                            v = a.times_jacobian(t, v);
                        }
                    }
                    v
                };
                match rule {
                    Rule::Gm(gm) => {
                        let axis_end = 1 + 4 * n;
                        let pair_end = axis_end + 4 * gm.pairs.len();
                        let group = if p == 0 {
                            0
                        } else if p < axis_end {
                            1 + ((p - 1) % 4) / 2
                        } else if p < pair_end {
                            3
                        } else {
                            4
                        };
                        for j in 0..m {
                            let v = value(j);
                            sums[group * m + j].add(v);
                            abs[group * m + j] += v.abs();
                            if group == 1 {
                                score[(p - 1) / 4 * m + j].add(-7.0 * v);
                            } else if group == 2 {
                                score[(p - 1) / 4 * m + j].add(v);
                            }
                        }
                    }
                    Rule::Gk(gk) => {
                        let len = gk.x.len();
                        let (mut w, mut low, mut q) = (1.0, 1.0, p);
                        for _ in 0..n {
                            w *= gk.w[q % len];
                            low *= 1.0 - gk.r[q % len];
                            q /= len;
                        }
                        for j in 0..m {
                            let y = value(j);
                            let v = w * y;
                            sums[j].add(v);
                            sums[m + j].add(v * (1.0 - low));
                            abs[j] += v.abs();
                            abs[m + j] += y.abs();
                            let mut q = p;
                            for i in 0..n {
                                score[i * m + j].add(v * gk.r[q % len]);
                                q /= len;
                            }
                        }
                    }
                }
                Ok(())
            };
            self.f.run(from, to, place, take)?;
            from = to;
        }
        for j in 0..m {
            let (est, dif, big) = match rule {
                Rule::Gm(gm) => {
                    let (mut e, mut d, mut a) = (0.0, 0.0, 0.0);
                    for k in 0..5 {
                        let s = sums[k * m + j].value();
                        e += gm.high[k] * s;
                        d += gm.diff[k] * s;
                        a += gm.high[k].abs() * abs[k * m + j];
                    }
                    for i in 0..n {
                        score[i * m + j].add(12.0 * sums[j].value());
                    }
                    (e, d, a)
                }
                Rule::Gk(_) => (sums[j].value(), sums[m + j].value(), abs[j]),
            };
            out.est[j] = vol.apply(est);
            out.err[j] = vol.apply(dif).abs();
            // not big == 0: the products can underflow
            out.rho[j] = if (0..5).all(|k| abs[k * m + j] == 0.0) {
                0.0
            } else {
                vol.apply(((4 * n + 16) as f64 * U + long_sum(total)) * big + total as f64 * TINY) + 4.0 * TINY
            };
            if !(out.est[j].is_finite() && out.err[j].is_finite() && out.rho[j].is_finite()) {
                return Err(CubatureError::Overflow);
            }
        }
        // direction: the largest score; within 1% of it, the side with the largest relative width
        let mut best = (NO_SPLIT, -1.0);
        for i in 0..n {
            if !self.divisible(i, lo[i], hi[i]) {
                continue;
            }
            let s = (0..m).map(|j| self.score[i * m + j].value().abs() * weight[j]).fold(0.0, f64::max);
            let wider = |k: usize| {
                let r = |k: usize| half[k] / self.width[k];
                r(i) > r(k)
            };
            if best.0 == NO_SPLIT || s > 1.01 * best.1 || (s >= 0.99 * best.1 && wider(best.0 as usize)) {
                best = (i as u32, s);
            }
        }
        Ok(best.0)
    }

    fn can(&self, g: &[f64], hint: u32) -> bool {
        let i = hint as usize;
        self.divisible(i, g[i], g[self.n + i])
    }

    fn split(&self, g: &[f64], hint: u32, left: &mut [f64], right: &mut [f64]) {
        let i = hint as usize;
        let mid = g[i] / 2.0 + g[self.n + i] / 2.0;
        left.copy_from_slice(g);
        right.copy_from_slice(g);
        left[self.n + i] = mid;
        right[i] = mid;
    }
}

/// Integrate `f`: R^n -> R^m over the box with corners `a`, `b` (n = a.len()).
///
/// `f(x, y)` gets k points, k*n coordinates, and writes k*m values; every entry of `y` must be set.
/// `cancel` is asked before each call of `f` and at each split.
pub fn integrate_box<E, F>(f: F, m: usize, a: &[f64], b: &[f64], opts: &BoxOptions, cancel: &dyn Fn() -> bool) -> Result<Outcome, CubatureError<E>>
where
    F: FnMut(&[f64], &mut [f64]) -> Result<(), E>,
{
    let n = a.len();
    check_control(&opts.control, m)?;
    if n == 0 || b.len() != n {
        return Err(CubatureError::Invalid("the limits must have the same length n >= 1"));
    }
    let gk = |x: &'static [f64], wk: &[f64], wg: &[f64]| {
        Rule::Gk(Gk { x, w: wk.iter().map(|w| w / 2.0).collect(), r: wk.iter().zip(wg).map(|(k, g)| 1.0 - g / k).collect() })
    };
    let (rule, points) = match (opts.rule, n) {
        (BoxRule::Auto | BoxRule::GenzMalik, 2..=31) => (Rule::Gm(genz_malik(n)), 1 + 2 * n * (n + 1) + (1 << n)),
        (BoxRule::Auto, 1) | (BoxRule::Gk15, ..=8) => (gk(&tables::X15, &tables::WK15, &tables::WG15), 15usize.pow(n as u32)),
        (BoxRule::Gk21, ..=7) => (gk(&tables::X21, &tables::WK21, &tables::WG21), 21usize.pow(n as u32)),
        (BoxRule::GenzMalik, 1) => return Err(CubatureError::Invalid("the Genz-Malik rule needs n >= 2")),
        _ => return Err(CubatureError::Invalid("too many variables: this rule needs 2^32 points or more")),
    };
    let mut axes = Vec::with_capacity(n);
    let (mut lo, mut hi) = (Vec::with_capacity(n), Vec::with_capacity(n));
    let mut negative = false;
    let mut empty = false;
    for (&p, &q) in a.iter().zip(b) {
        if p.is_nan() || q.is_nan() {
            return Err(CubatureError::Invalid("a limit is NaN"));
        }
        if p == q {
            if p.is_infinite() {
                return Err(CubatureError::Invalid("both limits of a side are the same infinity"));
            }
            empty = true;
        }
        negative ^= p > q;
        let (p, q) = if p > q { (q, p) } else { (p, q) };
        let (axis, l, h) = match (p.is_infinite(), q.is_infinite()) {
            (false, false) => (Axis::Finite, p, q),
            (true, true) => (Axis::Whole, -1.0, 1.0),
            (false, true) => (Axis::Above(p), 0.0, 1.0),
            (true, false) => (Axis::Below(q), 0.0, 1.0),
        };
        axes.push(axis);
        lo.push(l);
        hi.push(h);
    }
    if opts.points.len() % n != 0 || opts.points.iter().any(|x| !x.is_finite()) {
        return Err(CubatureError::Invalid("points must be rows of n finite numbers"));
    }
    if empty {
        return Ok(zero_outcome(m, opts.control.keep_regions));
    }
    let rule_points = points as u64;
    let limit = Limit { rule: rule_points, by_evals: opts.control.max_evals / rule_points, by_bytes: max_regions(&opts.control, 2 * n, m) as u64 };
    let start = initial(&axes, &lo, &hi, &opts.points, &limit, cancel)?;
    let width = lo.iter().zip(&hi).map(|(l, h)| h / 2.0 - l / 2.0).collect();
    let f = Integrand::new(f, cancel, n, m, points as u64)?;
    let t = if axes.iter().all(|a| *a == Axis::Finite) { Vec::new() } else { zeroed(f.block * n)? };
    let mut shape = Boxes { n, axes, width, rule, points, f, sums: zeroed(5 * m)?, abs: zeroed(5 * m)?, score: zeroed(n * m)?, t };
    let mut out = adapt(&mut shape, start, m, &opts.control, cancel)?;
    if negative {
        for e in out.estimate.iter_mut().chain(out.regions.iter_mut().flat_map(|r| r.estimate.iter_mut())) {
            *e = 0.0 - *e;
        }
    }
    Ok(out)
}

/// Cut the box so that no given point is inside a region or inside one of its faces.
///
/// A region is cut at the median of the points strictly inside its longest list of such points for one side.
/// Every cut at least halves that list, so no region is cut more than n (log2 k + 1) times for k points.
fn initial<E>(axes: &[Axis], lo: &[f64], hi: &[f64], points: &[f64], limit: &Limit, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, CubatureError<E>> {
    let n = axes.len();
    let no_memory = |_| CubatureError::OutOfMemory;
    let mut ts: Vec<f64> = Vec::new();
    ts.try_reserve_exact(points.len()).map_err(no_memory)?;
    ts.extend(points.iter().enumerate().map(|(k, &x)| axes[k % n].t(x)));
    let row = |p: usize| &ts[p * n..(p + 1) * n];
    // does p still have to cut g?  (Never when a t is NaN: the point is outside.)
    let open = |g: &[f64], p: usize| {
        let t = row(p);
        (0..n).all(|i| g[i] <= t[i] && t[i] <= g[n + i]) && (0..n).any(|i| g[i] < t[i] && t[i] < g[n + i])
    };
    let whole: Vec<f64> = lo.iter().chain(hi).copied().collect();
    let pick = |g: &[f64], from: &[usize]| -> Result<Vec<usize>, CubatureError<E>> {
        let mut v = Vec::new();
        for &p in from {
            if open(g, p) {
                v.try_reserve(1).map_err(no_memory)?;
                v.push(p);
            }
        }
        Ok(v)
    };
    let mut all: Vec<usize> = Vec::new();
    all.try_reserve_exact(ts.len() / n).map_err(no_memory)?;
    all.extend((0..ts.len() / n).filter(|&p| open(&whole, p)));
    if cancel() {
        return Err(CubatureError::Cancelled);
    }
    all.sort_unstable_by(|&p, &q| row(p).iter().zip(row(q)).map(|(a, b)| a.total_cmp(b)).find(|o| o.is_ne()).unwrap_or(std::cmp::Ordering::Equal));
    all.dedup_by(|p, q| row(*p) == row(*q));
    // A point inside i sides is a corner of at most 2^i regions, so it makes at most 2^i - 1 cuts.
    let enough = all.iter().fold(1u64, |s, &p| {
        let inside = (0..n).filter(|&i| lo[i] < row(p)[i] && row(p)[i] < hi[i]).count();
        s.saturating_add((1 << inside) - 1)
    });
    let mut out: Vec<f64> = Vec::new();
    let mut count = 1u64;
    let mut stack = vec![(whole, all)];
    let mut values: Vec<f64> = Vec::new();
    while let Some((mut g, list)) = stack.pop() {
        if list.is_empty() {
            out.try_reserve(2 * n).map_err(no_memory)?;
            out.extend_from_slice(&g);
            continue;
        }
        if cancel() {
            return Err(CubatureError::Cancelled);
        }
        count += 1;
        if count > limit.by_evals {
            return Err(CubatureError::BudgetTooSmall { needed: enough.saturating_mul(limit.rule) });
        }
        if count > limit.by_bytes {
            return Err(CubatureError::OutOfMemory);
        }
        let inside = |i: usize| list.iter().map(move |&p| (p, i)).filter(|&(p, i)| g[i] < row(p)[i] && row(p)[i] < g[n + i]).map(|(p, i)| row(p)[i]);
        let (mut side, mut most) = (0, 0);
        for i in 0..n {
            let k = inside(i).count();
            if k > most {
                (side, most) = (i, k);
            }
        }
        values.clear();
        values.try_reserve(most).map_err(no_memory)?;
        values.extend(inside(side));
        let cut = *values.select_nth_unstable_by(most / 2, f64::total_cmp).1;
        let mut right = g.clone();
        right[side] = cut;
        g[n + side] = cut;
        let (a, b) = (pick(&g, &list)?, pick(&right, &list)?);
        stack.push((right, b));
        stack.push((g, a));
    }
    Ok(out)
}

/// Largest numbers of starting regions.
struct Limit {
    /// points of the rule
    rule: u64,
    by_evals: u64,
    by_bytes: u64,
}
