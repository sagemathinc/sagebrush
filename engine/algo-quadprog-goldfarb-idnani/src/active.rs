//! The method: [SS] Algorithm 1, with the refinement and the checks described in SPEC.md.
//!
//! Units. Everything is multiplied by one power of two `scale` (x, u, a and b are homogeneous together), and the normal
//! of constraint i is used as v_i = c_i 2^-e_i, with multiplier u_i 2^e_i. Both changes are exact.

use crate::columns::Columns;
use crate::dw::{doubt, shift, Acc, Accs};
use crate::factor::{Factored, Pair, BLOCK};
use crate::num::{axpy, dot, exponent, ldexp, norm};
use crate::{outside, poll, Cancel, Certificate, Error, Options, Problem, Solution, Status, MAX_SPREAD};

/// c_i'x is computed in working precision to n eps norm(c_i) norm(x), n <= `MAX_N`: what is closer to 0 than this needs more.
const CLOSE: f64 = 1e-11;
/// Constraints priced between two cancel checks.
const CHUNK: usize = 256;
/// A violation below TINY * (sum_j |c_ij x_j| + |b_i|) is rounding.
const TINY: f64 = 1.0 / (1u64 << 46) as f64;
/// Both may grow by this factor when the objective stands still.
const LOOSE_MAX: f64 = 4096.0;
/// Before the refinement a violation below TINY * (sum_j |c_ij| s_j) X is rounding too, where s_j is the natural unit of x_j
/// and X the size of the solution in these units (`Run::size`); after it FINE takes the place of TINY: the refined x has two
/// words, 106 bits.
const FINE: f64 = 1.0 / (1u128 << 95) as f64;
/// The same once x has been refined to two words: 2 eps. (Rounding x to doubles may violate a constraint by eps/2 of its size.)
const SETTLED: f64 = 2.0 * f64::EPSILON;
/// Tolerance of the final check for `Optimal`, relative to the terms of each row: 4 eps, whatever n and m are.
const ACCEPT: f64 = 4.0 * f64::EPSILON;
/// Part of sqrt(g_jj) X that counts among the terms of entry j of G x - a - C u, X = max_k sqrt(g_kk) |x_k| or, if that is smaller, `Data::small`:
/// with ACCEPT 2^-82 of it. The refinement is good to about 2^-106 of the whole of x, which says nothing about a row whose own terms are all below
/// that. `small`, because beside an unknown of 1e40 the whole of x would excuse any error of those of size 1.
const WHOLE: f64 = 1.0 / (1u64 << 32) as f64;
/// The tolerance of the entry, for `Tolerable`.
const TOLERABLE: f64 = 1e-10;
/// The entries of the refined x and u below this part of the largest one may be nothing but rounding.
const NOTHING: f64 = 1.0 / (1u128 << 90) as f64;
/// |(C w)_j| up to this part of the sum of its terms is the rounding of w and of the data.
const SLIP: f64 = 64.0 * f64::EPSILON;
/// An infeasibility vector is believed when it excludes this many times the current size of x (once, if no step can be made).
const REACH: f64 = 1e6;
/// Violated constraints that no step can satisfy, though infeasibility isn't shown: after so many of them the method gives up.
const OPEN: usize = 20;
/// J and R satisfy J'A = [R; 0] to this part: the rounding of all updates since they were formed.
const DRIFT: f64 = 1e-12;
/// Largest `gap_ratio` of `Optimal` and of `Tolerable`.
const GAP: f64 = 1e-10;
const GAP_TOLERABLE: f64 = 1e-6;
/// Largest `sensitivity` of `Optimal` and of `Tolerable`.
const MOVE: f64 = 1e-6;
const MOVE_TOLERABLE: f64 = 1e-3;
/// `sensitivity` compares each unknown with its own size and this part of the largest one.
const FLOOR: f64 = 1e-6;
/// 2^-960: products of two numbers from here on have an error term that f64 holds exactly.
const FAINT: f64 = f64::from_bits((1023 - 960) << 52);

pub struct Data<'a> {
    n: usize,
    m: usize,
    me: usize,
    c: Columns<'a>,
    /// Euclidean norms of the c_i.
    norm: Vec<f64>,
    /// 2^-e_i
    unit: Vec<f64>,
    /// sum_j |c_ij| s_j, with s_j the unit of x_j
    span: Vec<f64>,
    a: Vec<f64>,
    b: Vec<f64>,
    /// log2 of `scale`
    shift: i32,
    /// The size of the data as an objective, after scaling: the largest a_j^2 / g_jj, and b_i^2 / sum_j (c_ij^2 / g_jj) for each i.
    size: f64,
    sides: Vec<f64>,
    /// The smallest of the nonzero |a_j| / sqrt(g_jj) and |b_i| / sqrt(sum_j (c_ij^2 / g_jj)), after scaling.
    small: f64,
    /// The smallest nonzero |c_ij|, at most 1.
    least: f64,
}

impl<'a> Data<'a> {
    pub fn check(n: usize, p: &Problem) -> Result<(), Error> {
        let m = p.b.len();
        if p.a.len() != n || p.me > m {
            return Err(Error::Dimension);
        }
        p.c.check(n, m)?;
        if p.a.iter().chain(p.b).any(|v| !v.is_finite()) {
            return Err(Error::NotFinite);
        }
        if p.a.iter().chain(p.b).any(|&v| outside(v)) {
            return Err(Error::Range);
        }
        Ok(())
    }

