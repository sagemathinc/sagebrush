//! Double-exponential quadrature on finite, half-infinite and infinite intervals, with level doubling.
//! The pack nu.quad-tanh-sinh as a module (PROVENANCE.md); its SPEC.md says what is computed, what is proved and what is a heuristic.

mod dd;
mod estimate;
mod map;
mod num;
mod sum;

use estimate::Rows;
use map::{Map, Node, Table, FAR, NEAR};
use num::Xf;
use sum::{Sum, Term};

/// The largest `max_level` accepted: step 2^-24, where one integral takes 60 GB or more. (What memory there is ends it before.)
pub const MAX_LEVEL: u32 = 24;
/// The first level with an estimate.
pub const MIN_LEVEL: u32 = 3;
/// Points handled between two questions to the cancel check, outside calls of the integrand.
const ASK: usize = 1024;
/// The part of the range that was left out is looked at again with a step 2^LOOK times the last one.
const LOOK: u32 = 1;
/// The distance to the second opinion counts as rounding up to this many times the estimates for rounding and the ends.
const NOISE: f64 = 8.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    /// the smaller limit
    Lower,
    /// the larger limit
    Upper,
    /// both limits are infinite
    Neither,
}

/// Where the integrand is wanted.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    /// |x - end| before x was rounded; for `End::Neither` |x|.
    pub dist: f64,
    /// ln(dist), also where dist itself is outside the range of f64.
    pub ln_dist: f64,
    /// The end point that `dist` is measured from: the nearer one, or the finite one.
    pub end: End,
}

/// What the integrand uses of a [`Point`]: it decides how near to an end point it is asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Reach {
    /// `x` only. Every x lies strictly between the limits; the part of the interval that rounds onto a limit gets
    /// the value at the f64 next to it. Next to a limit 0, points go on while x is a normal f64.
    #[default]
    X,
    /// `dist` (and `end`). Points go on while dist >= 2^-1022; x may equal the limit.
    Dist,
    /// `ln_dist` (and `end`). Points go on to |ln_dist| of about 10^6 (SPEC.md); dist may be 0 or infinite there.
    LnDist,
}

/// The map used for a half-infinite interval.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum HalfLine {
    /// a + exp((pi/2) sinh t)
    #[default]
    ExpSinh,
    /// a + exp(t - exp(-t)), for integrands that already decay like exp(-x)
    ExpDecay,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub atol: f64,
    pub rtol: f64,
    /// 3 <= min_level <= max_level <= [`MAX_LEVEL`]; level n has step 2^-n
    pub min_level: u32,
    pub max_level: u32,
    pub reach: Reach,
    pub half_line: HalfLine,
    /// Sum over the whole range of the map on every level. By default the outer points whose terms are negligible on
    /// level 2 are left out, and looked at once more before the end, at every second point: of two peaks far apart one
    /// can be lost then, with [`Status::Converged`], a little more often than with the full range.
    pub full_range: bool,
    /// Bytes for tables, points and values.
    pub max_bytes: usize,
    /// Return every term of the sum in [`Integral::trace`].
    pub trace: bool,
}

impl Default for Options {
    fn default() -> Options {
        Options { atol: 0.0, rtol: 1e-12, min_level: MIN_LEVEL, max_level: 10, reach: Reach::X, half_line: HalfLine::ExpSinh, full_range: false, max_bytes: 64 << 20, trace: false }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
}

/// (re + i im) exp(ln_scale): for integrands given by their logarithm. A signed value has re = 1 or -1; a zero is
/// re = im = 0 or ln_scale = -infinity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Scaled {
    pub re: f64,
    pub im: f64,
    pub ln_scale: f64,
}

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::Complex {}
    impl Sealed for super::Scaled {}
}

/// What an integrand may return: `f64`, [`Complex`] or [`Scaled`].
pub trait Sample: Copy + sealed::Sealed {
    fn scaled(self) -> Scaled;
    /// "Not written yet" for the values of a block.
    fn nan() -> Self;
}

impl Sample for f64 {
    fn scaled(self) -> Scaled {
        Scaled { re: self, im: 0.0, ln_scale: 0.0 }
    }
    fn nan() -> f64 {
        f64::NAN
    }
}

impl Sample for Complex {
    fn scaled(self) -> Scaled {
        Scaled { re: self.re, im: self.im, ln_scale: 0.0 }
    }
    fn nan() -> Complex {
        Complex { re: f64::NAN, im: f64::NAN }
    }
}

impl Sample for Scaled {
    fn scaled(self) -> Scaled {
        self
    }
    fn nan() -> Scaled {
        Scaled { re: f64::NAN, im: f64::NAN, ln_scale: 0.0 }
    }
}

