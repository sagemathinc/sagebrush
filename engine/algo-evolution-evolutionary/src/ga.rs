//! Genetic algorithm with integers, constraints and a permutation mode, SPEC.md section 5.
use std::cmp::Ordering;

use crate::math::pow;
use crate::{
    check_bounds, check_start, cma::unstarted, compare, ranked, summary, Batch, Cancel, DrawSource, Draws, Error, Limits,
    Meter, Progress, Row, Solution, Stop, Table, MAX_CELLS, WIDE,
};

/// Deb's order: feasible by value, infeasible by violation, then everything that is not finite.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Rank(u8, f64);

pub(crate) fn rank(violation: f64, f: f64) -> Rank {
    if !violation.is_finite() {
        Rank(2, 0.0)
    } else if violation > 0.0 {
        Rank(1, violation)
    } else if f.is_finite() {
        Rank(0, f)
    } else {
        Rank(2, 0.0)
    }
}

impl Rank {
    fn order(&self, other: &Rank) -> Ordering {
        self.0.cmp(&other.0).then(compare(self.1, other.1))
    }

    pub(crate) fn before(&self, other: &Rank) -> bool {
        self.order(other) == Ordering::Less
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Selection {
    /// Best of k random members.
    Tournament(usize),
    /// One spin with equally spaced pointers, expectation 1/sqrt(rank).
    StochasticUniform,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Crossover {
    Scattered,
    /// BLX-alpha, alpha in [0, 10].
    Blend(f64),
    /// Bounded simulated binary crossover, eta in [0, 1000].
    Sbx(f64),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mutation {
    /// eta in [0, 1000].
    Polynomial(f64),
    /// Relative step U^p, p in (0, 1000].
    Power(f64),
}

#[derive(Debug, Clone, PartialEq)]
pub struct GaOptions {
    /// `None`: min(200, max(50, 10 n)).
    pub population: Option<usize>,
    /// `None`: 5% of the population, rounded up.
    pub elite: Option<usize>,
    pub selection: Selection,
    pub crossover: Crossover,
    /// Probability that a pair is crossed.
    pub crossover_fraction: f64,
    pub mutation: Mutation,
    /// Per coordinate; `None`: 1/n.
    pub mutation_probability: Option<f64>,
    /// Empty, or one mark per coordinate.
    pub integer: Vec<bool>,
    /// Exponent of the power mutation of integer coordinates.
    pub integer_power: f64,
    pub stall: usize,
    pub tol: f64,
    pub limits: Limits,
}

impl Default for GaOptions {
    fn default() -> Self {
        GaOptions {
            population: None,
            elite: None,
            selection: Selection::Tournament(2),
            crossover: Crossover::Sbx(15.0),
            crossover_fraction: 0.8,
            mutation: Mutation::Polynomial(20.0),
            mutation_probability: None,
            integer: Vec::new(),
            integer_power: 4.0,
            stall: 50,
            tol: 1e-6,
            limits: Limits::default(),
        }
    }
}

/// Bounded SBX of one coordinate with parents in [l, u] (Deb and Agrawal, eq. 11); (lower child, upper child).
pub fn sbx(a: f64, b: f64, l: f64, u: f64, eta: f64, draw: f64) -> (f64, f64) {
    let (y1, y2) = if a <= b { (a, b) } else { (b, a) };
    let gap = y2 - y1;
    if gap.is_nan() || gap <= 0.0 {
        return (y1, y2);
    }
    let room = (y1 - l).min(u - y2);
    let mut beta = 1.0 + 2.0 / gap * room;
    if !beta.is_finite() {
        // 2/gap or the product is too large; an infinite ratio is right as the limit
        beta = 1.0 + 2.0 * (room / gap);
    }
    let e = 1.0 / (eta + 1.0);
    let tail = pow(beta, -(eta + 1.0));
    let ua = draw * (2.0 - tail);
    // 2 - ua, without cancellation for a draw near 1
    let rest = 2.0 * (1.0 - draw) + draw * tail;
    let spread = if ua <= 1.0 { pow(ua, e) } else { pow(1.0 / rest, e) };
    let (mid, half) = (0.5 * y1 + 0.5 * y2, 0.5 * spread * gap);
    ((mid - half).max(l).min(u), (mid + half).max(l).min(u))
}

/// BLX-alpha: the value at `draw` of [min - alpha d, max + alpha d], clipped to [l, u].
pub fn blend(a: f64, b: f64, l: f64, u: f64, alpha: f64, draw: f64) -> f64 {
    let (y1, y2) = if a <= b { (a, b) } else { (b, a) };
    let s = if y2 - y1 > WIDE { 1.0 / 1024.0 } else { 1.0 };
    let d = y2 * s - y1 * s;
    ((y1 * s - alpha * d + draw * ((1.0 + 2.0 * alpha) * d)) / s).max(l).min(u)
}

/// Bounded polynomial mutation (Deb and Agrawal, eq. 12).  Their step is 0 for x on a bound; here it then goes
/// inwards, with the length it has where the bounds are far (SPEC.md section 5).
pub fn polynomial_mutation(x: f64, l: f64, u: f64, eta: f64, draw: f64) -> f64 {
    let w = u - l;
    if w.is_nan() || w <= 0.0 {
        return x;
    }
    let e = eta + 1.0;
    let (low, high) = (x <= l, x >= u);
    let far = if low || high { 0.0 } else { pow(1.0 - (x - l).min(u - x) / w, e) };
    let size = if draw <= 0.5 {
        1.0 - pow(2.0 * draw + (1.0 - 2.0 * draw) * far, 1.0 / e)
    } else {
        1.0 - pow(2.0 * (1.0 - draw) + 2.0 * (draw - 0.5) * far, 1.0 / e)
    };
    let down = high || (!low && draw <= 0.5);
    (if down { x - size * w } else { x + size * w }).max(l).min(u)
}

/// Power mutation: a step s = size^p of the way to l if (x-l)/(u-l) < side, else to u; from a bound always to the other one.
pub fn power_mutation(x: f64, l: f64, u: f64, p: f64, size: f64, side: f64) -> f64 {
    let w = u - l;
    if w.is_nan() || w <= 0.0 {
        return x;
    }
    let s = pow(size, p);
    // without the first two conditions a value on a bound could never leave it: the step towards that bound is 0
    let down = x >= u || (x > l && (x - l) / w < side);
    let y = if down { x - s * (x - l) } else { x + s * (u - x) };
    y.max(l).min(u)
}

/// Order crossover: `a[from..=to]` stays, the rest follows cyclically in the order of `b`.
/// `None` unless `a` and `b` are permutations of 0..n-1 and from <= to < n.
pub fn order_crossover(a: &[u32], b: &[u32], from: usize, to: usize) -> Option<Vec<u32>> {
    let n = a.len();
    if b.len() != n || from > to || to >= n || !is_permutation(a) || !is_permutation(b) {
        return None;
    }
    Some(ox(a, b, from, to))
}

fn ox(a: &[u32], b: &[u32], from: usize, to: usize) -> Vec<u32> {
    let n = a.len();
    let mut kept = vec![false; n];
    for &v in &a[from..=to] {
        kept[v as usize] = true;
    }
    let mut child = a.to_vec();
    let mut at = (to + 1) % n;
    for &v in b.iter().filter(|&&v| !kept[v as usize]) {
        child[at] = v;
        at = (at + 1) % n;
    }
    child
}

fn is_permutation(p: &[u32]) -> bool {
    let mut seen = vec![false; p.len()];
    p.iter().all(|&v| match seen.get_mut(v as usize) {
        Some(s) if !*s => {
            *s = true;
            true
        }
        _ => false,
    })
}

fn check_selection(s: Selection) -> Result<(), Error> {
    match s {
        Selection::Tournament(0) => Err(Error::BadOption("tournament size")),
        _ => Ok(()),
    }
}

fn probability(p: f64, what: &'static str) -> Result<f64, Error> {
    if (0.0..=1.0).contains(&p) {
        Ok(p)
    } else {
        Err(Error::BadOption(what))
    }
}

/// The end of a run whose draws are used up.
fn drawn<T>(value: Option<T>) -> Result<T, Stop> {
    value.ok_or(Stop::DrawsExhausted)
}

/// The first of the best.
fn first(ranks: &[Rank]) -> usize {
    (1..ranks.len()).fold(0, |a, b| if ranks[b].before(&ranks[a]) { b } else { a })
}

/// `count` parents as positions in the ranked population.
fn select(
    kind: Selection,
    population: usize,
    count: usize,
    draws: &mut Draws,
    meter: &mut Meter,
    cancel: &mut Cancel,
) -> Result<Vec<usize>, Stop> {
    match kind {
        Selection::Tournament(k) => (0..count)
            .map(|_| {
                meter.check(k, cancel)?;
                let mut best = population;
                for i in 1..=k {
                    if i % (1 << 20) == 0 && cancel() {
                        return Err(Stop::Cancelled);
                    }
                    best = best.min(drawn(draws.index(population))?);
                }
                Ok(best)
            })
            .collect(),
        Selection::StochasticUniform => {
            let total: f64 = (1..=population).map(|r| 1.0 / (r as f64).sqrt()).sum();
            let u = drawn(draws.uniform())?;
            let (mut at, mut sum) = (0, 1.0);
            let mut out = Vec::with_capacity(count);
            for j in 0..count {
                let pointer = (j as f64 + u) / count as f64 * total;
                while pointer >= sum && at + 1 < population {
                    at += 1;
                    sum += 1.0 / (at as f64 + 1.0).sqrt();
                }
                out.push(at);
            }
            drawn(draws.shuffle(&mut out))?;
            Ok(out)
        }
    }
}

struct Problem<'a> {
    n: usize,
    lo: Vec<f64>,
    hi: Vec<f64>,
    integer: &'a [bool],
}

impl Problem<'_> {
    fn whole(&self, d: usize) -> bool {
        self.integer.get(d).copied().unwrap_or(false)
    }
}

/// Constraints for all rows, then f for the feasible ones; (f calls, constraint calls).
fn judge(
    n: usize,
    f: &mut Batch,
    g: &mut Option<&mut Batch>,
    points: &[f64],
    values: &mut [f64],
    violations: &mut [f64],
) -> (u64, u64) {
    let rows = values.len();
    if rows == 0 {
        return (0, 0);
    }
    values.fill(f64::NAN);
    let Some(g) = g else {
        violations.fill(0.0);
        f(points, values);
        return (rows as u64, 0);
    };
    violations.fill(f64::NAN);
    g(points, violations);
    for v in violations.iter_mut() {
        *v = if v.is_finite() { v.max(0.0) } else { f64::INFINITY };
    }
    let feasible: Vec<usize> = (0..rows).filter(|&r| violations[r] == 0.0).collect();
    if !feasible.is_empty() {
        let mut packed = Vec::with_capacity(feasible.len() * n);
        for &r in &feasible {
            packed.extend_from_slice(&points[r * n..(r + 1) * n]);
        }
        let mut out = vec![f64::NAN; feasible.len()];
        f(&packed, &mut out);
        for (&r, v) in feasible.iter().zip(out) {
            values[r] = v;
        }
    }
    (feasible.len() as u64, rows as u64)
}

/// Genetic algorithm on a box; `constraint` returns a violation per point (<= 0: feasible).
#[allow(clippy::too_many_arguments)]
pub fn minimize_ga(
    x0: Option<&[f64]>,
    lower: &[f64],
    upper: &[f64],
    options: &GaOptions,
    source: DrawSource,
    f: &mut Batch,
    mut constraint: Option<&mut Batch>,
    cancel: &mut Cancel,
) -> Result<Solution, Error> {
    let n = lower.len();
    check_bounds(n, lower, upper, true)?;
    if !options.integer.is_empty() && options.integer.len() != n {
        return Err(Error::BadLength("integer"));
    }
    let mut p = Problem { n, lo: lower.to_vec(), hi: upper.to_vec(), integer: &options.integer };
    for d in 0..n {
        if p.whole(d) {
            // + 0.0: no negative zero
            p.lo[d] = lower[d].ceil() + 0.0;
            p.hi[d] = upper[d].floor() + 0.0;
            let most = (1u64 << 53) as f64;
            if p.lo[d] > p.hi[d] || p.lo[d] < -most || p.hi[d] > most {
                return Err(Error::BadBounds(d));
            }
        }
    }
    if let Some(x) = x0 {
        check_start(x, lower, upper)?;
        if let Some(d) = (0..n).find(|&d| p.whole(d) && x[d].fract() != 0.0) {
            return Err(Error::StartOutside(d));
        }
    }
    let limits = &options.limits;
    limits.check()?;
    let size = options.population.unwrap_or((10 * n).clamp(50, 200));
    if size < 2 {
        return Err(Error::BadOption("population"));
    }
    if size > MAX_CELLS / n {
        return Err(Error::TooLarge);
    }
    let elite = options.elite.unwrap_or(size.div_ceil(20));
    if elite == 0 || elite >= size {
        return Err(Error::BadOption("elite"));
    }
    check_selection(options.selection)?;
    let crossed = probability(options.crossover_fraction, "crossover_fraction")?;
    let mutated = probability(options.mutation_probability.unwrap_or(1.0 / n as f64), "mutation_probability")?;
    match options.crossover {
        Crossover::Blend(a) if !(0.0..=10.0).contains(&a) => return Err(Error::BadOption("blend alpha")),
        Crossover::Sbx(e) if !(0.0..=1000.0).contains(&e) => return Err(Error::BadOption("sbx eta")),
        _ => {}
    }
    match options.mutation {
        Mutation::Polynomial(e) if !(0.0..=1000.0).contains(&e) => return Err(Error::BadOption("mutation eta")),
        Mutation::Power(e) if !(e > 0.0 && e <= 1000.0) => return Err(Error::BadOption("mutation power")),
        _ => {}
    }
    if !(options.integer_power > 0.0 && options.integer_power <= 1000.0) {
        return Err(Error::BadOption("integer_power"));
    }
    let max_evals = limits.max_evals.unwrap_or(u64::MAX);
    let max_generations = limits.max_generations.unwrap_or(100 * n as u64);
    let most = max_generations.min((max_evals / (size - elite) as u64).saturating_add(1));
    let mut progress = Progress::new(options.stall, options.tol, most)?;
    if max_evals < size as u64 {
        return Err(Error::BadOption("max_evals below one generation"));
    }
    let mut draws = Draws::new(source)?;

    let mut points = vec![0.0; size * n];
    let mut meter = Meter::default();
    let ready = (|| {
        for (i, row) in points.chunks_exact_mut(n).enumerate() {
            meter.check(n, cancel)?;
            for d in 0..n {
                row[d] = match x0 {
                    Some(x0) if i == 0 => x0[d],
                    _ => {
                        let u = drawn(draws.uniform())?;
                        if p.whole(d) {
                            p.lo[d] + (u * (p.hi[d] - p.lo[d] + 1.0)).floor()
                        } else {
                            p.lo[d] + u * (p.hi[d] - p.lo[d])
                        }
                        .min(p.hi[d])
                    }
                };
            }
        }
        Ok(())
    })();
    if let Err(stop) = ready {
        return Ok(unstarted(x0.unwrap_or(&p.lo), stop));
    }
    if cancel() {
        return Ok(unstarted(x0.unwrap_or(&p.lo), Stop::Cancelled));
    }

    let mut values = vec![0.0; size];
    let mut violations = vec![0.0; size];
    let mut table = Table::new(limits.table_rows);
    let (mut evals, mut constraint_evals, mut generations) = (0u64, 0u64, 0u64);
    // members up to here are elites with known values
    let mut known = 0;
    let mut stops = Vec::new();
    let mut top;
    loop {
        let (a, b) =
            judge(n, f, &mut constraint, &points[known * n..], &mut values[known..], &mut violations[known..]);
        evals += a;
        constraint_evals += b;
        generations += 1;
        let ranks: Vec<Rank> = values.iter().zip(&violations).map(|(&f, &v)| rank(v, f)).collect();
        top = first(&ranks);
        let best = if ranks[top].0 == 0 { values[top] } else { f64::INFINITY };
        let (gen_best, gen_median) = summary(&values);
        table.push(Row {
            run: 0,
            generation: generations,
            evals,
            best,
            gen_best,
            gen_median,
            spread: diversity(&p, &points),
            aux: violations.iter().filter(|&&v| v == 0.0).count() as f64,
        });
        if limits.hit(best) {
            stops.push(Stop::Target);
        }
        if progress.stalled(best) {
            stops.push(Stop::Stall);
        }
        if evals.saturating_add((size - elite) as u64) > max_evals {
            stops.push(Stop::MaxEvals);
        }
        if generations >= max_generations {
            stops.push(Stop::MaxGenerations);
        }
        if cancel() {
            stops.push(Stop::Cancelled);
        }
        if !stops.is_empty() {
            break;
        }
        let order = match ranked(size, |i, j| ranks[i].order(&ranks[j]), cancel) {
            Ok(order) => order,
            Err(stop) => {
                stops.push(stop);
                break;
            }
        };
        let mut next = Vec::with_capacity(size * n);
        for &i in &order[..elite] {
            next.extend_from_slice(&points[i * n..(i + 1) * n]);
        }
        let member = |r: usize| &points[order[r] * n..(order[r] + 1) * n];
        let pairs = (size - elite).div_ceil(2);
        let mut meter = Meter::default();
        let bred = (|| {
            let parents = select(options.selection, size, 2 * pairs, &mut draws, &mut meter, cancel)?;
            for pair in parents.chunks_exact(2) {
                meter.check(16 * n, cancel)?;
                let (mut a, mut b) = (member(pair[0]).to_vec(), member(pair[1]).to_vec());
                if drawn(draws.uniform())? < crossed {
                    drawn(cross(&p, options.crossover, &mut a, &mut b, &mut draws))?;
                }
                for child in [&mut a, &mut b] {
                    if next.len() < size * n {
                        drawn(mutate(&p, options, mutated, child, &mut draws))?;
                        next.extend_from_slice(child);
                    }
                }
            }
            Ok(())
        })();
        if let Err(stop) = bred {
            stops.push(stop);
            break;
        }
        for (v, w) in [(&mut values, f64::NAN), (&mut violations, 0.0)] {
            let kept: Vec<f64> = order[..elite].iter().map(|&i| v[i]).collect();
            v.fill(w);
            v[..elite].copy_from_slice(&kept);
        }
        points = next;
        known = elite;
    }
    let feasible = violations[top] == 0.0 && values[top].is_finite();
    let (table, table_truncated) = table.finish();
    let mut solution = Solution {
        x: points[top * n..(top + 1) * n].to_vec(),
        f: if feasible { values[top] } else { f64::INFINITY },
        violation: violations[top],
        evals,
        constraint_evals,
        generations,
        stops,
        runs: vec![],
        table,
        table_truncated,
        mean: vec![],
        polish: None,
    };
    if let Some(polish) = &limits.polish {
        let mut poll =
            |points: &[f64], v: &mut [f64], w: &mut [f64]| judge(n, f, &mut constraint, points, v, w);
        polish.run(&mut solution, &p.lo, &p.hi, p.integer, &mut poll, cancel);
    }
    Ok(solution)
}

/// Mean over the coordinates with u > l of (max - min)/(u - l).
fn diversity(p: &Problem, points: &[f64]) -> f64 {
    let mut lo = points[..p.n].to_vec();
    let mut hi = lo.clone();
    for row in points.chunks_exact(p.n) {
        for d in 0..p.n {
            lo[d] = lo[d].min(row[d]);
            hi[d] = hi[d].max(row[d]);
        }
    }
    let wide: Vec<f64> =
        (0..p.n).filter(|&d| p.hi[d] > p.lo[d]).map(|d| (hi[d] - lo[d]) / (p.hi[d] - p.lo[d])).collect();
    wide.iter().sum::<f64>() / wide.len().max(1) as f64
}

/// Draws the same number of uniforms whatever the bounds are, also for l = u.
fn cross(p: &Problem, kind: Crossover, a: &mut [f64], b: &mut [f64], draws: &mut Draws) -> Option<()> {
    for d in 0..p.n {
        let (l, u) = (p.lo[d], p.hi[d]);
        match kind {
            Crossover::Scattered => {
                if draws.uniform()? >= 0.5 {
                    std::mem::swap(&mut a[d], &mut b[d]);
                }
            }
            Crossover::Blend(alpha) => {
                let (u1, u2) = (draws.uniform()?, draws.uniform()?);
                (a[d], b[d]) = (blend(a[d], b[d], l, u, alpha, u1), blend(a[d], b[d], l, u, alpha, u2));
            }
            Crossover::Sbx(eta) => {
                if draws.uniform()? < 0.5 {
                    let (low, high) = sbx(a[d], b[d], l, u, eta, draws.uniform()?);
                    (a[d], b[d]) = if a[d] <= b[d] { (low, high) } else { (high, low) };
                }
            }
        }
    }
    Some(())
}

fn mutate(p: &Problem, options: &GaOptions, probability: f64, x: &mut [f64], draws: &mut Draws) -> Option<()> {
    for d in 0..p.n {
        let (l, u) = (p.lo[d], p.hi[d]);
        if draws.uniform()? < probability && u > l {
            x[d] = match (p.whole(d), options.mutation) {
                (false, Mutation::Polynomial(eta)) => polynomial_mutation(x[d], l, u, eta, draws.uniform()?),
                (false, Mutation::Power(e)) => power_mutation(x[d], l, u, e, draws.uniform()?, draws.uniform()?),
                (true, _) => {
                    power_mutation(x[d], l, u, options.integer_power, draws.uniform()?, draws.uniform()?)
                }
            };
        }
        if p.whole(d) && x[d].fract() != 0.0 {
            let up = if draws.uniform()? < 0.5 { 0.0 } else { 1.0 };
            x[d] = (x[d].floor() + up).max(l).min(u) + 0.0;
        }
    }
    Some(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PermMutation {
    /// Exchange two entries.
    Swap,
    /// Reverse the part between two entries.
    Inversion,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PermOptions {
    pub population: Option<usize>,
    pub elite: Option<usize>,
    pub selection: Selection,
    pub crossover_fraction: f64,
    pub mutation: PermMutation,
    /// Per child.
    pub mutation_probability: f64,
    pub stall: usize,
    pub tol: f64,
    /// The polish must be `None`.
    pub limits: Limits,
}

impl Default for PermOptions {
    fn default() -> Self {
        PermOptions {
            population: None,
            elite: None,
            selection: Selection::Tournament(2),
            crossover_fraction: 0.8,
            mutation: PermMutation::Inversion,
            mutation_probability: 0.2,
            stall: 50,
            tol: 1e-6,
            limits: Limits::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct PermSolution {
    pub order: Vec<u32>,
    /// +inf if no finite value was seen.
    pub f: f64,
    pub evals: u64,
    pub generations: u64,
    pub stops: Vec<Stop>,
    /// `spread` is 0 and `aux` the number of finite values.
    pub table: Vec<Row>,
    pub table_truncated: bool,
}

/// Genetic algorithm over the permutations of 0..n-1; `f` gets rows of n entries.
pub fn ga_permutation(
    n: usize,
    start: Option<&[u32]>,
    options: &PermOptions,
    source: DrawSource,
    f: &mut dyn FnMut(&[u32], &mut [f64]),
    cancel: &mut Cancel,
) -> Result<PermSolution, Error> {
    if n == 0 {
        return Err(Error::Empty);
    }
    // (an entry is a u32)
    if n > MAX_CELLS.min(u32::MAX as usize) {
        return Err(Error::TooLarge);
    }
    let start: Vec<u32> = match start {
        Some(s) if s.len() != n => return Err(Error::BadLength("start")),
        Some(s) if !is_permutation(s) => return Err(Error::BadOption("start is not a permutation")),
        Some(s) => s.to_vec(),
        None => (0..n as u32).collect(),
    };
    let limits = &options.limits;
    limits.check()?;
    if limits.polish.is_some() {
        return Err(Error::BadOption("polish of a permutation"));
    }
    let size = options.population.unwrap_or((10 * n).clamp(50, 200));
    if size < 2 {
        return Err(Error::BadOption("population"));
    }
    if size > MAX_CELLS / n {
        return Err(Error::TooLarge);
    }
    let elite = options.elite.unwrap_or(size.div_ceil(20));
    if elite == 0 || elite >= size {
        return Err(Error::BadOption("elite"));
    }
    check_selection(options.selection)?;
    let crossed = probability(options.crossover_fraction, "crossover_fraction")?;
    let mutated = probability(options.mutation_probability, "mutation_probability")?;
    let max_evals = limits.max_evals.unwrap_or(u64::MAX);
    let max_generations = limits.max_generations.unwrap_or(100 * n as u64);
    let most = max_generations.min((max_evals / (size - elite) as u64).saturating_add(1));
    let mut progress = Progress::new(options.stall, options.tol, most)?;
    if max_evals < size as u64 {
        return Err(Error::BadOption("max_evals below one generation"));
    }
    let mut draws = Draws::new(source)?;
    let mut solution = PermSolution {
        order: start.clone(),
        f: f64::INFINITY,
        evals: 0,
        generations: 0,
        stops: vec![],
        table: vec![],
        table_truncated: false,
    };
    let mut points = Vec::with_capacity(size * n);
    points.extend_from_slice(&start);
    let mut meter = Meter::default();
    for _ in 1..size {
        if let Err(stop) = meter.check(n, cancel) {
            solution.stops.push(stop);
            return Ok(solution);
        }
        let at = points.len();
        points.extend(0..n as u32);
        if draws.shuffle(&mut points[at..]).is_none() {
            solution.stops.push(Stop::DrawsExhausted);
            return Ok(solution);
        }
    }
    if cancel() {
        solution.stops.push(Stop::Cancelled);
        return Ok(solution);
    }
    let mut values = vec![f64::NAN; size];
    let mut table = Table::new(limits.table_rows);
    let mut known = 0;
    loop {
        f(&points[known * n..], &mut values[known..]);
        solution.evals += (size - known) as u64;
        solution.generations += 1;
        let ranks: Vec<Rank> = values.iter().map(|&v| rank(0.0, v)).collect();
        let top = first(&ranks);
        if values[top].is_finite() && values[top] < solution.f {
            solution.f = values[top];
            solution.order.copy_from_slice(&points[top * n..(top + 1) * n]);
        }
        let (gen_best, gen_median) = summary(&values);
        table.push(Row {
            run: 0,
            generation: solution.generations,
            evals: solution.evals,
            best: solution.f,
            gen_best,
            gen_median,
            spread: 0.0,
            aux: values.iter().filter(|v| v.is_finite()).count() as f64,
        });
        let stops = &mut solution.stops;
        if limits.hit(solution.f) {
            stops.push(Stop::Target);
        }
        if progress.stalled(solution.f) {
            stops.push(Stop::Stall);
        }
        if solution.evals.saturating_add((size - elite) as u64) > max_evals {
            stops.push(Stop::MaxEvals);
        }
        if solution.generations >= max_generations {
            stops.push(Stop::MaxGenerations);
        }
        if cancel() {
            stops.push(Stop::Cancelled);
        }
        if !stops.is_empty() {
            break;
        }
        let order = match ranked(size, |i, j| ranks[i].order(&ranks[j]), cancel) {
            Ok(order) => order,
            Err(stop) => {
                stops.push(stop);
                break;
            }
        };
        let member = |r: usize| &points[order[r] * n..(order[r] + 1) * n];
        let mut next = Vec::with_capacity(size * n);
        for r in 0..elite {
            next.extend_from_slice(member(r));
        }
        let mut meter = Meter::default();
        let bred = (|| {
            let parents = select(options.selection, size, 2 * (size - elite).div_ceil(2), &mut draws, &mut meter, cancel)?;
            for pair in parents.chunks_exact(2) {
                meter.check(16 * n, cancel)?;
                let (a, b) = (member(pair[0]), member(pair[1]));
                let mut children = [a.to_vec(), b.to_vec()];
                if drawn(draws.uniform())? < crossed {
                    let (i, j) = (drawn(draws.index(n))?, drawn(draws.index(n))?);
                    let (i, j) = (i.min(j), i.max(j));
                    children = [ox(a, b, i, j), ox(b, a, i, j)];
                }
                for mut child in children {
                    if next.len() == size * n {
                        break;
                    }
                    if drawn(draws.uniform())? < mutated {
                        let (i, j) = (drawn(draws.index(n))?, drawn(draws.index(n))?);
                        match options.mutation {
                            PermMutation::Swap => child.swap(i, j),
                            PermMutation::Inversion => child[i.min(j)..=i.max(j)].reverse(),
                        }
                    }
                    next.extend_from_slice(&child);
                }
            }
            Ok(())
        })();
        if let Err(stop) = bred {
            stops.push(stop);
            break;
        }
        let kept: Vec<f64> = order[..elite].iter().map(|&i| values[i]).collect();
        values.fill(f64::NAN);
        values[..elite].copy_from_slice(&kept);
        points = next;
        known = elite;
    }
    (solution.table, solution.table_truncated) = table.finish();
    Ok(solution)
}

#[cfg(test)]
mod tests {
    use crate::{ranked, Stop};

    /// The sort in parts is the standard library's stable sort, on both sides of a part's length, and can be ended.
    #[test]
    fn ranked_is_a_stable_sort() {
        for n in [0, 1, 2, 1000, 65536, 65537, 131072, 200_001] {
            let key: Vec<u64> = (0..n as u64).map(|i| i.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52).collect();
            let mut want: Vec<usize> = (0..n).collect();
            want.sort_by(|&i, &j| key[i].cmp(&key[j]));
            assert_eq!(ranked(n, |i, j| key[i].cmp(&key[j]), &mut || false), Ok(want), "{n}");
        }
        assert_eq!(ranked(1 << 19, |i, j| j.cmp(&i), &mut || true), Err(Stop::Cancelled));
    }
}