    fn new(f: &Factored, p: &Problem<'a>, cancel: Cancel) -> Result<Data<'a>, Error> {
        let (n, m) = (f.n, p.b.len());
        let mut d = Data { n, m, me: p.me, c: p.c, norm: vec![0.0; m], unit: vec![1.0; m], span: vec![0.0; m], a: Vec::new(), b: Vec::new(), shift: 0, size: 0.0, sides: Vec::new(), small: f64::INFINITY, least: 1.0 };
        let root: Vec<f64> = f.diag.iter().map(|g| g.sqrt()).collect();
        let mut across = vec![0.0; m];
        let mut top = p.a.iter().zip(&f.unit).fold(0.0f64, |t, (v, s)| t.max(v.abs() * s));
        for i in 0..m {
            if i % CHUNK == 0 {
                poll(cancel)?;
            }
            let (mut sum, mut big, mut scaled, mut span, mut bad, mut far, mut over) = (0.0, 0.0f64, 0.0f64, 0.0, false, false, 0.0);
            d.c.each(n, i, |j, v| {
                bad |= !v.is_finite();
                far |= outside(v);
                d.least = if v != 0.0 { d.least.min(v.abs()) } else { d.least };
                sum += v * v;
                big = big.max(v.abs());
                scaled = scaled.max(v.abs() * f.unit[j]);
                span += v.abs() * f.unit[j];
                over += (v / root[j]) * (v / root[j]);
            });
            if bad {
                return Err(Error::NotFinite);
            }
            if far {
                return Err(Error::Range);
            }
            if big > 0.0 {
                d.norm[i] = f64::sqrt(sum);
                d.span[i] = span;
                across[i] = f64::sqrt(over);
                d.unit[i] = ldexp(1.0, -exponent(scaled));
                top = top.max(p.b[i].abs() * d.unit[i]);
            }
        }
        if top > 0.0 {
            d.shift = -exponent(top);
        }
        // the squares of these are the size of the data in `gap_ratio`
        let apart = |v: f64, s: f64| v != 0.0 && ldexp(v.abs() * s, d.shift) < 1.0 / MAX_SPREAD;
        if p.a.iter().zip(&f.unit).any(|(&v, &s)| apart(v, s)) || (0..m).any(|i| d.norm[i] > 0.0 && apart(p.b[i], d.unit[i])) {
            return Err(Error::Range);
        }
        d.a = p.a.iter().map(|&v| ldexp(v, d.shift)).collect();
        d.b = p.b.iter().map(|&v| ldexp(v, d.shift)).collect();
        let free = d.a.iter().zip(&root).map(|(a, r)| a / r);
        d.size = free.fold(0.0f64, |t, v| t.max(v * v));
        d.sides = d.b.iter().zip(&across).map(|(b, t)| if *t > 0.0 { (b / t) * (b / t) } else { 0.0 }).collect();
        d.small = d.sides.iter().map(|v| v.sqrt()).chain(d.a.iter().zip(&root).map(|(a, r)| a.abs() / r)).filter(|v| *v > 0.0).fold(f64::INFINITY, f64::min);
        Ok(d)
    }

    /// v_i as a dense vector.
    fn normal(&self, i: usize) -> Vec<f64> {
        let mut v = vec![0.0; self.n];
        self.c.each(self.n, i, |j, c| v[j] = c * self.unit[i]);
        v
    }
}

/// A constraint and its entry of w, in two words and the units of [`Data::unit`].
type Entry2 = (usize, f64, f64);

/// What became of a constraint that was to enter.
enum Entry {
    Added,
    /// Dependent on the working set and satisfied up to rounding.
    Aside,
    /// Violated, dependent on n constraints of the working set, but the vector proves too little.
    Open,
    Infeasible(Certificate),
    Limit,
}

struct Run<'a> {
    f: &'a Factored<'a>,
    d: &'a Data<'a>,
    cancel: Cancel<'a>,
    pair: Pair,
    /// x + low
    x: Vec<f64>,
    low: Vec<f64>,
    /// G^-1 a
    start: Vec<f64>,
    /// The working set, its multipliers u + ulow, and sum_j |v_ij| row_j for each member.
    set: Vec<usize>,
    u: Vec<f64>,
    ulow: Vec<f64>,
    weight: Vec<f64>,
    member: Vec<bool>,
    /// The constraint that was entering when the limit was reached, and its multiplier.
    pending: Option<(usize, f64)>,
    /// Violated only by rounding at the current x: the list, and a flag for each constraint, so that `price` needs one pass.
    aside: Vec<usize>,
    resting: Vec<bool>,
    /// Violation, stationarity, gap ratio and sensitivity of the answer.
    measured: Option<[f64; 4]>,
    /// The final check has failed once, and J and R were formed anew.
    failed: bool,
    /// Factor of TINY and SETTLED, 1 unless the objective stands still.
    loose: f64,
    /// Objective, by increments, and the number of steps in a row that did not change it.
    value: f64,
    still: usize,
    added: usize,
    dropped: usize,
    changes: usize,
    limit: usize,
}

/// The directions of [SS] eq. (15) for an entering normal.
struct Directions {
    d: Vec<f64>,
    r: Vec<f64>,
    rlow: Vec<f64>,
    /// |d2|
    len: f64,
    /// Bounds of the entries of R (r - r*), r* the exact coefficients, and of what |d2| can be when the normal depends on the working
    /// set exactly. Known when `refined`: PROVENANCE.md, "Dependence".
    slip: Vec<f64>,
    zero: f64,
    /// Size of the terms that cancel in d2 when the normal depends on the working set.
    noise: f64,
    refined: bool,
}