/// Returned by an integrand that wants to end the computation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stop;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    /// A limit is NaN.
    Limit,
    /// The named option is out of range.
    Option(&'static str),
    /// No f64 lies between the limits, or (Reach::Dist) no distance is a normal f64.
    NoPoint,
    /// The integrand is NaN or infinite at this point (or its `ln_scale` is above 2^40).
    NotFinite(Point),
    /// The integrand returned [`Stop`].
    Stopped,
    /// The cancel check returned true.
    Cancelled,
    /// More than `max_bytes` would be needed, or the allocator refused.
    Memory { needed: usize, limit: usize },
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Limit => write!(f, "a limit of integration is NaN"),
            Error::Option(name) => write!(f, "option {name} is out of range"),
            Error::NoPoint => write!(f, "there is no point to evaluate between the limits"),
            Error::NotFinite(p) => write!(f, "the integrand is not finite at x = {:e} ({:e} from its end point)", p.x, p.dist),
            Error::Stopped => write!(f, "stopped by the integrand"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory { needed, limit } => write!(f, "{needed} bytes needed, {limit} allowed"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The estimate meets the tolerance. This is a heuristic, no proof. A peak narrower than the distance of the points goes
    /// unnoticed as a rule: 1 + exp(-((x-0.3)/0.001)^2) on [0,1] gives 1 with an estimate of 2e-16. With sharp ends a feature hides that is
    /// much wider: the points leave gaps up to 6 % of a finite interval at `min_level` 3 (3, 1.5, 0.8 % at 4, 5, 6), and whatever lies inside
    /// one is lost at every tolerance: 1, but 2 for 0.45 < x < 0.49, gives 1 on [0,1], not 1.04, with an estimate of 2e-16. On an infinite
    /// interval the gaps grow with |x|. Also one of two peaks far apart can be missed, and at loose tolerances (1e-3 and above) a very fast
    /// oscillation. SPEC.md has examples and counts.
    Converged,
    /// `max_level` was reached while the correct digits still grew quickly: one more level may do. By chance also with a singularity inside,
    /// where it will not: |x-c|^(-1/2) ends here at about one c in eight.
    LevelLimit,
    /// `max_level` was reached and the digits grow slowly: a kink, a jump, a singularity inside, oscillation.
    Slow,
    /// Rounding errors alone are estimated above the tolerance; more levels do not help.
    Roundoff,
    /// What lies beyond the outermost points is estimated above the tolerance; more levels do not help.
    /// A divergent integral ends here, or a strong singularity that needs another [`Reach`].
    Ends,
    /// Every value was 0. The result 0 rests on no other evidence.
    AllZero,
}

/// One term of the sum.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Record {
    pub t: f64,
    /// Where the integrand was evaluated for this term.
    pub point: Point,
    /// dx/dt = weight.0 * 2^weight.1
    pub weight: (f64, i64),
    pub value: Scaled,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Integral {
    /// Rounded to f64: infinite or 0 if the integral is outside its range (then see `ln_abs`).
    pub value: Complex,
    /// value / |value|, or 0.
    pub unit: Complex,
    /// ln |value|, also outside the range of f64.
    pub ln_abs: f64,
    /// Heuristic estimate of |value - integral|; not a bound.
    pub estimate: f64,
    pub ln_estimate: f64,
    /// ln of the same sum with |f| for f.
    pub ln_size: f64,
    /// The step in t was 2^-level.
    pub level: u32,
    /// Points at which the integrand was evaluated, with those of the second opinion, which are not in the sum.
    pub evaluations: usize,
    pub status: Status,
    /// With `Options::trace`: the terms, for a > b those of the integral from b to a.
    pub trace: Vec<Record>,
}

/// Bytes held against `max_bytes`; charged before anything is allocated.
pub(crate) struct Budget {
    used: usize,
    limit: usize,
}

impl Budget {
    /// Room for `extra` more elements. During a move old and new memory count together.
    pub(crate) fn room<T>(&mut self, v: &mut Vec<T>, extra: usize) -> Result<(), Error> {
        let want = v.len().saturating_add(extra);
        if want <= v.capacity() {
            return Ok(());
        }
        let size = std::mem::size_of::<T>();
        let (new, old) = (want.saturating_mul(size), v.capacity() * size);
        let needed = self.used.saturating_add(new);
        let refused = Error::Memory { needed, limit: self.limit };
        if needed > self.limit || v.try_reserve_exact(extra).is_err() {
            return Err(refused);
        }
        self.used = needed - old;
        Ok(())
    }
}

/// The interval between the smaller and the larger limit.
struct Range {
    map: Map,
    lo: f64,
    hi: f64,
    /// hi - lo, or 1
    width: Xf,
    ln_width: dd::Dw,
    reach: Reach,
    /// the f64 next to each finite limit, if the points that round onto the limit matter
    next: [Option<Point>; 2],
}

enum Place {
    At(Point),
    /// x rounds onto a limit (0: lower, 1: upper)
    Onto(usize),
    Beyond,
}

impl Range {
    fn new(lo: f64, hi: f64, options: &Options) -> Range {
        let (map, width) = match (lo.is_finite(), hi.is_finite()) {
            (true, true) => {
                let w = hi - lo;
                (Map::TanhSinh, if w.is_finite() { Xf::new(w, 0) } else { Xf::new(hi / 2.0 - lo / 2.0, 1) })
            }
            (false, false) => (Map::SinhSinh, Xf::new(1.0, 0)),
            _ => (if options.half_line == HalfLine::ExpSinh { Map::ExpSinh } else { Map::ExpDecay }, Xf::new(1.0, 0)),
        };
        let ln_width = num::ln(num::Xd::new(dd::Dw::from_f64(width.m), width.e));
        let mut r = Range { map, lo, hi, width, ln_width, reach: options.reach, next: [None, None] };
        if options.reach == Reach::X {
            for (i, (limit, x, end)) in [(lo, lo.next_up(), End::Lower), (hi, hi.next_down(), End::Upper)].into_iter().enumerate() {
                let dist = (x - limit).abs();
                // (a gap below 2^-70 of the width carries nothing unless f is singular there, and then f(x) may be infinite)
                if limit.is_finite() && lo < x && x < hi && Xf::new(width.m, width.e - 70).at_most(Xf::new(dist, 0)) {
                    let ln = num::ln(num::Xd::new(dd::Dw::from_f64(dist), 0)).hi;
                    r.next[i] = Some(Point { x, dist, ln_dist: ln, end });
                }
            }
        }
        r
    }

    /// The point next to limit i.
    fn beside(&self, i: usize) -> Point {
        // (asked only where next[i] is there)
        self.next[i].unwrap_or(Point { x: self.lo, dist: 0.0, ln_dist: f64::NEG_INFINITY, end: End::Lower })
    }

    /// How far x is from the limit +- dist, when f is given x only.
    fn rounding(&self, p: &Point) -> f64 {
        let off = match (self.reach, p.end) {
            (Reach::X, End::Lower) => dd::two_sum(self.lo, p.dist).1,
            (Reach::X, End::Upper) => dd::two_sum(self.hi, -p.dist).1,
            _ => 0.0,
        };
        off.abs()
    }

    fn at(&self, k: i64, node: &Node) -> Place {
        let q = node.q.mul(self.width);
        let dist = q.value();
        let ln_dist = node.ln.add(self.ln_width).hi;
        let (x, end) = match self.map {
            Map::SinhSinh => (if k < 0 { -dist } else { dist }, End::Neither),
            Map::TanhSinh if k > 0 => (self.hi - dist, End::Upper),
            Map::TanhSinh => (self.lo + dist, End::Lower),
            _ if self.lo.is_finite() => (self.lo + dist, End::Lower),
            _ => (self.hi - dist, End::Upper),
        };
        let p = Point { x, dist, ln_dist, end };
        match self.reach {
            Reach::LnDist => Place::At(p),
            _ if !x.is_finite() => Place::Beyond,
            Reach::Dist if dist < f64::MIN_POSITIVE && end != End::Neither => Place::Beyond,
            Reach::Dist => Place::At(p),
            // (f(x) near a limit 0 may overflow there, and x has lost bits)
            Reach::X if dist < f64::MIN_POSITIVE && end != End::Neither && self.width.e > -900 => Place::Beyond,
            Reach::X if self.lo < x && x < self.hi => Place::At(p),
            Reach::X => Place::Onto(usize::from(x >= self.hi)),
        }
    }
}

/// The integrand with its bookkeeping.
struct Run<'a, S> {
    f: &'a mut dyn FnMut(&[Point], &mut [S]) -> Result<(), Stop>,
    cancel: &'a mut dyn FnMut() -> bool,
    budget: Budget,
    points: Vec<Point>,
    values: Vec<S>,
    entries: Vec<Entry>,
    evaluations: usize,
    /// values at `Range::next`, and whether the block being made needs one that is not there yet
    edge: [Option<Scaled>; 2],
    missing: [bool; 2],
    /// values that are not finite are looked at later (the integrand's wrapper sees this too)
    lenient: &'a std::cell::Cell<bool>,
}

/// t = k 2^-level.
#[derive(Clone, Copy)]
struct Entry {
    k: i64,
    /// the point's place in the block, or the limit it rounds onto
    from: Result<usize, usize>,
}

fn finite(v: Scaled) -> bool {
    v.re.is_finite() && v.im.is_finite() && v.ln_scale <= 2f64.powi(40)
}

fn check(v: Scaled, p: &Point) -> Result<(), Error> {
    if finite(v) { Ok(()) } else { Err(Error::NotFinite(*p)) }
}

fn term(v: Scaled, w: Xf) -> Term {
    let t = Term::new(v.re, v.im).times(w);
    if v.ln_scale == 0.0 || t.is_zero() {
        t
    } else if v.ln_scale < -(2f64.powi(40)) {
        Term::ZERO
    } else {
        t.times(num::exp(dd::Dw::from_f64(v.ln_scale)).round())
    }
}

/// (level, k) with k odd or level 0, for the same t.
fn origin(level: u32, k: i64) -> (u32, i64) {
    let down = k.trailing_zeros().min(level);
    (level - down, k >> down)
}

fn node(table: &Table, map: Map, level: u32, k: i64) -> Option<&Node> {
    let (n, j) = origin(level, k);
    if n <= 2 { table.get(map, 2, j << (2 - n)) } else { table.get(map, n, j) }
}

impl<S: Sample> Run<'_, S> {
    fn ask(&mut self) -> Result<(), Error> {
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }

    /// Evaluates the integrand at t = k 2^-level for the k of `spans` (ends included, ascending); `entries` then lists
    /// them. Points of the levels up to `known` are left out: level - 1 for the usual step, less where some were skipped;
    /// levels 0 to 2 are evaluated together (level = 2, whatever `known` is).
    fn level(&mut self, range: &Range, table: &mut Table, level: u32, spans: &[(i64, i64)], known: u32) -> Result<(), Error> {
        let step = if level > 2 && known + 1 == level { 2 } else { 1 };
        let (mut reach, mut count) = ([0, 0], 0);
        for &(from, to) in spans {
            if from <= to {
                reach = [reach[0].max(-from), reach[1].max(to)];
                // (with step 2 the odd k)
                count += if step == 2 { (to + 1).div_euclid(2) - from.div_euclid(2) } else { to - from + 1 } as usize;
            }
        }
        for n in if level <= 2 { level } else { known + 1 }..=level {
            let down = level - n;
            table.grow(range.map, n, reach.map(|k| k >> down), &mut self.budget, self.cancel)?;
        }
        self.clear(count)?;
        let old = 1i64 << (level - known);
        let all = spans.iter().flat_map(|&(from, to)| (if step == 2 { from | 1 } else { from }..=to).step_by(step));
        for (i, k) in all.enumerate() {
            if i % ASK == 0 {
                self.ask()?;
            }
            if level > 2 && k % old == 0 {
                continue;
            }
            let Some(node) = node(table, range.map, level, k) else { continue };
            self.put(range, k, node);
        }
        self.evaluate(range)
    }

    /// Starts a block of at most `count` terms.
    fn clear(&mut self, count: usize) -> Result<(), Error> {
        self.points.clear();
        self.entries.clear();
        self.values.clear();
        self.missing = [false; 2];
        self.budget.room(&mut self.entries, count)?;
        self.budget.room(&mut self.points, count + 2)?;
        self.budget.room(&mut self.values, count + 2)
    }

    /// Adds the point of a node to the block; the sign of k is that of t.
    fn put(&mut self, range: &Range, k: i64, node: &Node) {
        match range.at(k, node) {
            Place::At(p) => {
                self.entries.push(Entry { k, from: Ok(self.points.len()) });
                self.points.push(p);
            }
            Place::Onto(i) if range.next[i].is_some() => {
                self.entries.push(Entry { k, from: Err(i) });
                self.missing[i] = self.edge[i].is_none();
            }
            _ => {}
        }
    }

    /// Calls the integrand for the points of the block.
    fn evaluate(&mut self, range: &Range) -> Result<(), Error> {
        let inner = self.points.len();
        for i in 0..2 {
            if let (true, Some(p)) = (self.missing[i], range.next[i]) {
                self.points.push(p);
            }
        }
        if self.points.is_empty() {
            return Ok(());
        }
        self.values.resize(self.points.len(), S::nan());
        self.ask()?;
        (self.f)(&self.points, &mut self.values).map_err(|Stop| Error::Stopped)?;
        self.evaluations += self.points.len();
        for (i, (v, p)) in self.values.iter().zip(&self.points).enumerate() {
            if i % ASK == ASK - 1 && (self.cancel)() {
                return Err(Error::Cancelled);
            }
            if !self.lenient.get() {
                check(v.scaled(), p)?;
            }
            if i >= inner {
                self.edge[usize::from(p.end == End::Upper)] = Some(v.scaled());
            }
        }
        Ok(())
    }

    fn item(&self, e: &Entry, range: &Range, table: &Table, level: u32) -> Item {
        let w = node(table, range.map, level, e.k).map_or(Xf::ZERO, |n| n.w);
        Item { t: e.k as f64 / (1u64 << level) as f64, from: e.from.map(|i| self.points[i]), v: self.sample(e), w }
    }

    /// Adds the terms of the last block.
    fn take(&mut self, range: &Range, table: &Table, level: u32, taken: &mut Taken, keep: bool) -> Result<(), Error> {
        for i in 0..self.entries.len() {
            if i % ASK == ASK - 1 {
                self.ask()?;
            }
            let e = self.entries[i];
            taken.add(range, level, e.k, &self.item(&e, range, table, level), keep);
        }
        Ok(())
    }

    /// The sum over one point in each gap between the places from..=to of the grid of `level`, times the step: a second opinion
    /// about S_level from points that no level has.
    fn between(&mut self, range: &Range, table: &mut Table, level: u32, from: i64, to: i64) -> Result<Term, Error> {
        table.grow_gaps(range.map, level, [-from, to], &mut self.budget, self.cancel)?;
        self.clear((to - from) as usize)?;
        for (i, k) in (from..to).enumerate() {
            if i % ASK == 0 {
                self.ask()?;
            }
            if let Some(node) = table.gap(range.map, level, k) {
                // (0 has no sign)
                self.put(range, if k < 0 { k } else { k + 1 }, node);
            }
        }
        self.evaluate(range)?;
        let mut sum = Sum::default();
        for (i, e) in self.entries.iter().enumerate() {
            if i % ASK == ASK - 1 && (self.cancel)() {
                return Err(Error::Cancelled);
            }
            let w = table.gap(range.map, level, if e.k < 0 { e.k } else { e.k - 1 }).map_or(Xf::ZERO, |n| n.w);
            sum.add(term(self.sample(e), w));
        }
        Ok(sum.value(level))
    }

    fn sample(&self, e: &Entry) -> Scaled {
        match e.from {
            Ok(i) => self.values[i].scaled(),
            Err(i) => self.edge[i].unwrap_or(Scaled { re: 0.0, im: 0.0, ln_scale: 0.0 }),
        }
    }
}