pub fn run(f: &Factored, p: &Problem, o: &Options) -> Result<Solution, Error> {
    // (first, while the room that L had is in one piece: J fits it, and needs no further n^2)
    let pair = Pair::new(&f.j0, f.n);
    let d = &Data::new(f, p, o.cancel)?;
    let (n, m) = (d.n, d.m);
    let x = pair.combine(0, &pair.project(&d.a)); // G^-1 a = J J'a
    let mut s = Run {
        f,
        d,
        cancel: o.cancel,
        pair,
        x,
        low: vec![0.0; n],
        start: Vec::new(),
        set: Vec::new(),
        u: Vec::new(),
        ulow: Vec::new(),
        weight: Vec::new(),
        member: vec![false; m],
        pending: None,
        aside: Vec::new(),
        resting: vec![false; m],
        measured: None,
        failed: false,
        loose: 1.0,
        value: 0.0,
        still: 0,
        added: 0,
        dropped: 0,
        changes: 0,
        limit: o.max_changes.unwrap_or_else(|| n.saturating_add(m).saturating_mul(20).saturating_add(1000)),
    };
    s.refine()?;
    s.start = s.x.clone();
    s.value = -0.5 * dot(&d.a, &s.x);
    let mut dependent = Vec::new();
    let mut status = Status::Optimal;
    let mut certificate = None;
    // zero columns: 0 >= b_i or 0 = b_i, decided by b_i alone
    for i in (0..m).filter(|&i| d.norm[i] == 0.0) {
        if p.b[i] > 0.0 || (i < d.me && p.b[i] < 0.0) {
            let mut w = vec![0.0; m];
            w[i] = p.b[i].signum();
            certificate = Some(Certificate { w, margin: p.b[i].abs(), radius: f64::INFINITY });
            status = Status::Infeasible;
            break;
        }
        if i < d.me {
            dependent.push(i);
        }
    }
    // the equations, in the order given
    let mut equations = (0..d.me).filter(|&i| d.norm[i] > 0.0);
    let mut settled = false; // refined since the last change, all signs right
    let mut open = 0;
    let mut chased = vec![false; m];
    let mut failed = Vec::new();
    while status == Status::Optimal {
        let next = match equations.next() {
            Some(i) => Some(i),
            None => match failed.pop() {
                Some(i) => Some(i),
                None => s.price(settled)?,
            },
        };
        if let Some(i) = next {
            settled = false;
            match s.enter(i)? {
                Entry::Added => {}
                Entry::Aside if i < d.me => dependent.push(i),
                Entry::Aside => s.put_aside(i),
                Entry::Open => {
                    if i < d.me {
                        dependent.push(i);
                    }
                    s.put_aside(i);
                    open += 1;
                    if open == OPEN {
                        s.clamp();
                        s.measured = None;
                        status = Status::Inaccurate;
                    }
                }
                Entry::Limit => status = Status::Limit,
                Entry::Infeasible(c) => {
                    certificate = Some(c);
                    status = Status::Infeasible;
                }
            }
        } else if !settled {
            s.settle()?;
            settled = true;
        } else if s.accurate(&mut failed)? {
            break;
        } else if let Some(&i) = failed.iter().find(|&&i| i >= d.me && i < m && !s.member[i] && !chased[i]) {
            // violated, but by less than `price` can tell from rounding: tried once. A member that fails can't enter again
            chased[i] = true;
            failed = vec![i];
        } else if !s.failed && !s.measured.is_some_and(|m| m[0] <= ACCEPT && m[1] <= ACCEPT && m[2] <= GAP) {
            // a large `sensitivity` alone lies in the data: J and R formed anew don't change it
            failed.clear();
            s.rebuild()?;
            (s.failed, settled) = (true, false);
        } else {
            let [v, s, gap, shaky] = s.measured.unwrap_or([f64::NAN; 4]);
            status = if v <= TOLERABLE && s <= TOLERABLE && gap <= GAP_TOLERABLE && shaky <= MOVE_TOLERABLE { Status::Tolerable } else { Status::Inaccurate };
        }
    }
    dependent.sort_unstable();
    s.finish(status, certificate, dependent)
}