/// A term with all that is known about it.
#[derive(Clone, Copy)]
struct Item {
    t: f64,
    /// where f was evaluated, or the limit that x rounds onto
    from: Result<Point, usize>,
    v: Scaled,
    w: Xf,
}

impl Item {
    fn fault(&self, range: &Range) -> Error {
        Error::NotFinite(self.from.unwrap_or_else(|i| range.beside(i)))
    }
}

/// What the sum shows about the two ends of the interval.
struct Ends {
    /// the outermost terms of the sum: t and size
    outer: [Option<(f64, Xf)>; 2],
    /// weights of the nodes that round onto a limit
    onto: [Xf; 2],
    /// the nearest point at least twice as far from the limit as `Range::next`: distance and value
    near: [Option<(f64, Scaled)>; 2],
}

impl Ends {
    fn see(&mut self, range: &Range, x: &Item, term: Term) {
        for side in 0..2 {
            if self.outer[side].is_none_or(|(s, _)| if side == 0 { x.t < s } else { x.t > s }) {
                self.outer[side] = Some((x.t, if x.from.is_ok() { term.abs() } else { Xf::ZERO }));
            }
        }
        match x.from {
            Err(i) => self.onto[i] = self.onto[i].add(x.w),
            Ok(p) => {
                let side = usize::from(p.end == End::Upper);
                if let Some(next) = range.next[side] {
                    if p.dist >= 2.0 * next.dist && self.near[side].is_none_or(|(d, _)| p.dist < d) {
                        self.near[side] = Some((p.dist, x.v));
                    }
                }
            }
        }
    }