impl Run<'_> {
    /// a + sum_i u_i c_i - G x, entry by entry, in doubled precision.
    fn residual(&self) -> Result<Accs, Error> {
        let (n, d) = (self.d.n, self.d);
        let mut r = Accs::new(n);
        let minus: Vec<f64> = self.x.iter().map(|v| -v).collect();
        let minus_low: Vec<f64> = self.low.iter().map(|v| -v).collect();
        self.f.apply(&minus, &minus_low, &mut r, self.cancel)?;
        for (s, &a) in r.0.iter_mut().zip(&d.a) {
            s.add_product(a, 1.0, 0.0);
        }
        for (k, &i) in self.set.iter().enumerate() {
            if k % BLOCK == 0 {
                poll(self.cancel)?;
            }
            let (u, low) = (self.u[k] * d.unit[i], self.ulow[k] * d.unit[i]);
            d.c.each(n, i, |j, c| r.0[j].add_product(c, u, low));
        }
        if let Some((i, u)) = self.pending {
            d.c.each(n, i, |j, c| r.0[j].add_product(c, u * d.unit[i], 0.0));
        }
        Ok(r)
    }

    /// X: the largest |x_j| / s_j, |a_j| s_j or |c_ij u_i| s_j up to a factor 2, in the units in which G has diagonal
    /// entries near 1.
    fn size(&self) -> f64 {
        let each = self.x.iter().zip(&self.d.a).zip(&self.f.unit);
        let top = self.u.iter().fold(0.0f64, |t, u| t.max(u.abs()));
        each.fold(top, |t, ((x, a), s)| t.max(x.abs() / s).max(a.abs() * s))
    }

    /// v_i'x - b_i 2^-e_i (value, size)
    fn slack(&self, i: usize) -> (f64, f64) {
        let s = self.d.c.slack(self.d.n, i, &self.x, &self.low, self.d.b[i]);
        (s.value() * self.d.unit[i], s.size * self.d.unit[i])
    }

    /// Iterative refinement of the solution of the working-set problem: G x - A u = a, A'x = b_A ([SS] eq. (8)), with
    /// residuals in doubled precision.
    fn refine(&mut self) -> Result<(), Error> {
        let mut last = f64::INFINITY;
        // small beside G^-1 a, where the method starts. An x far smaller than that needs more: after a failed final check only the corrections decide
        let enough = if self.failed { 0.0 } else { 1e-31 * norm(&self.pair.project(&self.d.a)) };
        for _ in 0..10 {
            poll(self.cancel)?;
            let r1: Vec<f64> = self.residual()?.0.iter().map(|s| s.value()).collect();
            let r2: Vec<f64> = self.set.iter().map(|&i| -self.slack(i).0).collect();
            let (dx, du, size) = self.pair.correct(&r1, &r2);
            if size.is_nan() || size > 0.5 * last {
                break;
            }
            shift(&mut self.x, &mut self.low, 1.0, &dx);
            shift(&mut self.u, &mut self.ulow, 1.0, &du);
            last = size;
            if size <= enough {
                break;
            }
        }
        Ok(())
    }

    /// Refines, and drops inequalities whose multiplier turns out negative.
    fn settle(&mut self) -> Result<(), Error> {
        for round in 0.. {
            self.refine()?;
            let low = (0..self.set.len()).filter(|&k| self.set[k] >= self.d.me && self.u[k] < 0.0);
            let Some(k) = low.min_by(|&a, &b| self.u[a].total_cmp(&self.u[b])) else { break };
            if round < 50 && self.changes < self.limit {
                self.drop(k);
                self.wake();
            } else {
                (self.u[k], self.ulow[k]) = (0.0, 0.0);
                self.clamp();
                break;
            }
        }
        Ok(())
    }

    fn clamp(&mut self) {
        for (k, &i) in self.set.iter().enumerate() {
            if i >= self.d.me && self.u[k] < 0.0 {
                (self.u[k], self.ulow[k]) = (0.0, 0.0);
            }
        }
    }

    fn put_aside(&mut self, i: usize) {
        self.aside.push(i);
        self.resting[i] = true;
    }

    /// x has moved: the constraints put aside count again.
    fn wake(&mut self) {
        for i in self.aside.drain(..) {
            self.resting[i] = false;
        }
    }

    fn drop(&mut self, k: usize) {
        self.pair.delete(k);
        self.member[self.set.remove(k)] = false;
        self.u.remove(k);
        self.ulow.remove(k);
        self.weight.remove(k);
        self.dropped += 1;
        self.changes += 1;
    }

    /// J and R again from the data.
    fn rebuild(&mut self) -> Result<(), Error> {
        self.pair.restart(&self.f.j0);
        for (k, &i) in self.set.iter().enumerate() {
            poll(self.cancel)?;
            let d = self.pair.project(&self.d.normal(i));
            let z = self.pair.combine(k, &d[k..]);
            self.pair.insert(&d, &z);
        }
        Ok(())
    }

    /// The entering rule, [SS] eq. (19), for inequalities: the largest violation over norm(c_i), smallest index first.
    /// `settled`: x has two words; then every constraint that working precision can't clear is evaluated in doubled precision.
    fn price(&self, settled: bool) -> Result<Option<usize>, Error> {
        let d = self.d;
        let (tiny, floor) = if settled { (self.loose * SETTLED, FINE * self.size()) } else { (self.loose * TINY, TINY * self.size()) };
        let reach = norm(&self.x);
        let mut cand: Vec<(f64, usize)> = Vec::new();
        let mut from = d.me;
        while from < d.m {
            poll(self.cancel)?;
            let to = (from + CHUNK).min(d.m);
            for (i, s) in (from..to).zip(d.c.times(d.n, from, to, &self.x)) {
                let s = s - d.b[i];
                if d.norm[i] == 0.0 || self.member[i] || self.resting[i] {
                    continue;
                }
                if settled {
                    if s <= CLOSE * (d.norm[i] * reach + d.b[i].abs()) {
                        let (s, size) = self.slack(i);
                        if s < -tiny * size - floor * d.span[i] * d.unit[i] {
                            cand.push((s / (d.norm[i] * d.unit[i]), i));
                        }
                    }
                } else if s < 0.0 {
                    cand.push((s / d.norm[i], i));
                }
            }
            from = to;
        }
        let order = |p: &(f64, usize), q: &(f64, usize)| p.0.total_cmp(&q.0).then(p.1.cmp(&q.1));
        let mut first = (0..cand.len()).min_by(|&p, &q| order(&cand[p], &cand[q]));
        let mut tries = 0;
        while let Some(at) = first {
            let i = cand.swap_remove(at).1;
            if settled {
                return Ok(Some(i));
            }
            let (s, size) = self.slack(i);
            if s < -tiny * size - floor * d.span[i] * d.unit[i] {
                return Ok(Some(i));
            }
            // mostly the first one is taken; the others are sorted only when it isn't, the best at the end
            if tries == 0 {
                cand.sort_unstable_by(|p, q| order(q, p));
            }
            tries += 1;
            if tries % CHUNK == 0 {
                poll(self.cancel)?;
            }
            first = cand.len().checked_sub(1);
        }
        Ok(None)
    }

    fn directions(&self, v: &[f64], weight: f64) -> Result<Directions, Error> {
        let k = self.set.len();
        let d = self.pair.project(v);
        let mut r = d[..k].to_vec();
        self.pair.back(&mut r);
        let len = norm(&d[k..]);
        let noise = weight + r.iter().zip(&self.weight).map(|(r, w)| r.abs() * w).sum::<f64>();
        let mut out = Directions { d, rlow: vec![0.0; k], r, len, slip: Vec::new(), zero: 0.0, noise, refined: false };
        if k > 0 && out.len <= 1e-6 * noise {
            self.refine_directions(v, &mut out)?;
        }
        Ok(out)
    }

    /// r and d2 again from the remainder v - A r in doubled precision: J2'(v - A r) = J2'v, because J2'A = 0.
    /// The remainder no longer contains the terms that cancel.
    fn refine_directions(&self, v: &[f64], out: &mut Directions) -> Result<(), Error> {
        let k = self.set.len();
        let mut last = f64::INFINITY;
        // the rounding of the remainder, seen through J'
        let floor = doubt(k + 1) * out.noise;
        for round in 0.. {
            let mut rest: Vec<Acc> = v.iter().map(|&v| Acc { head: v, ..Acc::default() }).collect();
            for (l, &i) in self.set.iter().enumerate() {
                if l % BLOCK == 0 {
                    poll(self.cancel)?;
                }
                let (r, low) = (-out.r[l] * self.d.unit[i], -out.rlow[l] * self.d.unit[i]);
                self.d.c.each(self.d.n, i, |j, c| rest[j].add_product(c, r, low));
            }
            let terms: Vec<f64> = rest.iter().zip(v).map(|(s, v)| s.size + v.abs()).collect();
            let rest: Vec<f64> = rest.iter().map(|s| s.value()).collect();
            let mut p = self.pair.project(&rest);
            let size = norm(&p[..k]);
            // `size` measures the r this remainder was formed with, so nothing is assumed about the conditioning of R
            out.slip = self.pair.project_abs(k, &terms).iter().zip(&p).map(|(t, p)| 2.0 * doubt(k + 1) * t + 2.0 * p.abs()).collect();
            out.zero = 2.0 * floor + DRIFT * size;
            if size.is_nan() || size > 0.5 * last {
                break;
            }
            last = size;
            out.len = norm(&p[k..]);
            out.d[k..].copy_from_slice(&p[k..]);
            if round == 5 || size <= floor {
                break;
            }
            p.truncate(k);
            self.pair.back(&mut p);
            shift(&mut out.r, &mut out.rlow, 1.0, &p);
        }
        out.refined = true;
        Ok(())
    }

    /// The inner loop of [SS] Algorithm 1 for constraint i.
    fn enter(&mut self, i: usize) -> Result<Entry, Error> {
        let (n, equation) = (self.d.n, i < self.d.me);
        let v = self.d.normal(i);
        let weight: f64 = v.iter().zip(&self.f.row).map(|(v, r)| v.abs() * r).sum();
        let mut mult = 0.0; // the entering multiplier
        self.changes += 1;
        loop {
            poll(self.cancel)?;
            if self.changes > self.limit {
                self.pending = Some((i, if equation { mult } else { mult.max(0.0) }));
                return Ok(Entry::Limit);
            }
            let k = self.set.len();
            let mut dir = self.directions(&v, weight)?;
            let (s, _) = self.slack(i);
            // primal limit, [SS] eq. (24); negative for an equation violated from above (Remark 4.3)
            let full = |len: f64| if equation { -s / len / len } else { (-s / len / len).max(0.0) };
            let mut t2 = if k == n || (k > 0 && dir.len <= 64.0 * f64::EPSILON * dir.noise) { f64::INFINITY } else { full(dir.len) };
            let mut t1 = self.blocking(&dir); // none while equations enter
            if t1.0.is_infinite() && t2.is_infinite() {
                if !dir.refined {
                    self.refine_directions(&v, &mut dir)?;
                    t1 = self.blocking(&dir);
                }
                if t1.0.is_infinite() {
                    match self.stuck(i, &dir)? {
                        Entry::Infeasible(c) => return Ok(Entry::Infeasible(c)),
                        // the remainder is no rounding, and far from 0 compared with what the vector would have to prove
                        Entry::Open if k < n && dir.len > dir.zero => t2 = full(dir.len),
                        other => {
                            // v = A r: the multiplier moves to the working set
                            let r = dir.r;
                            shift(&mut self.u, &mut self.ulow, mult, &r);
                            return Ok(if matches!(other, Entry::Aside) { Entry::Aside } else { Entry::Open });
                        }
                    }
                }
            }
            // x has overflowed: the comparisons below would take this for a constraint that blocks, and drop it
            if t2.is_nan() {
                return Err(Error::Range);
            }
            let t = if t2 <= t1.0 { t2 } else { t1.0 };
            poll(self.cancel)?;
            let z = self.pair.combine(k, &dir.d[k..]);
            // (J has n^2 entries, and each product with it or change of it reads them all)
            poll(self.cancel)?;
            // [SS] eqs. (21) and (25)
            shift(&mut self.x, &mut self.low, t, &z);
            shift(&mut self.u, &mut self.ulow, -t, &dir.r);
            let gain = t * (0.5 * t + mult) * dir.len * dir.len;
            mult += t;
            self.value += gain;
            self.wake();
            if t2 <= t1.0 {
                self.clamp();
                self.pair.insert(&dir.d, &z);
                self.set.push(i);
                self.member[i] = true;
                self.u.push(mult);
                self.ulow.push(0.0);
                self.weight.push(weight);
                self.added += 1;
                self.stalling(gain);
                return Ok(Entry::Added);
            }
            self.drop(t1.1);
            self.clamp();
        }
    }

    /// The dual limit, [SS] eq. (23), and the position that attains it.
    fn blocking(&self, dir: &Directions) -> (f64, usize) {
        let floor = TINY * dir.r.iter().fold(1.0f64, |t, r| t.max(r.abs()));
        let mut best = (f64::INFINITY, 0);
        for (k, &r) in dir.r.iter().enumerate() {
            if self.set[k] >= self.d.me && r > floor && self.u[k] / r < best.0 {
                best = (self.u[k] / r, k);
            }
        }
        best
    }

    /// No step is possible: v_i = A r with r <= 0 on inequalities. `Infeasible` with a certificate ([SS] Prop. 5.3),
    /// `Aside` when the violation is rounding (their Remark 5.2), `Open` when neither can be shown.
    fn stuck(&self, i: usize, dir: &Directions) -> Result<Entry, Error> {
        let d = self.d;
        // (constraint, entry of w in two words)
        let mut w: Vec<Entry2> = vec![(i, 1.0, 0.0)];
        w.extend(self.set.iter().zip(dir.r.iter().zip(&dir.rlow)).map(|(&l, (&r, &low))| if l >= d.me && r >= 0.0 { (l, 0.0, 0.0) } else { (l, -r, -low) }));
        // b_i - b_A'r: what constraint i asks for beyond the working set
        let mut margin = Acc::default();
        margin.add_product(d.b[i] * d.unit[i], 1.0, 0.0);
        let mut side: Vec<f64> = self.set.iter().map(|&l| d.b[l] * d.unit[l]).collect();
        side.iter().zip(dir.r.iter().zip(&dir.rlow)).for_each(|(&b, (&r, &low))| margin.add_product(b, -r, -low));
        // It is known up to b_A'(r - r*) = (R^-T b_A)'R (r - r*), entry by entry, and its own rounding, whatever its size: PROVENANCE.md, "Dependence".
        self.pair.forward(&mut side);
        let reach = |y: &[f64]| 2.0 * y.iter().zip(&dir.slip).map(|(y, s)| y.abs() * s).sum::<f64>();
        let unsure = reach(&side) + doubt(w.len()) * margin.size;
        if margin.value().abs() <= self.loose * SETTLED * margin.size || (i >= d.me && margin.value() < 0.0) {
            return Ok(Entry::Aside);
        }
        // the same against the terms of the constraint at x: nothing to step for
        let (s, size) = self.slack(i);
        if s.abs() <= self.loose * SETTLED * size {
            return Ok(Entry::Aside);
        }
        let sign = if i < d.me { margin.value().signum() } else { 1.0 };
        if margin.value().abs() <= unsure {
            return Ok(Entry::Aside);
        }
        if let Some(c) = self.proof(i, w.clone(), sign)? {
            return Ok(Entry::Infeasible(c));
        }
        // Entries that are only rounding stand alone in the rows of C w where the others cancel: the same tests without them.
        // Entry l of r is known up to |R^-T e_l|'slip. A true entry left out shows in C w, so that no false proof comes of it.
        let top = w.iter().fold(0.0f64, |t, v| t.max(v.1.abs()));
        for l in 0..self.set.len() {
            if w[l + 1].1.abs() <= f64::EPSILON * top {
                poll(self.cancel)?;
                side.fill(0.0);
                side[l] = 1.0;
                self.pair.forward(&mut side);
                if w[l + 1].1.abs() <= reach(&side) {
                    w[l + 1].1 = 0.0;
                }
            }
        }
        w.retain(|v| v.1 != 0.0);
        Ok(self.proof(i, w, sign)?.map_or(Entry::Open, Entry::Infeasible))
    }

    /// The certificate `sign` * w, if it can be believed.
    fn proof(&self, i: usize, mut w: Vec<Entry2>, sign: f64) -> Result<Option<Certificate>, Error> {
        let d = self.d;
        // in the caller's units, the largest entry of w in [1, 2)
        let top = w.iter().fold(0.0f64, |t, v| t.max((v.1 * d.unit[v.0]).abs()));
        for (l, v, low) in &mut w {
            let by = sign * d.unit[*l];
            (*v, *low) = (ldexp(*v * by, -exponent(top)), ldexp(*low * by, -exponent(top)));
        }
        // a product that vanishes would make C w look smaller than it is
        if w.iter().any(|v| v.1 != 0.0 && v.1.abs() * d.least < FAINT) {
            return Ok(None);
        }
        let step = self.slack(i).0.abs();
        let largest = self.x.iter().fold(0.0f64, |t, x| t.max(x.abs()));
        // for w in `words` words: b'w, bounds of |(C w)_j| and of b'w, and what C w must be small against: x, and the step that
        // would satisfy constraint i alone.
        let judge = |words: f64| {
            let (mut margin, mut sums) = (Acc::default(), Accs::new(d.n));
            for (k, &(l, v, low)) in w.iter().enumerate() {
                if k % CHUNK == 0 {
                    poll(self.cancel)?;
                }
                let low = (words - 1.0) * low;
                margin.add_product(d.b[l], v, low);
                d.c.each(d.n, l, |j, c| sums.0[j].add_product(c, v, low));
            }
            let slip = |s: &Acc| if s.lost == 0.0 { 0.0 } else { doubt(w.len()).max(2f64.powi(-90)) * s.size };
            let bound: Vec<f64> = sums.0.iter().map(|s| s.value().abs() + slip(s)).collect();
            let sure = margin.value() - slip(&margin);
            let local: f64 = bound.iter().zip(self.x.iter().zip(&self.f.unit)).map(|(e, (x, s))| e * (x.abs() + s * step)).sum();
            Ok((margin, sums, bound, sure, local))
        };
        // In two words w may show far more than when rounded, for which C w is no smaller than the rounding.
        let (_, _, bound, sure, local) = judge(2.0)?;
        let proved = self.set.len() == d.n && sure > 0.0 && sure >= REACH * local && sure >= REACH * largest * bound.iter().sum::<f64>();
        let (margin, sums, bound, sure, local) = judge(1.0)?;
        // with n constraints in the working set there is no other way out
        let free = self.set.len() == d.n;
        let enough = if free { 1.0 } else { REACH };
        // (C w)_j must be the rounding of its own terms: a small coefficient alone in its row is no rounding
        let rounding = free || sums.0.iter().zip(&bound).all(|(s, e)| *e <= SLIP * s.size);
        if sure > FAINT && (proved || rounding && sure >= enough * local) {
            let mut full = vec![0.0; d.m];
            w.iter().for_each(|&(l, v, _)| full[l] = v);
            let total: f64 = bound.iter().sum();
            let limit = if total == 0.0 { f64::INFINITY } else { f64::MAX };
            let radius = sure / total * (1.0 - 1e-12);
            // the vector speaks about max |x_j|: useless when a larger |x_j| is already there
            if proved || radius >= enough * largest {
                let margin = ldexp(margin.value(), -d.shift);
                return Ok(Some(Certificate { w: full, margin, radius: ldexp(radius, -d.shift).min(limit) }));
            }
        }
        Ok(None)
    }

    /// Counts full steps that leave the objective where it is; after many of them a larger violation counts as rounding.
    fn stalling(&mut self, gain: f64) {
        if gain > 2f64.powi(-50) * self.value.abs() {
            self.still = 0;
        } else {
            self.still += 1;
            if self.still > 50 + 2 * self.d.n {
                self.still = 0;
                self.loose = (self.loose * 16.0).min(LOOSE_MAX);
            }
        }
    }

    /// (violation, stationarity) of the rounded x and u, relative as in [`Solution`]: each row against its own terms, those of the stationarity
    /// also against WHOLE of the size of G and x or of the smallest datum.
    /// `failed` receives the rows above ACCEPT: i for constraint i, m + j for entry j of the stationarity.
    fn measure(&self, failed: &mut Vec<usize>) -> Result<(f64, f64), Error> {
        let d = self.d;
        let mut ratio = |at: usize, v: f64, size: f64| {
            let q = if v == 0.0 { 0.0 } else { v / size };
            if q > ACCEPT {
                failed.push(at);
            }
            q
        };
        let reach = norm(&self.x);
        let (mut worst, mut still) = (0.0f64, 0.0f64);
        for i in 0..d.m {
            if i % CHUNK == 0 {
                poll(self.cancel)?;
            }
            let both = i < d.me || self.member[i];
            // the rounding of c_i'x is below n 2^-52 of its size: only close cases need more
            let s = d.c.one(d.n, i, &self.x) - d.b[i];
            if both || s <= CLOSE * (d.norm[i] * reach + d.b[i].abs()) {
                let s = d.c.slack(d.n, i, &self.x, &self.low, d.b[i]);
                let v = if both { s.value().abs() } else { (-s.value()).max(0.0) };
                worst = worst.max(ratio(i, v, s.size));
            }
        }
        let root = |j: usize| self.f.diag[j].sqrt();
        let whole = WHOLE * self.x.iter().enumerate().fold(0.0f64, |t, (j, x)| t.max(root(j) * x.abs())).min(d.small);
        for (j, s) in self.residual()?.0.iter().enumerate() {
            still = still.max(ratio(d.m + j, s.value().abs(), s.size + whole * root(j)));
        }
        Ok((worst, still))
    }

    /// Entries of x and u so small that a product with the data would vanish, and at most NOTHING of the largest, become 0; the final check follows.
    fn fade(&mut self) {
        let (tiny, f, least) = (NOTHING * self.size(), self.f, self.d.least.min(self.f.least));
        for ((x, low), unit) in self.x.iter_mut().zip(&mut self.low).zip(&f.unit) {
            if x.abs() <= tiny * unit && x.abs() * least < FAINT {
                (*x, *low) = (0.0, 0.0);
            }
        }
        for ((u, low), &i) in self.u.iter_mut().zip(&mut self.ulow).zip(&self.set) {
            if u.abs() <= tiny && u.abs() * self.d.unit[i] * self.d.least < FAINT {
                (*u, *low) = (0.0, 0.0);
            }
        }
    }

    /// Measures the answer that would be returned, x and u rounded, and keeps the two words.
    /// Where an exact value is 0 the refined one is of the order of 1e-32 of the others, which is wrong beside terms that are all
    /// as small. Such entries in rows that fail are set to 0 if that helps. No tolerance is involved: the same test follows.
    fn accurate(&mut self, failed: &mut Vec<usize>) -> Result<bool, Error> {
        self.fade();
        let zero = (vec![0.0; self.d.n], vec![0.0; self.set.len()]);
        let kept = (std::mem::replace(&mut self.low, zero.0), std::mem::replace(&mut self.ulow, zero.1));
        failed.clear();
        let (mut v, mut s) = self.measure(failed)?;
        let tiny = NOTHING * self.size();
        // an entry set to 0 may leave another row with nothing but rounding: a few rounds, and the best of them
        let mut best = (self.x.clone(), self.u.clone(), failed.clone());
        for _ in 0..4 {
            if failed.is_empty() {
                break;
            }
            for &at in failed.iter() {
                let (x, unit) = (&mut self.x, &self.f.unit);
                let mut clear = |j: usize| x[j] = if x[j].abs() <= tiny * unit[j] { 0.0 } else { x[j] };
                if at < self.d.m {
                    self.d.c.each(self.d.n, at, |j, c| if c != 0.0 { clear(j) });
                } else {
                    (0..self.d.n).for_each(clear);
                    self.u.iter_mut().filter(|u| u.abs() <= tiny).for_each(|u| *u = 0.0);
                }
            }
            failed.clear();
            let (v1, s1) = self.measure(failed)?;
            // an answer that still fails is no reason to give up entries, which can be right: beside an unknown of 1e30 those of size 1 are as small
            if v1.max(s1) < v.max(s) && v1.max(s1) <= TOLERABLE {
                best = (self.x.clone(), self.u.clone(), failed.clone());
                (v, s) = (v1, s1);
            }
        }
        (self.x, self.u, *failed) = best;
        (self.low, self.ulow) = kept;
        self.x.iter().zip(&mut self.low).filter(|(x, _)| **x == 0.0).for_each(|(_, low)| *low = 0.0);
        self.u.iter().zip(&mut self.ulow).filter(|(u, _)| **u == 0.0).for_each(|(_, low)| *low = 0.0);
        let (gap, shaky) = (self.gap_ratio()?, self.sensitivity()?);
        self.measured = Some([v, s, gap, shaky]);
        Ok(v <= ACCEPT && s <= ACCEPT && gap <= GAP && shaky <= MOVE)
    }

    /// (sum |u_i (c_i'x - b_i)| + r'G^-1 r / 2) / (size of the data + |objective|) for the rounded x and u, r = G x - a - C u.
    /// The other tests are relative to terms that contain x and u; this one isn't, and stops an answer that is only large.
    /// Of the constraints only the working set counts for the size of the data: a far bound that isn't active must not excuse anything.
    fn gap_ratio(&mut self) -> Result<f64, Error> {
        let (n, k) = (self.d.n, self.set.len());
        let kept = (std::mem::replace(&mut self.low, vec![0.0; n]), std::mem::replace(&mut self.ulow, vec![0.0; k]));
        let mut sum = 0.0;
        for (i, u) in self.set.iter().copied().zip(self.u.iter().copied()).chain(self.pending) {
            poll(self.cancel)?;
            let s = self.d.c.slack(n, i, &self.x, &self.low, self.d.b[i]);
            sum += (s.value().abs() + if s.lost == 0.0 { 0.0 } else { doubt(n + 1) * s.size }) * self.d.unit[i] * u.abs();
        }
        let r = self.residual()?.0.iter().map(|s| s.value()).collect();
        let rest = energy(self.f, &self.pair, r, self.cancel)?;
        let value = self.objective()?.value().abs();
        (self.low, self.ulow) = kept;
        let top = sum + 0.5 * rest;
        let size = self.set.iter().fold(self.d.size, |t, &i| t.max(self.d.sides[i]));
        Ok(if top == 0.0 { 0.0 } else { top / (size + value) })
    }

    /// How far x moves when the side of each constraint of the working set moves by eps t_i, t_i = sum_j |c_ij| (|x_j| + |x0_j|) + |b_i| with x0 = G^-1 a,
    /// in the direction of the sign of its multiplier: the largest |dx_j| / (|x_j| + FLOOR max_k (|x_k|, |x0_k|)), all in units of 1 / sqrt(g_jj).
    /// Then (x - x0)'G dx = sum_i |u_i| eps t_i, so huge multipliers can't hide behind a small dx. A u_i with |u_i| t_i up to eps times the largest such product
    /// counts as 0 and its side stays: it adds nothing to that sum, and its sign may be rounding.
    fn sensitivity(&self) -> Result<f64, Error> {
        let (n, d) = (self.d.n, self.d);
        let none = vec![0.0; n];
        let far: Vec<f64> = self.x.iter().zip(&self.start).map(|(x, s)| x.abs() + s.abs()).collect();
        let terms: Vec<f64> = self.set.iter().map(|&i| d.c.slack(n, i, &far, &none, d.b[i]).size).collect();
        let works: Vec<f64> = self.set.iter().zip(&self.u).zip(&terms).map(|((&i, u), t)| u * d.unit[i] * t).collect();
        let nothing = f64::EPSILON * works.iter().fold(0.0f64, |t, w| t.max(w.abs()));
        let sides: Vec<f64> = works.iter().zip(&terms).map(|(w, t)| if w.abs() <= nothing { 0.0 } else { f64::EPSILON * t * w.signum() }).collect();
        // G dx = C du, c_i'dx = side i: refined like x, because R is known only to the rounding of nearly dependent normals
        let (mut dx, mut low) = (none.clone(), none);
        let (mut du, mut dulow) = (vec![0.0; sides.len()], vec![0.0; sides.len()]);
        let (mut first, mut last) = (0.0, f64::INFINITY);
        for round in 0..10 {
            poll(self.cancel)?;
            let mut rest = Accs::new(n);
            self.f.apply(&dx, &low, &mut rest, self.cancel)?;
            for (k, &i) in self.set.iter().enumerate() {
                if k % BLOCK == 0 {
                    poll(self.cancel)?;
                }
                d.c.each(n, i, |j, c| rest.0[j].add_product(c, -du[k] * d.unit[i], -dulow[k] * d.unit[i]));
            }
            let r1: Vec<f64> = rest.0.iter().map(|s| -s.value()).collect();
            let r2: Vec<f64> = self.set.iter().zip(&sides).map(|(&i, &s)| -d.c.slack(n, i, &dx, &low, s).value() * d.unit[i]).collect();
            let (ex, eu, size) = self.pair.correct(&r1, &r2);
            if size.is_nan() || size > 0.5 * last {
                break;
            }
            shift(&mut dx, &mut low, 1.0, &ex);
            shift(&mut du, &mut dulow, 1.0, &eu);
            first = if round == 0 { size } else { first };
            last = size;
            if size <= 1e-3 * first {
                break;
            }
        }
        if last > 0.1 * first {
            return Ok(f64::INFINITY);
        }
        let root: Vec<f64> = self.f.diag.iter().map(|g| g.sqrt()).collect();
        let top = self.x.iter().zip(&self.start).zip(&root).fold(0.0f64, |t, ((x, s), r)| t.max(r * x.abs()).max(r * s.abs()));
        let each = root.iter().zip(dx.iter().zip(&self.x)).map(|(r, (d, x))| if *d == 0.0 { 0.0 } else { r * d.abs() / (r * x.abs() + FLOOR * top) });
        Ok(each.fold(0.0, |t, v| if v.is_nan() { f64::INFINITY } else { t.max(v) }))
    }

    /// (1/2) x'(G x) - a'x
    fn objective(&self) -> Result<Acc, Error> {
        let mut gx = Accs::new(self.d.n);
        self.f.apply(&self.x, &self.low, &mut gx, self.cancel)?;
        let mut value = Acc::default();
        for (s, (&x, &a)) in gx.0.iter().zip(self.x.iter().zip(&self.d.a)) {
            let (h, l) = s.pair();
            value.add_product(0.5 * x, h, l);
            value.add_product(-a, x, 0.0);
        }
        Ok(value)
    }

    fn finish(mut self, status: Status, certificate: Option<Certificate>, dependent: Vec<usize>) -> Result<Solution, Error> {
        let d = self.d;
        if status == Status::Limit {
            self.refine()?;
            self.clamp();
            self.fade();
        }
        // the answer is x and u rounded: measure that
        self.low.fill(0.0);
        self.ulow.fill(0.0);
        let [violation, stationarity, gap_ratio, sensitivity] = match self.measured {
            Some(v) if matches!(status, Status::Optimal | Status::Tolerable | Status::Inaccurate) => v,
            _ => {
                let (v, s) = self.measure(&mut Vec::new())?;
                [v, s, self.gap_ratio()?, self.sensitivity()?]
            }
        };
        let r: Vec<f64> = self.residual()?.0.iter().map(|s| s.value()).collect();
        let mut gap = Acc::default();
        for (k, &i) in self.set.iter().enumerate() {
            gap.add_product(self.slack(i).0, self.u[k], 0.0);
        }
        if let Some((i, u)) = self.pending {
            gap.add_product(self.slack(i).0, u, 0.0);
        }
        let rest = norm(&self.pair.project(&r));
        gap.add_product(0.5 * rest, rest, 0.0);
        let value = self.objective()?;
        let back = |v: f64| ldexp(v, -d.shift);
        let mut u = vec![0.0; d.m];
        for (k, &i) in self.set.iter().enumerate() {
            u[i] = self.u[k] * d.unit[i];
        }
        if let Some((i, v)) = self.pending {
            u[i] = v * d.unit[i];
        }
        let out = Solution {
            status,
            x: self.x.iter().map(|&v| back(v)).collect(),
            objective: ldexp(value.value(), -2 * d.shift),
            u: u.iter().map(|&v| back(v)).collect(),
            active: self.set.clone(),
            unconstrained: self.start.iter().map(|&v| back(v)).collect(),
            added: self.added,
            dropped: self.dropped,
            dependent,
            violation,
            stationarity,
            gap: ldexp(gap.value(), -2 * d.shift),
            gap_ratio,
            sensitivity,
            certificate,
        };
        // digits lost below the range of f64: then the answer is not the one that was measured
        if self.x.iter().zip(&out.x).chain(u.iter().zip(&out.u)).any(|(&v, &o)| ldexp(o, d.shift) != v) {
            return Err(Error::Range);
        }
        // nor were the rows and the stationarity measured if products of x and u with the data vanished
        let faint = |v: &f64, least: f64| *v != 0.0 && v.abs() * least < FAINT;
        if status != Status::Infeasible && (self.x.iter().any(|x| faint(x, d.least.min(self.f.least))) || u.iter().any(|u| faint(u, d.least))) {
            return Err(Error::Range);
        }
        let finite = out.x.iter().chain(&out.u).chain(&out.unconstrained).chain([&out.objective, &out.gap]).all(|v| v.is_finite());
        if finite {
            Ok(out)
        } else {
            Err(Error::Range)
        }
    }
}

/// r'G^-1 r: [HS] conjugate gradients for G z = r, preconditioned with J J', which is
/// G^-1 up to the rounding of the factorisation. That rounding matters when G is nearly singular; otherwise one or two
/// steps end it. Infinite when G shows a direction without curvature or the steps don't end. The limits 1e-12 and 30: PROVENANCE.md, "`energy`".
fn energy(f: &Factored, pair: &Pair, mut rest: Vec<f64>, cancel: Cancel) -> Result<f64, Error> {
    let n = f.n;
    let mut p = pair.project(&rest);
    let mut rho = dot(&p, &p);
    let (first, mut sum) = (rho, 0.0);
    let mut z = pair.combine(0, &p);
    for _ in 0..30 {
        poll(cancel)?;
        if rho <= 1e-12 * first {
            return Ok(sum);
        }
        let mut gz = Accs::new(n);
        f.apply(&z, &vec![0.0; n], &mut gz, cancel)?;
        let gz: Vec<f64> = gz.0.iter().map(|s| s.value()).collect();
        let bend = dot(&z, &gz);
        if bend.is_nan() || bend <= 0.0 {
            break;
        }
        let step = rho / bend;
        sum += step * rho; // the energy of the error falls by this much: [HS] Theorem 6:1
        axpy(-step, &gz, &mut rest);
        p = pair.project(&rest);
        let next = dot(&p, &p);
        let mut turned = pair.combine(0, &p);
        axpy(next / rho, &z, &mut turned);
        (z, rho) = (turned, next);
    }
    Ok(f64::INFINITY)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Hessian;

    /// The factor may be far from that of G, and G may be indefinite.
    #[test]
    fn energy_with_a_poor_factor() {
        let g = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0];
        let mut f = Factored::new(3, Hessian::Matrix(&g), None).unwrap();
        // G^-1 = [5 -2 1; -2 8 -4; 1 -4 11] / 18
        let run = |f: &Factored, r: &[f64]| energy(f, &Pair::new(&f.j0, 3), r.to_vec(), None).unwrap();
        assert!((run(&f, &[1.0, 1.0, 1.0]) - 14.0 / 18.0).abs() < 1e-14);
        assert_eq!(run(&f, &[0.0; 3]), 0.0);
        f.j0.iter_mut().zip([1.0, 1.0, 1.0, 1e-3, 1e-3, 1e-3, 1e2, 1e2, 1e2]).for_each(|(v, t)| *v *= t);
        assert!((run(&f, &[1.0, 1.0, 1.0]) - 14.0 / 18.0).abs() < 1e-9);
        let bad = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, -2.0];
        f.hess = Hessian::Matrix(&bad);
        assert_eq!(run(&f, &[0.0, 0.0, 1.0]), f64::INFINITY);
    }
}