    /// The error estimate for the two ends, in the unit of the terms times the step.
    fn doubt(&self, range: &Range, edge: &[Option<Scaled>; 2], level: u32) -> Xf {
        let mut sum = Xf::ZERO;
        for side in 0..2 {
            if let Some((_, size)) = self.outer[side] {
                sum = sum.add(size);
            }
            // (a value next to the limit that no kept term uses has the weight 0 here)
            if let Some(v) = edge[side] {
                let one = Xf::new(1.0, 0);
                let here = term(v, one);
                let mut change = here.abs();
                let mut steep = 1.0;
                if let (Some((dist, w)), Some(next)) = (self.near[side], range.next[side]) {
                    let there = term(w, one);
                    change = here.minus(there).abs();
                    // f like dist^-p: the integral over the last gap is 1/(1 - p) times the gap times f there
                    if there.abs().m != 0.0 && there.abs().at_most(here.abs()) {
                        let p = num::log2_of(here.abs(), there.abs()) / num::log2(dist / next.dist);
                        steep = 1.0 / (1.0 - p.min(0.999));
                    }
                }
                let w = self.onto[side];
                sum = sum.add(change.mul(Xf::new(steep, 0)).mul(Xf { m: w.m, e: w.e + 3 - i64::from(level) }));
            }
        }
        sum
    }
}

/// Integrals with one set of tables, which later calls use again.
#[derive(Debug, Default)]
pub struct Integrator {
    tables: [Table; 4],
}

impl Integrator {
    pub fn new() -> Integrator {
        Integrator::default()
    }

    /// The integral of f from a to b; f is asked for one point at a time, and `cancel` before each.
    pub fn integrate<S: Sample>(&mut self, mut f: impl FnMut(&Point) -> Result<S, Stop>, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Integral, Error> {
        let cancel = std::cell::RefCell::new(cancel);
        let bad = std::cell::Cell::new(None);
        let lenient = std::cell::Cell::new(true);
        let mut block = |points: &[Point], values: &mut [S]| {
            for (i, (p, v)) in points.iter().zip(values).enumerate() {
                if i > 0 && (cancel.borrow_mut())() {
                    bad.set(Some(Error::Cancelled));
                    return Err(Stop);
                }
                *v = f(p)?;
                if !lenient.get() && !finite(v.scaled()) {
                    bad.set(Some(Error::NotFinite(*p)));
                    return Err(Stop);
                }
            }
            Ok(())
        };
        let r = self.run(&mut block, a, b, options, &mut || (cancel.borrow_mut())(), &lenient);
        r.map_err(|e| if e == Error::Stopped { bad.get().unwrap_or(e) } else { e })
    }

    /// The integral of f from a to b; f gets all new points of a level at once (levels 0 to 2 in the first call) and
    /// writes its values into the second argument. Between the levels come one block for the points left out at first and, before a
    /// result is returned, blocks with one point in each gap of the grid.
    pub fn integrate_blocks<S: Sample>(&mut self, f: &mut dyn FnMut(&[Point], &mut [S]) -> Result<(), Stop>, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Integral, Error> {
        self.run(f, a, b, options, cancel, &std::cell::Cell::new(true))
    }

    fn run<S: Sample>(&mut self, f: &mut dyn FnMut(&[Point], &mut [S]) -> Result<(), Stop>, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool, lenient: &std::cell::Cell<bool>) -> Result<Integral, Error> {
        if a.is_nan() || b.is_nan() {
            return Err(Error::Limit);
        }
        for (x, name) in [(options.atol, "atol"), (options.rtol, "rtol")] {
            if !(x >= 0.0 && x.is_finite()) {
                return Err(Error::Option(name));
            }
        }
        if options.max_level > MAX_LEVEL || options.max_level < MIN_LEVEL {
            return Err(Error::Option("max_level"));
        }
        if options.min_level < MIN_LEVEL || options.min_level > options.max_level {
            return Err(Error::Option("min_level"));
        }
        if cancel() {
            return Err(Error::Cancelled);
        }
        if a == b {
            let none = f64::NEG_INFINITY;
            return Ok(Integral { value: Complex::default(), unit: Complex::default(), ln_abs: none, estimate: 0.0, ln_estimate: none, ln_size: none, level: 0, evaluations: 0, status: Status::Converged, trace: Vec::new() });
        }
        let range = Range::new(a.min(b), a.max(b), options);
        let mut used = self.tables.iter().map(Table::bytes).sum::<usize>();
        if used > options.max_bytes {
            self.tables = Default::default();
            used = 0;
        }
        let budget = Budget { used, limit: options.max_bytes };
        let mut run = Run { f, cancel, budget, points: Vec::new(), values: Vec::new(), entries: Vec::new(), evaluations: 0, edge: [None; 2], missing: [false; 2], lenient };
        let table = &mut self.tables[range.map as usize];
        double(&range, table, &mut run, options, a > b)
    }
}

/// The terms taken into the sum, and what they show.
struct Taken {
    rows: Rows,
    ends: Ends,
    trace: Vec<Record>,
    zeros: bool,
    /// the point before: x, f(x), dx/dt
    last: Option<(f64, Term, Xf)>,
}

impl Taken {
    /// Adds the term at t = k 2^-level.
    fn add(&mut self, range: &Range, level: u32, k: i64, x: &Item, keep: bool) {
        let f = term(x.v, Xf::new(1.0, 0));
        let g = f.times(x.w);
        self.zeros &= g.is_zero();
        self.ends.see(range, x, g);
        let (n, j) = origin(level, k);
        self.rows.add(n, j, g);
        if let Ok(p) = x.from {
            let off = range.rounding(&p);
            if let (true, Some((y, before, w))) = (off > 0.0, self.last) {
                let run = (p.x - y).abs();
                if run > 0.0 {
                    // f' from the two points, with the smaller weight: in the tails the weights differ by powers of ten,
                    // and the change of f belongs to the point nearer the middle
                    let w = if w.at_most(x.w) { w } else { x.w };
                    let rise = f.minus(before).abs();
                    self.rows.blur(rise.mul(w).mul(Xf::new(off, 0)).mul(Xf::new(1.0 / run, 0)));
                }
            }
            self.last = Some((p.x, f, x.w));
        }
        if keep {
            let point = x.from.unwrap_or_else(|i| range.beside(i));
            let w = x.w.mul(range.width);
            self.trace.push(Record { t: x.t, point, weight: (w.m, w.e), value: x.v });
        }
    }
}

/// Levels 2, 3, ... until the estimate is small enough or a limit is reached.
fn double<S: Sample>(range: &Range, table: &mut Table, run: &mut Run<S>, options: &Options, reversed: bool) -> Result<Integral, Error> {
    let far = match (options.reach, range.map) {
        (Reach::LnDist, _) => [-FAR, FAR],
        (_, Map::ExpDecay) => [-NEAR, FAR],
        _ => [-NEAR, NEAR],
    }
    .map(|t| 4 * t);
    // levels 0 to 2 at once, t = k/4
    let first = 2;
    run.lenient.set(true);
    run.level(range, table, first, &[(far[0], far[1])], 0)?;
    if run.evaluations == 0 {
        return Err(Error::NoPoint);
    }
    let mut base = Vec::new();
    run.budget.room(&mut base, run.entries.len())?;
    let mut all = Sum::default();
    for e in &run.entries {
        let x = run.item(e, range, table, first);
        base.push((e.k, x));
        if finite(x.v) {
            all.add(term(x.v, x.w));
        }
    }
    // the outermost terms that are not negligible, and one step more on each side
    let size = all.size(0);
    let least = if options.full_range || size.m == 0.0 { Xf::ZERO } else { Xf { m: size.m, e: size.e - 60 } };
    let counts = |(_, x): &&(i64, Item)| finite(x.v) && least.at_most(term(x.v, x.w).abs());
    let mut from = base.iter().find(counts).map_or(far[0], |b| b.0 - 1).max(far[0]);
    let mut to = base.iter().rev().find(counts).map_or(far[1], |b| b.0 + 1).min(far[1]);
    // a value that is not finite does not matter behind three negligible terms: x^2 exp(-x) at x = 1e200 is NaN
    let near = [if least.m == 0.0 { far[0] } else { from - 2 }, if least.m == 0.0 { far[1] } else { to + 2 }];
    if let Some((_, x)) = base.iter().find(|(k, x)| !finite(x.v) && near[0] <= *k && *k <= near[1]) {
        return Err(x.fault(range));
    }
    // where the terms left out are looked at again before the end
    let window = range.map.window();
    let window = [window[0].min(from).max(far[0]), window[1].max(to).min(far[1])];
    let mut looked = window == [from, to] || least.m == 0.0;

    let ends = Ends { outer: [None; 2], onto: [Xf::ZERO; 2], near: [None; 2] };
    let mut taken = Taken { rows: Rows::new(), ends, trace: Vec::new(), zeros: true, last: None };
    if options.trace {
        run.budget.room(&mut taken.trace, base.len())?;
    }
    for (k, x) in base.iter().filter(|(k, _)| from <= *k && *k <= to) {
        taken.add(range, first, *k, x, options.trace);
    }
    let mut level = first;
    // the second opinion: the level it was asked on, and how far it is from the sum
    let mut opinion: Option<(u32, Xf)> = None;
    loop {
        // the estimate and what follows from it
        let last = level == options.max_level;
        let sum = taken.rows.total(level);
        let done = if taken.zeros {
            (last || level >= options.min_level.max(6)).then_some((Status::AllZero, Xf::ZERO))
        } else if level < options.min_level {
            None
        } else {
            let p = taken.rows.project(level, sum.size);
            let part = |x: f64| Xf::new(x, 0).mul(sum.size);
            let floor = part(f64::EPSILON).add(taken.rows.blurred(level));
            let (guess, doubt) = (part(p.part), taken.ends.doubt(range, &run.edge, level));
            let heard = opinion.filter(|o| o.0 == level).map(|o| o.1);
            // (below the floor the distance to the second opinion is rounding)
            let guess = guess.add(heard.filter(|off| !off.at_most(floor)).unwrap_or(Xf::ZERO));
            let estimate = guess.add(floor).add(doubt);
            // (and it has ends of its own)
            let noise = if heard.is_some() { Xf::new(NOISE, 0) } else { Xf::new(1.0, 0) }.mul(floor.add(doubt));
            let allowed = Xf::new(options.rtol, 0).mul(sum.value.abs());
            let goal = Xf::new(options.atol, 0);
            if estimate.at_most(allowed) || estimate.mul(range.width).at_most(goal) {
                Some((Status::Converged, estimate))
            } else if guess.at_most(noise) {
                Some((if doubt.at_most(floor) { Status::Roundoff } else { Status::Ends }, estimate))
            } else if last {
                Some((if p.slow { Status::Slow } else { Status::LevelLimit }, estimate))
            } else {
                None
            }
        };
        if let Some((status, estimate)) = done {
            if looked {
                if status == Status::AllZero || opinion.is_some_and(|o| o.0 == level) {
                    return Ok(finish(range, sum, estimate, level, run.evaluations, status, taken.trace, reversed));
                }
                // no result without the second opinion; what it says goes into the estimate
                let scale = 1i64 << (level - first);
                run.lenient.set(false);
                let other = run.between(range, table, level, from * scale, to * scale)?;
                opinion = Some((level, other.minus(taken.rows.expected(level)).abs()));
                continue;
            }
            // before the end: the part of the window that was left out, on a grid LOOK levels coarser
            looked = true;
            let coarse = level.saturating_sub(LOOK).max(first + 1);
            let outside = |from: i64, to: i64, n: u32| {
                let scale = 1i64 << (n - first);
                [(window[0] * scale, from * scale - 1), (to * scale + 1, window[1] * scale)]
            };
            run.lenient.set(true);
            run.level(range, table, coarse, &outside(from, to, coarse), first)?;
            // (the terms of level 2 are known: each is below 2^-60 of the sum)
            let mut out = Sum::default();
            let mut fault = None;
            let scale = 1i64 << (coarse - first);
            for i in 0..run.entries.len() {
                if i % ASK == ASK - 1 {
                    run.ask()?;
                }
                let e = run.entries[i];
                let x = run.item(&e, range, table, coarse);
                if finite(x.v) {
                    out.add(term(x.v, x.w));
                } else if near[0] * scale <= e.k && e.k <= near[1] * scale {
                    return Err(x.fault(range));
                } else {
                    fault = fault.or(Some(x));
                }
            }
            let rest = || base.iter().filter(|(k, _)| window[0] <= *k && *k <= window[1] && !(from <= *k && *k <= to));
            if out.size(coarse).at_most(Xf { m: sum.size.m, e: sum.size.e - 53 }) {
                continue;
            }
            // it counts: all of the window belongs to the sum from now on, on all levels
            let fault = fault.or(rest().find(|(_, x)| !finite(x.v)).map(|b| b.1));
            if let Some(x) = fault {
                return Err(x.fault(range));
            }
            if options.trace {
                run.budget.room(&mut taken.trace, run.entries.len() + base.len())?;
            }
            taken.last = None;
            for (k, x) in rest() {
                taken.add(range, first, *k, x, options.trace);
            }
            taken.last = None;
            run.take(range, table, coarse, &mut taken, options.trace)?;
            run.lenient.set(false);
            if coarse < level {
                run.level(range, table, level, &outside(from, to, level), coarse)?;
                if options.trace {
                    run.budget.room(&mut taken.trace, run.entries.len())?;
                }
                taken.last = None;
                run.take(range, table, level, &mut taken, options.trace)?;
            }
            [from, to] = window;
            continue;
        }
        level += 1;
        let scale = 1i64 << (level - first);
        run.lenient.set(false);
        run.level(range, table, level, &[(from * scale, to * scale)], level - 1)?;
        if options.trace {
            run.budget.room(&mut taken.trace, run.entries.len())?;
        }
        taken.last = None;
        run.take(range, table, level, &mut taken, options.trace)?;
    }
}

#[allow(clippy::too_many_arguments)]
fn finish(range: &Range, sum: estimate::Total, estimate: Xf, level: u32, evaluations: usize, status: Status, trace: Vec<Record>, reversed: bool) -> Integral {
    let ln = |x: Xf| if x.m == 0.0 { f64::NEG_INFINITY } else { num::ln(num::Xd::new(dd::Dw::from_f64(x.m), x.e)).hi };
    let (value, size) = (sum.value, sum.size);
    let sign = if reversed { -1.0 } else { 1.0 };
    let abs = value.abs();
    let (re, im) = value.times(range.width).value();
    let unit = if abs.m == 0.0 {
        Complex::default()
    } else {
        // (value.e and abs.e are nearly the same)
        let by = num::join(1.0, value.e - abs.e);
        Complex { re: sign * (value.re / abs.m * by) + 0.0, im: sign * (value.im / abs.m * by) + 0.0 }
    };
    let (abs, estimate, size) = (abs.mul(range.width), estimate.mul(range.width), size.mul(range.width));
    Integral { value: Complex { re: sign * re + 0.0, im: sign * im + 0.0 }, unit, ln_abs: ln(abs), estimate: estimate.value(), ln_estimate: ln(estimate), ln_size: ln(size), level, evaluations, status, trace }
}

/// The integral of f(x) from a to b, f given x only (`options.reach` is taken as [`Reach::X`]).
pub fn integrate(mut f: impl FnMut(f64) -> f64, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Integral, Error> {
    let options = Options { reach: Reach::X, ..*options };
    Integrator::new().integrate(|p| Ok(f(p.x)), a, b, &options, cancel)
}
