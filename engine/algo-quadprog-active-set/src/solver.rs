//! The two phases. Everything here works on the scaled problem; report.rs goes back to the data.

use crate::dense::{absdot, axpy, convexity, dot, dot_abs, inf, mean, norm2, poll, rows_between_polls, rows_times, tmul, Cancel};
use crate::exact::{dot2, ilog2, ldexp, Twice};
use crate::fact::Fact;
use crate::report;
use crate::{Convexity, Error, Inertia, Options, Problem, Side, Solution, Verdict};

const EPS: f64 = f64::EPSILON;
const INF: f64 = f64::INFINITY;

/// A row of the working set.
#[derive(Clone)]
pub enum Item {
    /// constraint j < n (variable) or n + i (row)
    Con(usize, Side),
    /// a temporary constraint (its normal is a former column of Z); not 0: found flat, along a direction of this length
    Temp(f64),
}

pub struct Scaled {
    pub n: usize,
    pub m: usize,
    pub h: Vec<f64>,
    pub g: Vec<f64>,
    pub a: Vec<f64>,
    /// bounds of all n + m constraints
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// x = 2^d xs, row i was multiplied by 2^e
    pub d: Vec<i32>,
    pub e: Vec<i32>,
}

/// Ruiz's scaling of [H A'; A 0] by powers of two.
fn scale(p: &Problem, cancel: Cancel) -> Result<Scaled, Error> {
    let (n, m) = (p.n, p.m);
    let (mut d, mut e) = (vec![0i32; n], vec![0i32; m]);
    let lg = |v: f64| if v == 0.0 { i32::MIN } else { ilog2(v) };
    let sym = |i: usize, j: usize| mean(p.h[i * n + j], p.h[j * n + i]);
    let hl: Vec<i32> = (0..n * n)
        .map(|t| {
            let (v, half) = sym(t / n, t % n);
            if v == 0.0 { i32::MIN } else { ilog2(v) + half }
        })
        .collect();
    let al: Vec<i32> = p.a.iter().map(|&v| lg(v)).collect();
    let often = rows_between_polls(n);
    for _ in 0..12 {
        let mut dm = vec![i32::MIN; n];
        let mut em = vec![i32::MIN; m];
        for i in 0..n {
            if i % often == 0 {
                poll(cancel)?;
            }
            for j in 0..n {
                let t = hl[i * n + j];
                if t != i32::MIN {
                    dm[j] = dm[j].max(t + d[i] + d[j]);
                }
            }
        }
        for i in 0..m {
            if i % often == 0 {
                poll(cancel)?;
            }
            for j in 0..n {
                let t = al[i * n + j];
                if t != i32::MIN {
                    let v = t + e[i] + d[j];
                    dm[j] = dm[j].max(v);
                    em[i] = em[i].max(v);
                }
            }
        }
        let mut moved = false;
        for (x, mx) in d.iter_mut().zip(&dm).chain(e.iter_mut().zip(&em)) {
            if *mx != i32::MIN {
                let s = mx / 2;
                *x = (*x - s).clamp(-900, 900);
                moved |= s != 0;
            }
        }
        if !moved {
            break;
        }
    }
    let mut bad = false;
    // a finite nonzero number must stay one
    let mut keep = |v: f64, k: i32| {
        let r = ldexp(v, k);
        bad |= v.is_finite() && (!r.is_finite() || (v != 0.0 && r == 0.0));
        r
    };
    let mut lo = Vec::with_capacity(n + m);
    let mut hi = Vec::with_capacity(n + m);
    for j in 0..n {
        lo.push(keep(p.l[j], -d[j]));
        hi.push(keep(p.u[j], -d[j]));
    }
    for i in 0..m {
        lo.push(keep(p.cl[i], e[i]));
        hi.push(keep(p.cu[i], e[i]));
    }
    let g: Vec<f64> = (0..n).map(|j| keep(p.g[j], d[j])).collect();
    let mut hs = vec![0.0; n * n];
    let mut a = p.a.to_vec();
    for i in 0..n {
        if i % often == 0 {
            poll(cancel)?;
        }
        for j in 0..n {
            let (v, half) = sym(i, j);
            hs[i * n + j] = ldexp(v, half + d[i] + d[j]);
        }
    }
    for i in 0..m {
        if i % often == 0 {
            poll(cancel)?;
        }
        for j in 0..n {
            a[i * n + j] = ldexp(a[i * n + j], e[i] + d[j]);
        }
    }
    // the squares and sums of the method must stay finite as well
    let big = |v: &[f64]| v.iter().any(|t| t.is_finite() && t.abs() > 1e140 || t.is_nan());
    if bad || big(&hs) || big(&a) || big(&g) || big(&lo) || big(&hi) || hs.iter().chain(&a).any(|t| t.is_infinite()) {
        return Err(Error::Range);
    }
    Ok(Scaled { n, m, h: hs, g, a, lo, hi, d, e })
}

pub struct State<'a> {
    p: &'a Problem<'a>,
    pub s: Scaled,
    opt: Options,
    pub cancel: Cancel<'a>,
    pub f: Fact,
    pub w: Vec<Item>,
    /// in the working set?
    inw: Vec<bool>,
    /// bounds in use: `s.lo`, `s.hi`, or those moved outwards
    lo: Vec<f64>,
    hi: Vec<f64>,
    moved: bool,
    pub x: Vec<f64>,
    /// values of all n + m constraints
    act: Vec<f64>,
    /// largest |x_j| since the path was last forgotten, and ever
    hist: Vec<f64>,
    ever: Vec<f64>,
    forgets: usize,
    tau: Vec<f64>,
    pub iter: usize,
    limit: usize,
    stall: usize,
    seed: u64,
    /// the tolerance for multipliers and the reduced gradient in use: `opt.opt_tol`, or less after an answer was refused
    sharp: f64,
    /// the same for the constraints: `opt.feas_tol`, or less after an answer was refused
    feas: f64,
    pub cvx: Convexity,
    convex: bool,
    /// the last KKT point may still be improved by smaller tolerances, though it can pass the end test
    doubt: bool,
    /// the last corrections did not settle, or f is known to fall from here: x may be wrong in its first digits however small the residual is
    pub rough: bool,
    /// phase 1 found multipliers that prove nothing: from then on only rounding errors count as zero in it, and in the ratio tests
    fine: bool,
    /// Harris's tolerance as a share of `tau`: 1, and less once feasibility was lost by it
    slack: f64,
    /// how often it was lost
    losses: usize,
    /// row sums of |H|
    hsum: Vec<f64>,
    /// row norms of H: |z|'hnorm bounds the terms of z'Hz for a unit vector z, and the effect of rounding errors in z
    hnorm: Vec<f64>,
}

struct Hit {
    c: usize,
    side: Side,
    step: f64,
}

/// What pivoted Cholesky found out about Z'HZ.
struct Curv {
    negative: bool,
    /// a direction of negative curvature in the null space
    dir: Vec<f64>,
}

enum Escape {
    Moved,
    Ray(Vec<f64>),
    Blocked(Hit),
}

pub enum End {
    Kkt { inertia: Inertia, strict: bool, mu: Vec<f64> },
    Ray(Vec<f64>),
    Infeasible(crate::Farkas),
    Limit(bool),
    Lost,
}

impl<'a> State<'a> {
    /// The state at x, with an empty working set.
    fn new(p: &'a Problem<'a>, opt: &Options, cvx: Convexity, s: Scaled, x: Vec<f64>, cancel: Cancel<'a>) -> Self {
        let (n, m) = (p.n, p.m);
        let limit = opt.max_iter.unwrap_or(crate::default_limit(n, m));
        State {
            p,
            lo: s.lo.clone(),
            hi: s.hi.clone(),
            opt: *opt,
            cancel,
            f: Fact::new(n),
            w: Vec::new(),
            inw: vec![false; n + m],
            moved: false,
            hist: x.iter().map(|v| v.abs()).collect(),
            ever: vec![0.0; n],
            forgets: 0,
            x,
            act: vec![0.0; n + m],
            tau: vec![0.0; n + m],
            iter: 0,
            limit,
            stall: 0,
            sharp: opt.opt_tol,
            feas: opt.feas_tol,
            seed: 0x9E37_79B9_7F4A_7C15,
            cvx,
            convex: cvx != Convexity::NotConvex,
            doubt: false,
            rough: false,
            fine: false,
            slack: 1.0,
            losses: 0,
            hnorm: s.h.chunks_exact(n).map(norm2).collect(),
            hsum: s.h.chunks_exact(n).map(|r| r.iter().map(|v| v.abs()).sum()).collect(),
            s,
        }
    }
}

impl State<'_> {
    fn con_dot(&self, c: usize, v: &[f64]) -> f64 {
        let n = self.s.n;
        if c < n {
            v[c]
        } else {
            dot(&self.s.a[(c - n) * n..(c - n + 1) * n], v)
        }
    }

    fn con_qt(&self, c: usize) -> Vec<f64> {
        let n = self.s.n;
        if c < n {
            self.f.qt_unit(c)
        } else {
            self.f.qt(&self.s.a[(c - n) * n..(c - n + 1) * n])
        }
    }

    /// all constraints' normals times v
    fn all_dot(&self, v: &[f64]) -> Vec<f64> {
        let mut r = Vec::with_capacity(self.s.n + self.s.m);
        r.extend_from_slice(v);
        rows_times(&self.s.a, v, self.cancel, &mut r);
        r
    }

    fn mul_h(&self, v: &[f64]) -> Vec<f64> {
        let mut r = Vec::with_capacity(self.s.n);
        rows_times(&self.s.h, v, self.cancel, &mut r);
        r
    }

    fn grad(&self) -> Vec<f64> {
        let mut r = self.mul_h(&self.x);
        axpy(1.0, &self.s.g, &mut r);
        r
    }

    /// The gradient with rounding errors of its result only, not of its terms.
    fn grad2(&self) -> Vec<f64> {
        self.s.h.chunks_exact(self.s.n).zip(&self.s.g).map(|(row, g)| dot2(*g, row, &self.x)).collect()
    }

    /// The largest |xs_j| met since the start.
    pub fn way(&self) -> f64 {
        inf(&self.ever).max(inf(&self.hist)).max(inf(&self.x))
    }

    /// A bound of the gradient terms met since the start.
    pub fn way_grad(&self) -> f64 {
        inf(&self.s.g) + inf(&self.hsum) * self.way()
    }

    fn bound(&self, c: usize, side: Side) -> f64 {
        if side == Side::Upper {
            self.hi[c]
        } else {
            self.lo[c]
        }
    }

    fn side_of(&self, c: usize, upper: bool) -> Side {
        if self.s.lo[c] == self.s.hi[c] {
            Side::Equal
        } else if upper {
            Side::Upper
        } else {
            Side::Lower
        }
    }

    /// Moves x onto the working constraints, recomputes the values and the tolerances.
    fn refresh(&mut self) {
        let n = self.s.n;
        for _ in 0..2 {
            self.snap();
            let mut e: Vec<f64> = self
                .w
                .iter()
                .map(|it| match it {
                    Item::Con(c, side) => self.bound(*c, *side) - self.con_dot(*c, &self.x),
                    Item::Temp(..) => 0.0,
                })
                .collect();
            if inf(&e) == 0.0 {
                break;
            }
            self.f.l_solve(&mut e);
            let dx = self.f.y_times(&e);
            axpy(1.0, &dx, &mut self.x);
        }
        self.snap();
        self.act = self.all_dot(&self.x);
        for (h, x) in self.hist.iter_mut().zip(&self.x) {
            *h = h.max(x.abs());
        }
        let floor = 1e-5 * inf(&self.hist);
        let big: Vec<f64> = self.x.iter().map(|x| x.abs() + floor).collect();
        let often = rows_between_polls(n);
        for c in 0..n + self.s.m {
            if c % often == 0 && (self.cancel)() {
                break;
            }
            let size = if c < n { big[c] } else { absdot(&self.s.a[(c - n) * n..(c - n + 1) * n], &big) };
            self.tau[c] = self.feas * size;
        }
    }

    /// After a long way to a small x the tolerances are those of the way: from here on they are those of this x.
    fn forget(&mut self) -> bool {
        if self.forgets >= 5 || inf(&self.x) == 0.0 || inf(&self.hist) <= 1e3 * inf(&self.x) {
            return false;
        }
        self.forgets += 1;
        for (e, h) in self.ever.iter_mut().zip(&mut self.hist) {
            *e = e.max(*h);
            *h = 0.0;
        }
        self.refresh();
        true
    }

    /// Entries of x that look like rounding errors of the way here become 0, if x is then still a stationary point on the
    /// working constraints by the measure of its own size.
    fn clean(&mut self) {
        let way = self.way();
        let all = inf(&self.x) <= 1e-10 * way;
        let mut x = self.x.clone();
        for j in 0..self.s.n {
            if (all || x[j].abs() <= 1e-10 * self.ever[j].max(self.hist[j])) && self.lo[j] <= 0.0 && self.hi[j] >= 0.0 {
                x[j] = 0.0;
            }
        }
        if x == self.x {
            return;
        }
        for it in &self.w {
            if let Item::Con(c, side) = it {
                let (v, a) = if *c < self.s.n { (x[*c], x[*c].abs()) } else { dot_abs(&self.s.a[(c - self.s.n) * self.s.n..(c - self.s.n + 1) * self.s.n], &x) };
                if (v - self.bound(*c, *side)).abs() > 1e-13 * a {
                    return;
                }
            }
        }
        let old = std::mem::replace(&mut self.x, x);
        let (gr, here) = self.grad_here();
        let zg = (0..self.f.nz).map(|j| dot(self.f.col(j), &gr).abs()).fold(0.0, f64::max);
        if zg > 1e-3 * self.opt.opt_tol * here {
            self.x = old;
            return;
        }
        self.act = self.all_dot(&self.x);
    }

    /// The gradient, and the largest sum of absolute terms in it.
    fn grad_here(&self) -> (Vec<f64>, f64) {
        let mut here = 0.0f64;
        let gr = self
            .s
            .h
            .chunks_exact(self.s.n)
            .zip(&self.s.g)
            .map(|(row, g)| {
                let (v, a) = dot_abs(row, &self.x);
                here = here.max(a + g.abs());
                v + g
            })
            .collect();
        (gr, here)
    }

    fn snap(&mut self) {
        for it in &self.w {
            if let Item::Con(c, side) = it {
                if *c < self.s.n {
                    self.x[*c] = if *side == Side::Upper { self.hi[*c] } else { self.lo[*c] };
                }
            }
        }
    }

    fn violation(&self, c: usize) -> f64 {
        (self.lo[c] - self.act[c]).max(self.act[c] - self.hi[c]).max(0.0)
    }

    /// Below this a constraint's rate of change along p counts as zero.
    fn tiny(&self, p: &[f64]) -> f64 {
        inf(p) * if self.fine { 8.0 * (self.s.n as f64 + 10.0) * EPS } else { 1e-11 }
    }

    /// The first constraint outside the working set that blocks x + t p, t >= 0 (Harris). `skip`: constraints that do not count.
    fn ratio(&self, p: &[f64], ap: &[f64], skip: &dyn Fn(usize) -> bool) -> Option<Hit> {
        let tiny = self.tiny(p);
        let mut tmax = INF;
        let each = |f: &mut dyn FnMut(usize, bool, f64, f64)| {
            for (c, &s) in ap.iter().enumerate() {
                if s.abs() <= tiny || self.inw[c] || skip(c) {
                    continue;
                }
                let b = if s < 0.0 { self.lo[c] } else { self.hi[c] };
                if b.is_finite() {
                    let gap = if s < 0.0 { self.act[c] - b } else { b - self.act[c] };
                    f(c, s > 0.0, gap, s.abs());
                }
            }
        };
        each(&mut |c, _, gap, s| tmax = tmax.min((gap + self.slack * self.tau[c]).max(0.0) / s));
        if tmax == INF {
            return None;
        }
        let mut best: Option<(f64, Hit)> = None;
        each(&mut |c, up, gap, s| {
            let t = gap / s;
            if t <= tmax && best.as_ref().is_none_or(|b| s > b.0) {
                best = Some((s, Hit { c, side: self.side_of(c, up), step: t.max(0.0) }));
            }
        });
        best.map(|b| b.1)
    }

    fn advance(&mut self, t: f64, p: &[f64], ap: &[f64]) {
        axpy(t, p, &mut self.x);
        axpy(t, ap, &mut self.act);
        for (h, x) in self.hist.iter_mut().zip(&self.x) {
            *h = h.max(x.abs());
        }
        if t * inf(p) <= 1e-12 * inf(&self.x) {
            self.stall += 1;
            if self.stall % 30 == 0 && self.losses < 10 {
                self.loosen();
            }
        } else {
            self.stall = 0;
        }
    }

    /// Moves the finite bounds outside the working set outwards, by different amounts below the tolerance.
    fn loosen(&mut self) {
        let xm = inf(&self.hist);
        let xm = if xm > 0.0 { xm } else { 1.0 };
        for c in 0..self.lo.len() {
            if self.inw[c] || self.s.lo[c] == self.s.hi[c] {
                continue;
            }
            for up in [false, true] {
                // xorshift64
                self.seed ^= self.seed << 13;
                self.seed ^= self.seed >> 7;
                self.seed ^= self.seed << 17;
                let u = (self.seed >> 11) as f64 / (1u64 << 53) as f64;
                let t = self.feas * xm * (0.05 + 0.95 * u);
                if up {
                    self.hi[c] = self.s.hi[c] + t;
                } else {
                    self.lo[c] = self.s.lo[c] - t;
                }
            }
        }
        self.moved = true;
    }

    fn tighten(&mut self) {
        self.lo.copy_from_slice(&self.s.lo);
        self.hi.copy_from_slice(&self.s.hi);
        self.moved = false;
        self.stall = 0;
    }

    fn push(&mut self, c: usize, side: Side) {
        self.w.push(Item::Con(c, side));
        self.inw[c] = true;
    }

    fn remove(&mut self, i: usize) -> Item {
        let it = self.w.remove(i);
        if let Item::Con(c, _) = it {
            self.inw[c] = false;
        }
        self.f.del_row(i);
        it
    }

    fn tick(&mut self) -> Result<bool, Error> {
        poll(self.cancel)?;
        if self.iter >= self.limit {
            return Ok(false);
        }
        self.iter += 1;
        Ok(true)
    }

    /// Phase 1. `Some`: the end of the whole computation.
    fn phase1(&mut self) -> Result<Option<End>, Error> {
        let (n, m) = (self.s.n, self.s.m);
        self.f.k = 0;
        self.refresh();
        let mut fresh = true;
        let often = rows_between_polls(n);
        loop {
            let mut gi = vec![0.0; n];
            let mut terms = vec![0.0; n];
            let mut bad = vec![0i8; n + m];
            let mut count = 0usize;
            for c in 0..n + m {
                if c % often == 0 {
                    poll(self.cancel)?;
                }
                if self.inw[c] || self.violation(c) <= self.tau[c] {
                    continue;
                }
                let t = if self.act[c] < self.lo[c] { -1.0 } else { 1.0 };
                bad[c] = t as i8;
                count += 1;
                if c < n {
                    gi[c] += t;
                    terms[c] += 1.0;
                } else {
                    let row = &self.s.a[(c - n) * n..(c - n + 1) * n];
                    axpy(t, row, &mut gi);
                    terms.iter_mut().zip(row).for_each(|(s, a)| *s += a.abs());
                }
            }
            if count == 0 {
                return Ok(None);
            }
            if !self.tick()? {
                return Ok(Some(End::Limit(false)));
            }
            if self.iter % 64 == 0 {
                self.refresh();
            }
            let qg = self.f.qt(&gi);
            let nz = self.f.nz;
            // not relative to `count`: many constraints would hide a small coefficient of one
            let tol = if self.fine { noise_level(n) * inf(&terms) } else { 1e-10f64.max(EPS * count as f64) };
            if inf(&qg[..nz]) <= tol {
                let mu = self.f.multipliers(&qg);
                let mut worst = (tol * 10.0, None);
                for (i, it) in self.w.iter().enumerate() {
                    let wrong = match it {
                        Item::Con(_, Side::Lower) => -mu[i],
                        Item::Con(_, Side::Upper) => mu[i],
                        _ => 0.0,
                    };
                    if wrong > worst.0 {
                        worst = (wrong, Some(i));
                    }
                }
                if let Some(i) = worst.1 {
                    self.remove(i);
                    continue;
                }
                if self.moved || !fresh {
                    // judge by the bounds as given, and by tolerances for this x
                    self.tighten();
                    self.refresh();
                    fresh = true;
                    continue;
                }
                let mut lam = vec![0.0; n + m];
                for (it, &v) in self.w.iter().zip(&mu) {
                    if let Item::Con(c, side) = it {
                        let wrong = (*side == Side::Lower && v < 0.0) || (*side == Side::Upper && v > 0.0);
                        lam[*c] = if wrong { 0.0 } else { v };
                    }
                }
                for c in 0..n + m {
                    if bad[c] != 0 {
                        lam[c] = -f64::from(bad[c]);
                    }
                }
                if let Some(f) = report::farkas(self.p, self, &lam, self.cancel)? {
                    return Ok(Some(End::Infeasible(f)));
                }
                if self.fine {
                    return Ok(Some(End::Lost));
                }
                self.fine = true;
                continue;
            }
            let neg: Vec<f64> = qg[..nz].iter().map(|v| -v).collect();
            let p = self.f.z_times(&neg);
            let ap = self.all_dot(&p);
            // kinks: a violated constraint reaches its bound (the slope grows by |s|), or its far bound (again)
            let hard = self.ratio(&p, &ap, &|c| bad[c] != 0);
            let mut slope = -dot(&neg, &neg);
            let tiny = self.tiny(&p);
            let mut ev: Vec<(f64, usize, bool, f64)> = Vec::new();
            for c in 0..n + m {
                let s = ap[c];
                if bad[c] == 0 || s.abs() <= tiny || (s > 0.0) != (bad[c] < 0) {
                    continue;
                }
                let (near, far) = if s > 0.0 { (self.lo[c], self.hi[c]) } else { (self.hi[c], self.lo[c]) };
                ev.push((((near - self.act[c]) / s).max(0.0), c, s < 0.0, s.abs()));
                if far.is_finite() {
                    ev.push((((far - self.act[c]) / s).max(0.0), c, s > 0.0, s.abs()));
                }
            }
            ev.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            let mut hit = None;
            for (t, c, up, s) in ev {
                if hard.as_ref().is_some_and(|h| h.step <= t) {
                    break;
                }
                slope += s;
                hit = Some(Hit { c, side: self.side_of(c, up), step: t });
                if slope >= 0.0 {
                    break;
                }
            }
            // stopped by the slope, by a hard bound, or (rounding) at the last kink
            let hit = if slope >= 0.0 { hit } else { hard.or(hit) };
            let Some(hit) = hit else {
                // the sum of violations cannot fall for ever: only rounding leads here
                return Ok(Some(End::Lost));
            };
            self.advance(hit.step, &p, &ap);
            fresh = false;
            let qa = self.con_qt(hit.c);
            self.f.add_row(&qa);
            self.push(hit.c, hit.side);
        }
    }

    /// Pivoted Cholesky of Z'HZ. Afterwards the first `f.k` columns of Z carry R, and Z'HZ is positive definite on them; the
    /// remaining Schur complement has no pivot above `cut` times the size of its terms. For a definite H all columns carry R.
    fn curvature(&mut self, cut: f64) -> Result<Curv, Error> {
        let c = self.pivoted(cut)?;
        while self.cvx == Convexity::Definite && self.f.k < self.f.nz {
            poll(self.cancel)?;
            let soft = self.soft(self.f.k);
            if !(soft.delta > 0.0) {
                break;
            }
            self.f.r_append(&soft.r, soft.delta.sqrt());
        }
        Ok(c)
    }

    fn pivoted(&mut self, cut: f64) -> Result<Curv, Error> {
        let (n, nz) = (self.s.n, self.f.nz);
        self.f.k = 0;
        let none = Curv { negative: false, dir: Vec::new() };
        if nz == 0 {
            return Ok(none);
        }
        let hz = tmul(&self.s.h, &self.f.q[..n * nz], n, n, nz, self.cancel);
        poll(self.cancel)?;
        let mut s = tmul(&self.f.q[..n * nz], &hz, n, nz, nz, self.cancel);
        poll(self.cancel)?;
        let mut size: Vec<f64> = (0..nz).map(|j| absdot(self.f.col(j), &self.hnorm)).collect();
        drop(hz);
        // without interchanges first: it is blocked, and enough for well-conditioned definite matrices
        let mut t = s.clone();
        if crate::dense::cholesky(&mut t, nz, self.cancel)?.is_none() && (0..nz).all(|j| t[j + j * nz] * t[j + j * nz] > 1e-6 * size[j]) {
            for j in 0..nz {
                self.f.r[j * n..j * n + j + 1].copy_from_slice(&t[j * nz..j * nz + j + 1]);
            }
            self.f.k = nz;
            return Ok(none);
        }
        drop(t);
        for j in 0..nz {
            for i in 0..j {
                s[j + i * nz] = s[i + j * nz];
            }
        }
        let mut k = 0;
        while k < nz {
            poll(self.cancel)?;
            // the largest pivot relative to its size
            let mut best = (cut, None);
            for j in k..nz {
                let v = s[j + j * nz];
                if v > best.0 * size[j] {
                    best = (v / size[j], Some(j));
                }
            }
            let Some(j) = best.1 else { break };
            if j != k {
                for i in 0..nz {
                    s.swap(i + j * nz, i + k * nz);
                }
                for i in k..nz {
                    s.swap(j + i * nz, k + i * nz);
                }
                size.swap(j, k);
                // R's rows are kept in the columns of s above the pivots: rows 0..k of columns j, k went along
                for i in 0..n {
                    self.f.q.swap(i + j * n, i + k * n);
                }
            }
            let p = s[k + k * nz].sqrt();
            s[k + k * nz] = p;
            for c in k + 1..nz {
                s[k + c * nz] /= p;
            }
            // column k below the pivot is the symmetric copy, scaled
            for i in k + 1..nz {
                s[i + k * nz] = s[k + i * nz];
            }
            let (left, right) = s.split_at_mut((k + 1) * nz);
            let ck = &left[k * nz + k + 1..(k + 1) * nz];
            for c in k + 1..nz {
                let t = ck[c - k - 1];
                size[c] += t * t;
                if t != 0.0 {
                    let col = &mut right[(c - k - 1) * nz + k + 1..(c - k) * nz];
                    axpy(-t, ck, col);
                }
            }
            k += 1;
        }
        for j in 0..k {
            self.f.r[j * n..j * n + j + 1].copy_from_slice(&s[j * nz..j * nz + j + 1]);
        }
        self.f.k = k;
        if k == nz {
            return Ok(none);
        }
        let noise = |a: f64| 8.0 * (n as f64 + 10.0) * EPS * a;
        // the most negative v's v over unit vectors and pairs, relative to its noise
        let mut best = (1.0, 0, 0, 0.0);
        for j in k..nz {
            let v = -s[j + j * nz];
            if v > best.0 * noise(size[j]) {
                best = (v / noise(size[j]).max(f64::MIN_POSITIVE), j, j, 0.0);
            }
        }
        if best.0 <= 1.0 {
            for j in k..nz {
                for i in k..j {
                    let o = s[i + j * nz];
                    let v = 2.0 * o.abs() - s[i + i * nz] - s[j + j * nz];
                    let e = noise(2.0 * (size[i] + size[j]));
                    if v > best.0 * e {
                        best = (v / e.max(f64::MIN_POSITIVE), i, j, if o > 0.0 { -1.0 } else { 1.0 });
                    }
                }
            }
        }
        if best.0 <= 1.0 {
            return Ok(none);
        }
        let (_, i, j, sg) = best;
        let mut v: Vec<f64> = (0..k).map(|t| -(s[t + j * nz] + if i == j { 0.0 } else { sg * s[t + i * nz] })).collect();
        self.f.r_solve(&mut v);
        let mut dir = self.f.z_times(&v);
        axpy(1.0, self.f.col(j), &mut dir);
        if i != j {
            axpy(sg, self.f.col(i), &mut dir);
        }
        let t = 1.0 / inf(&dir);
        dir.iter_mut().for_each(|v| *v *= t);
        Ok(Curv { negative: true, dir })
    }

    /// The null-space columns beyond R become temporary constraints.
    fn add_temps(&mut self) {
        while self.f.nz > self.f.k {
            self.f.freeze_last();
            self.w.push(Item::Temp(0.0));
        }
    }

    fn drop_temps(&mut self) {
        for i in (0..self.w.len()).rev() {
            if matches!(self.w[i], Item::Temp(..)) {
                self.remove(i);
            }
        }
    }

    /// Phase 2, from a feasible x and a working set without temporary constraints. `None`: phase 1 is needed again.
    fn phase2(&mut self) -> Result<Option<End>, Error> {
        self.curvature(1e-10)?;
        self.add_temps();
        // the last deleted constraint, while x has not moved: the direction must not go back through it
        let mut star: Option<(usize, bool)> = None;
        let (mut newton, mut rebuilt) = (0, 0);
        loop {
            if !self.tick()? {
                return Ok(Some(End::Limit(true)));
            }
            if self.iter % 64 == 0 {
                self.refresh();
            }
            let n = self.s.n;
            // the gradient, and the largest sum of absolute terms in it: for this x, and with a share of the way here
            let floor = 1e-5 * inf(&self.hist);
            let (mut here, mut way) = (0.0f64, 0.0f64);
            let mut gr = Vec::with_capacity(n);
            for ((row, g), hs) in self.s.h.chunks_exact(n).zip(&self.s.g).zip(&self.hsum) {
                let (v, a) = dot_abs(row, &self.x);
                gr.push(v + g);
                here = here.max(a + g.abs());
                way = way.max(a + g.abs() + floor * hs);
            }
            let tol = self.sharp * way;
            let qg = self.f.qt(&gr);
            let (nz, k) = (self.f.nz, self.f.k);
            if k == nz {
                // the first steps aim at the rounding level of this x, the later ones at that of the way here
                let goal = if newton < 3 { self.sharp * here } else { tol };
                if inf(&qg[..nz]) > goal && newton < 5 {
                    let mut c: Vec<f64> = qg[..nz].iter().map(|v| -v).collect();
                    self.f.rt_solve(&mut c);
                    self.f.r_solve(&mut c);
                    let p = self.f.z_times(&c);
                    if p.iter().any(|v| !v.is_finite()) {
                        return Ok(Some(End::Lost));
                    }
                    let ap = self.all_dot(&p);
                    match self.ratio(&p, &ap, &|_| false) {
                        Some(h) if h.step < 1.0 => {
                            self.advance(h.step, &p, &ap);
                            let qa = self.con_qt(h.c);
                            self.f.add_row_r(&qa);
                            self.push(h.c, h.side);
                            newton = 0;
                        }
                        _ => {
                            self.advance(1.0, &p, &ap);
                            newton += 1;
                        }
                    }
                    continue;
                }
                if inf(&qg[..nz]) > 1e3 * tol {
                    // Newton steps do not converge: R has lost its accuracy
                    if rebuilt == 3 {
                        return Ok(Some(End::Lost));
                    }
                    rebuilt += 1;
                    newton = 0;
                    self.rebuild()?;
                    continue;
                }
                newton = 0;
                // x is a minimiser on the working set
                let mu = self.f.multipliers(&qg);
                let mut pick = (-1.0, None);
                for (i, it) in self.w.iter().enumerate() {
                    if let Item::Temp(length) = it {
                        // one found flat counts again only when x has moved and its slope with it; the slope is judged as below, against
                        // the length of the direction: otherwise a long one is released and found flat for ever
                        if mu[i].abs() > pick.0 && (*length == 0.0 || mu[i].abs() > 100.0 * tol * length) {
                            pick = (mu[i].abs(), Some(i));
                        }
                    }
                }
                if pick.1.is_none() {
                    pick.0 = tol;
                    for (i, it) in self.w.iter().enumerate() {
                        let wrong = match it {
                            Item::Con(_, Side::Lower) => -mu[i],
                            Item::Con(_, Side::Upper) => mu[i],
                            _ => 0.0,
                        };
                        if wrong > pick.0 {
                            pick = (wrong, Some(i));
                        }
                    }
                }
                let Some(i) = pick.1 else {
                    if self.moved {
                        self.tighten();
                        self.refresh();
                        continue;
                    }
                    self.refresh();
                    self.clean();
                    if self.forget() {
                        if (0..n + self.s.m).any(|c| self.violation(c) > self.tau[c]) {
                            self.drop_temps();
                            return Ok(None);
                        }
                        continue;
                    }
                    if (0..n + self.s.m).any(|c| self.violation(c) > self.tau[c]) {
                        self.lose();
                        return Ok(None);
                    }
                    return self.terminal();
                };
                star = match self.remove(i) {
                    Item::Con(c, side) => Some((c, side == Side::Upper)),
                    Item::Temp(..) => None,
                };
            }
            // Z = [Z1 z], and Z1'HZ1 positive definite
            let soft = self.soft(self.f.nz - 1);
            if soft.delta > soft.noise {
                self.f.r_append(&soft.r, soft.delta.sqrt());
                continue;
            }
            let mut d = soft.d;
            let mut slope = dot(&gr, &d);
            let flat = slope.abs() <= tol * norm2(&d);
            let falls = soft.delta < -soft.noise && !self.convex;
            if flat && !falls {
                // nothing to gain to first or second order on this line
                self.freeze(norm2(&d));
                star = None;
                continue;
            }
            let back = match star {
                Some((c, upper)) if flat => (self.con_dot(c, &d) > 0.0) == upper,
                _ => slope > 0.0,
            };
            if back {
                d.iter_mut().for_each(|v| *v = -*v);
                slope = -slope;
            }
            let ad = self.all_dot(&d);
            let hit = self.ratio(&d, &ad, &|_| false);
            // delta may be a small positive number taken for zero: do not pass the minimiser on the line
            let turn = if soft.delta > 0.0 { -slope / soft.delta } else { INF };
            match hit {
                Some(h) if h.step <= turn => {
                    self.advance(h.step, &d, &ad);
                    if h.step > 0.0 {
                        star = None;
                    }
                    let qa = self.con_qt(h.c);
                    self.f.add_row_r(&qa);
                    self.push(h.c, h.side);
                }
                Some(_) => {
                    self.advance(turn, &d, &ad);
                    self.freeze(norm2(&d));
                    star = None;
                }
                None => {
                    if self.moved {
                        // the ray must be one for the bounds as given, and so must x
                        self.tighten();
                    }
                    self.refresh();
                    self.forget();
                    if (0..n + self.s.m).any(|c| self.violation(c) > self.tau[c]) {
                        self.lose();
                        return Ok(None);
                    }
                    let x = report::original_x(self.p, self);
                    if turn < INF && report::ray(self.p, self, &x, &d, self.cancel)?.is_none() {
                        // not a ray after all: the small curvature is real
                        let t = -dot(&self.grad(), &d) / soft.delta;
                        self.advance(t, &d, &ad);
                        self.freeze(norm2(&d));
                        star = None;
                        continue;
                    }
                    return Ok(Some(End::Ray(d)));
                }
            }
        }
    }

    /// Phase 1 has to run again; the next ratio tests allow smaller violations, in the end none.
    fn lose(&mut self) {
        self.drop_temps();
        self.losses += 1;
        self.slack = if self.losses < 5 { 0.25 * self.slack } else { 0.0 };
    }

    fn freeze(&mut self, length: f64) {
        self.f.freeze_last();
        self.w.push(Item::Temp(length));
    }

    /// The rounding level of d'Hd, d a combination of columns of Z: that of a perturbation of H by some eps of its rows. For a long d
    /// it is far above that of the terms of delta = z'Hz - r'r.
    fn line_noise(&self, d: &[f64]) -> f64 {
        8.0 * (self.s.n as f64 + 10.0) * EPS * absdot(d, &self.hnorm) * norm2(d)
    }

    /// Smaller tolerances after an answer that did not pass the end test. `false`: they are at the rounding level already.
    fn sharpen(&mut self, rows: bool, stat: bool) -> bool {
        let low = 2.0 * (self.s.n as f64 + 10.0) * EPS;
        let mut less = false;
        if !rows && self.feas > low {
            self.feas = (1e-2 * self.feas).max(low);
            less = true;
        }
        if !stat && self.sharp > 1e-15 {
            self.sharp = (1e-3 * self.sharp).max(1e-15);
            less = true;
        }
        less
    }

    /// Hd and d'Hd in twice the working precision, and what of d'Hd rounding errors in d explain: little where Hd is small. For a definite H
    /// every positive value is real. An H that was not decided is taken for one known up to some eps of its diagonal only.
    fn line(&self, d: &[f64]) -> (Vec<f64>, f64, f64) {
        let n = self.s.n;
        // (a sum in twice the working precision takes about eight times as long)
        let often = rows_between_polls(8 * n);
        let hd: Vec<f64> = self.s.h.chunks_exact(n).enumerate().map(|(i, row)| if i % often == 0 && (self.cancel)() { 0.0 } else { dot2(0.0, row, d) }).collect();
        let q = dot2(0.0, d, &hd);
        let e = noise_level(n);
        let left = e * norm2(d) * norm2(&hd) + e * e * absdot(d, &self.hnorm) * norm2(d);
        let left = match self.cvx {
            Convexity::Definite => 0.0,
            Convexity::WithinRounding(_) => left.max(0.25 * (n as f64 + 10.0) * EPS * (0..n).map(|i| d[i] * d[i] * self.s.h[i * n + i]).sum::<f64>()),
            _ => left,
        };
        (hd, q, left)
    }

    /// Column j of Z, z, against the positive definite part: r = R^-T Z1'Hz, delta = z'Hz - r'r, d = z - Z1 R^-1 r.
    fn soft(&self, j: usize) -> Soft {
        let (n, k) = (self.s.n, self.f.k);
        let z = self.f.col(j);
        let hz = self.mul_h(z);
        let mut r: Vec<f64> = (0..k).map(|j| dot(self.f.col(j), &hz)).collect();
        self.f.rt_solve(&mut r);
        let (zz, rr) = (dot(z, &hz), dot(&r, &r));
        // z itself has errors of some eps in every entry, so |z|'|H||z| is too small a measure: x'Hx on z = (1, 1e-17) sees them
        let size = absdot(z, &self.hnorm);
        let mut w: Vec<f64> = r.iter().map(|v| -v).collect();
        self.f.r_solve(&mut w);
        let mut d = self.f.z_times(&w);
        axpy(1.0, z, &mut d);
        let mut noise = 8.0 * (n as f64 + 10.0) * EPS * (size + rr) + self.line_noise(&d);
        let mut delta = zz - rr;
        let old = noise;
        if delta.abs() < 1e3 * noise {
            // the difference has lost its digits: d'Hd once more with twice as many. Where R has small pivots, d itself is wrong too:
            // it is corrected until Z1'Hd is small, and what is left of that is taken off
            for _ in 0..3 {
                let (hd, q, left) = self.line(&d);
                let mut t: Vec<f64> = (0..k).map(|j| dot(self.f.col(j), &hd)).collect();
                self.f.rt_solve(&mut t);
                let (true_delta, rest) = (q - dot(&t, &t), left + 1e-3 * dot(&t, &t));
                if true_delta > rest || (true_delta < -rest && !self.convex) {
                    (delta, noise) = (true_delta, rest);
                } else {
                    (delta, noise) = (true_delta.clamp(-old, old), old);
                }
                // the correction of d would change nothing that counts
                if dot(&t, &t) <= 1e-3 * left {
                    break;
                }
                axpy(1.0, &t, &mut r);
                t.iter_mut().for_each(|v| *v = -*v);
                self.f.r_solve(&mut t);
                axpy(1.0, &self.f.z_times(&t), &mut d);
            }
        }
        Soft { r, delta, noise, d }
    }

    /// New factors from the working set as it stands.
    fn rebuild(&mut self) -> Result<(), Error> {
        self.drop_temps();
        let old = std::mem::take(&mut self.w);
        self.inw.fill(false);
        self.f = Fact::new(self.s.n);
        for it in old {
            if let Item::Con(c, side) = it {
                poll(self.cancel)?;
                self.try_add(c, side);
            }
        }
        self.refresh();
        self.curvature(1e-10)?;
        self.add_temps();
        Ok(())
    }

    /// Adds a constraint if its normal is clearly independent of the working ones.
    fn try_add(&mut self, c: usize, side: Side) -> bool {
        let qa = self.con_qt(c);
        let nz = self.f.nz;
        if nz == 0 || norm2(&qa[..nz]) <= 1e-9 * norm2(&qa) {
            return false;
        }
        self.f.add_row(&qa);
        self.push(c, side);
        true
    }

    /// Is the step a real move, and does f fall by it? The slope is only nearly 0, and may win over a small curvature.
    fn pays(&self, t: f64, d: &[f64], gr: &[f64]) -> bool {
        let (first, second) = (t * dot(gr, d), 0.5 * t * t * dot(d, &self.mul_h(d)));
        t * inf(d) > 1e-8 * inf(&self.x) && first + second < -1e-3 * second.abs()
    }

    /// Follows +-d (slope 0, negative curvature) if one of them leaves x.
    fn escape(&mut self, dir: &[f64], gr: &[f64]) -> Escape {
        let mut blocked = None;
        let first = if dot(gr, dir) > 0.0 { -1.0 } else { 1.0 };
        for sg in [first, -first] {
            let d: Vec<f64> = dir.iter().map(|v| sg * v).collect();
            let ad = self.all_dot(&d);
            match self.ratio(&d, &ad, &|_| false) {
                None => return Escape::Ray(d),
                Some(h) if self.pays(h.step, &d, gr) => {
                    self.advance(h.step, &d, &ad);
                    self.try_add(h.c, h.side);
                    return Escape::Moved;
                }
                Some(h) => {
                    blocked.get_or_insert(h);
                }
            }
        }
        match blocked {
            Some(h) => Escape::Blocked(h),
            None => Escape::Moved,
        }
    }

    /// A_c' of a constraint of the working set, times v, added to y
    fn con_add(&self, c: usize, v: f64, y: &mut [Twice]) {
        let n = self.s.n;
        if c < n {
            y[c].add(v);
        } else {
            y.iter_mut().zip(&self.s.a[(c - n) * n..(c - n + 1) * n]).for_each(|(y, a)| y.add_prod(*a, v));
        }
    }

    /// The stationary point on the working constraints, and the multipliers there: corrections from the residuals of
    ///   Hx + g - A_W' mu = 0 (on the first k columns of Z),  A_W x = b,
    /// computed in twice the working precision for an x that is held as a sum of two doubles. The corrections shrink by a factor of about
    /// eps cond in each round, and the size of the terms does not limit them. The state is not changed.
    fn refine(&self) -> Result<Refined, Error> {
        let (n, k) = (self.s.n, self.f.k);
        let often = rows_between_polls(8 * n);
        let mut x = self.x.clone();
        let mut rest = vec![0.0; n];
        let mut mu = self.f.multipliers(&self.f.qt(&self.grad2()));
        let (mut step, mut nu) = (INF, vec![0.0; mu.len()]);
        let mut left = Vec::new();
        for round in 0..15 {
            poll(self.cancel)?;
            let mut r: Vec<Twice> = self
                .s
                .h
                .chunks_exact(n)
                .zip(&self.s.g)
                .enumerate()
                .map(|(i, (row, g))| {
                    let mut t = Twice::new(*g);
                    if i % often == 0 && (self.cancel)() {
                        return t;
                    }
                    row.iter().zip(&x).for_each(|(h, x)| t.add_prod(*h, *x));
                    t.add(dot(row, &rest));
                    t
                })
                .collect();
            let mut e = vec![0.0; self.w.len()];
            for ((it, m), e) in self.w.iter().zip(&mu).zip(&mut e) {
                if let Item::Con(c, side) = it {
                    self.con_add(*c, -m, &mut r);
                    if *c >= n {
                        let row = &self.s.a[(c - n) * n..(c - n + 1) * n];
                        *e = -dot2(dot(row, &rest) - self.bound(*c, *side), row, &x);
                    }
                }
            }
            left = r.into_iter().map(Twice::value).collect();
            if round == 14 {
                break;
            }
            self.f.l_solve(&mut e);
            let mut p = self.f.y_times(&e);
            let mut hr = self.mul_h(&p);
            axpy(1.0, &left, &mut hr);
            let mut c: Vec<f64> = (0..k).map(|j| -dot(self.f.col(j), &hr)).collect();
            self.f.rt_solve(&mut c);
            self.f.r_solve(&mut c);
            axpy(1.0, &self.f.z_times(&c), &mut p);
            for it in &self.w {
                if let Item::Con(c, _) = it {
                    if *c < n {
                        p[*c] = 0.0;
                    }
                }
            }
            let size = inf(&p);
            let mut hr = self.mul_h(&p);
            axpy(1.0, &left, &mut hr);
            let more = self.f.multipliers(&self.f.qt(&hr));
            // as long as x or the multipliers still settle
            if !(size <= 0.5 * step || size <= 2.0 * step && inf(&more) <= 0.5 * inf(&nu)) {
                break;
            }
            nu = more;
            axpy(1.0, &nu, &mut mu);
            for ((x, rest), p) in x.iter_mut().zip(&mut rest).zip(&p) {
                let mut t = Twice::new(*x);
                t.add(*p);
                t.add(*rest);
                (*x, *rest) = t.parts();
            }
            step = size;
            if size <= 1e-3 * EPS * inf(&x) && inf(&nu) <= EPS * inf(&mu) {
                break;
            }
        }
        Ok(Refined { x, mu, left, step, nu })
    }

    /// The length that errors of x are measured with. For an x near 0: |g| / |H|, which no minimiser without constraints falls below.
    pub fn length(&self) -> f64 {
        let h = inf(&self.hsum);
        inf(&self.x).max(if h > 0.0 { inf(&self.s.g) / h } else { 0.0 })
    }

    /// The size of the data, in the scaled variables, for a row with the bound 0: the smallest other bound, or |g| / |H| if all are 0. Not the largest:
    /// beside a bound of 1e20, which often stands for infinity, the others would count for nothing.
    pub fn data_size(&self) -> f64 {
        let h = inf(&self.hsum);
        let b = self.s.lo.iter().chain(&self.s.hi).filter(|b| **b != 0.0).fold(INF, |m, b| m.min(b.abs()));
        if b < INF { b } else if h > 0.0 { inf(&self.s.g) / h } else { 0.0 }
    }

    /// How independent the working normals are: the smallest pivot of L relative to its row.
    pub fn independence(&self) -> f64 {
        self.f.l.iter().enumerate().map(|(i, row)| row[i].abs() / norm2(row)).fold(1.0, f64::min)
    }

    /// Is the last correction of x, or the one that rounding errors can cause, more than 1e-6 of x? They are those of Z'left, and those of
    /// `left` itself: some eps^2 of the terms.
    fn unsettled(&self, t: &Refined) -> bool {
        let pivot = (0..self.f.k).map(|j| self.f.r[j * self.s.n + j]).fold(INF, f64::min);
        let terms: Vec<f64> = self.s.h.chunks_exact(self.s.n).zip(&self.s.g).map(|(row, g)| absdot(row, &self.x) + g.abs()).collect();
        let e = 4.0 * EPS * norm2(&t.left) + 4.0 * EPS * EPS * norm2(&terms);
        // a minimiser that is 0 up to the rounding errors of the way has no digits to lose
        self.f.k > 0 && inf(&self.x) > 1e-10 * self.way() && !(t.step.max(e / (pivot * pivot)) <= 1e-6 * self.length())
    }

    /// The last curvature test, with the smallest cut. A pivot below it is small beside the terms, and can still be real: the columns left over
    /// are asked one by one in twice the working precision.
    fn last_curvature(&mut self) -> Result<Curv, Error> {
        let c = self.curvature(8.0 * (self.s.n as f64 + 10.0) * EPS)?;
        if !(c.negative && !self.convex) {
            for j in self.f.k..self.f.nz {
                poll(self.cancel)?;
                self.f.swap_cols(self.f.k, j);
                let soft = self.soft(self.f.k);
                if soft.delta > soft.noise {
                    self.f.r_append(&soft.r, soft.delta.sqrt());
                } else if soft.delta < -soft.noise && !self.convex {
                    let t = 1.0 / inf(&soft.d);
                    return Ok(Curv { negative: true, dir: soft.d.iter().map(|v| v * t).collect() });
                }
            }
        }
        Ok(c)
    }

    /// Adds a constraint and keeps R if it describes all of Z. `false`: its normal depends on the working ones.
    fn join(&mut self, h: &Hit) -> Result<bool, Error> {
        if self.f.k == self.f.nz && self.f.nz > 0 {
            let qa = self.con_qt(h.c);
            if norm2(&qa[..self.f.nz]) <= 1e-9 * norm2(&qa) {
                return Ok(false);
            }
            self.f.add_row_r(&qa);
            self.push(h.c, h.side);
            return Ok(true);
        }
        if !self.try_add(h.c, h.side) {
            return Ok(false);
        }
        self.last_curvature()?;
        Ok(true)
    }

    /// A direction d that leaves constraint i of the working set only, and keeps the gradient 0 on Z1, with d'Hd as in `line`.
    fn away(&self, i: usize) -> (Vec<f64>, f64, f64) {
        let mut e = vec![0.0; self.w.len()];
        e[i] = 1.0;
        self.f.l_solve(&mut e);
        let mut d = self.f.y_times(&e);
        for _ in 0..2 {
            let hd = self.line(&d).0;
            let mut b: Vec<f64> = (0..self.f.k).map(|j| -dot(self.f.col(j), &hd)).collect();
            self.f.rt_solve(&mut b);
            self.f.r_solve(&mut b);
            axpy(1.0, &self.f.z_times(&b), &mut d);
        }
        let (_, q, left) = self.line(&d);
        (d, q, left)
    }

    /// The terms of the slope along a d with Hd = 0: it is g'd, less multipliers of rows that d keeps, so the terms of Hx are none of them.
    /// For an H that was not decided Hd = 0 is not known, and `size`, the terms of the gradient, is taken.
    fn flat_size(&self, t: &Refined, size: &[f64]) -> Vec<f64> {
        if matches!(self.cvx, Convexity::WithinRounding(_)) {
            return size.to_vec();
        }
        let n = self.s.n;
        // some eps^2 of the largest terms are the errors of `left`
        // the second: where all terms are 0 but for rounding errors of x, these are not measured against themselves
        let least = (1e3 * EPS * inf(size)).max(4.0 * EPS * inf(&self.hsum) * inf(&self.x));
        let mut r: Vec<f64> = self.s.g.iter().zip(&t.left).map(|(g, l)| g.abs() + l.abs() + least).collect();
        for (it, v) in self.w.iter().zip(&t.mu) {
            match it {
                Item::Con(c, _) if *c >= n => r.iter_mut().zip(&self.s.a[(c - n) * n..(c - n + 1) * n]).for_each(|(r, a)| *r += (a * v).abs()),
                Item::Con(c, _) => r[*c] += v.abs(),
                Item::Temp(..) => {}
            }
        }
        r
    }

    /// The inequality of the working set with the largest multiplier of the wrong sign that matters: it is more than the rounding errors of the
    /// gradient's terms, or the step it asks for changes x. The tolerance of the iteration is relative to the largest terms and can hide both.
    fn wrong(&mut self, t: &Refined, size: &[f64], rest: &[f64]) -> Result<Option<usize>, Error> {
        let n = self.s.n;
        let mut pick = (0.0, None);
        for i in 0..self.w.len() {
            let (c, v) = match &self.w[i] {
                Item::Con(c, Side::Lower) => (*c, -t.mu[i]),
                Item::Con(c, Side::Upper) => (*c, t.mu[i]),
                _ => continue,
            };
            // a multiplier that did not settle, but would matter with the wrong sign
            let open = 4.0 * t.nu[i].abs();
            if v.abs() <= open {
                poll(self.cancel)?;
                let (d, q, left) = self.away(i);
                self.rough |= q > left && open / q * inf(&d) > 1e-6 * self.length();
                continue;
            }
            if v <= pick.0 {
                continue;
            }
            let much = |j: usize, a: f64| (a * v).abs() > 16.0 * EPS * size[j];
            let large = if c < n { much(c, 1.0) } else { self.s.a[(c - n) * n..(c - n + 1) * n].iter().enumerate().any(|(j, a)| much(j, *a)) };
            if !large {
                poll(self.cancel)?;
                // f falls along d with the slope v and the curvature q
                let (d, q, left) = self.away(i);
                if !(if q > left { v / q * inf(&d) > 32.0 * EPS * self.length() } else { v > 16.0 * EPS * absdot(&d, rest) }) {
                    continue;
                }
            }
            pick = (v, Some(i));
        }
        Ok(pick.1)
    }

    /// The end of the iteration, without its tolerances: steps to the refined stationary point of the working set as far as the constraints
    /// allow, constraints added and deleted by the refined multipliers, until nothing is left that matters. `last`: without such changes.
    fn settle(&mut self, last: bool) -> Result<Settled, Error> {
        let feas = self.feas;
        self.feas = 2.0 * (self.s.n as f64 + 10.0) * EPS;
        self.refresh();
        let r = self.settle_steps(last);
        self.feas = feas;
        r
    }

    fn settle_steps(&mut self, last: bool) -> Result<Settled, Error> {
        let n = self.s.n;
        let mut changes = 0;
        loop {
            poll(self.cancel)?;
            let t = self.refine()?;
            let p: Vec<f64> = t.x.iter().zip(&self.x).map(|(a, b)| a - b).collect();
            if t.x.iter().chain(&t.mu).any(|v| !v.is_finite()) {
                self.rough = true;
                return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: false });
            }
            let stop = last || changes > 2 * (n + self.s.m) + 50;
            let ap = self.all_dot(&p);
            match self.ratio(&p, &ap, &|_| false) {
                Some(h) if h.step < 1.0 => {
                    if inf(&p) > 32.0 * EPS * self.length() {
                        if stop || !self.join(&h)? {
                            self.rough = self.unsettled(&t) || inf(&p) > 1e-6 * self.length();
                            return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: false });
                        }
                        self.advance(h.step, &p, &ap);
                        self.refresh();
                        changes += 1;
                        if !self.tick()? {
                            return Ok(Settled::Limit);
                        }
                        continue;
                    }
                }
                _ => {
                    self.x.clone_from(&t.x);
                    self.snap();
                    self.act = self.all_dot(&self.x);
                }
            }
            self.rough = self.unsettled(&t);
            let size: Vec<f64> = self.s.h.chunks_exact(n).zip(&self.s.g).map(|(row, g)| absdot(row, &self.x) + g.abs()).collect();
            let rest = self.flat_size(&t, &size);
            // a slope along a column of Z without curvature
            let mut flat = (1.0, None);
            for j in self.f.k..self.f.nz {
                let s = dot(self.f.col(j), &t.left).abs() / (16.0 * EPS * absdot(self.f.col(j), &rest)).max(f64::MIN_POSITIVE);
                if s > flat.0 {
                    flat = (s, Some(j));
                }
            }
            let wrong = if flat.1.is_none() { self.wrong(&t, &size, &rest)? } else { None };
            if (flat.1.is_some() || wrong.is_some()) && stop {
                self.rough = true;
                return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: false });
            }
            changes += 1;
            if let Some(i) = wrong {
                self.remove(i);
                if !self.tick()? {
                    return Ok(Settled::Limit);
                }
                if self.f.k + 1 == self.f.nz {
                    let soft = self.soft(self.f.k);
                    if soft.delta > soft.noise {
                        self.f.r_append(&soft.r, soft.delta.sqrt());
                    } else if soft.delta < -soft.noise && !self.convex {
                        return Ok(Settled::Changed);
                    }
                } else {
                    let c = self.last_curvature()?;
                    if c.negative && !self.convex {
                        return Ok(Settled::Changed);
                    }
                }
                continue;
            }
            let Some(j) = flat.1 else { return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: true }) };
            if !self.tick()? {
                return Ok(Settled::Limit);
            }
            self.f.swap_cols(self.f.k, j);
            let soft = self.soft(self.f.k);
            let mut d = soft.d;
            // a curvature that the errors of an H known up to rounding explain is taken for one, now that f has a slope there
            let (_, q, _) = self.line(&d);
            if q > noise_level(n).powi(2) * absdot(&d, &self.hnorm) * norm2(&d) {
                self.f.r_append(&soft.r, q.sqrt());
                continue;
            }
            if dot(&d, &t.left) > 0.0 {
                d.iter_mut().for_each(|v| *v = -*v);
            }
            let ad = self.all_dot(&d);
            let Some(h) = self.ratio(&d, &ad, &|_| false) else {
                let x = report::original_x(self.p, self);
                if report::ray(self.p, self, &x, &d, self.cancel)?.is_some() {
                    return Ok(Settled::Ray(d));
                }
                // f falls along d, and nothing is known to stop it: no KKT point
                self.rough = true;
                return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: false });
            };
            if !self.join(&h)? {
                self.rough = true;
                return Ok(Settled::Kkt { mu: t.mu, nu: t.nu, done: false });
            }
            self.advance(h.step, &d, &ad);
            self.refresh();
        }
    }

    /// How many curvatures found on Z are more than errors of Z itself explain? With nearly parallel working normals these are not some eps but
    /// some eps over the smallest pivot of L, relative to its row. A definite H needs no such test.
    fn firm(&self) -> usize {
        let e = 4.0 * EPS / self.independence();
        let least = if self.cvx == Convexity::Definite { 0.0 } else { e * e * inf(&self.hnorm) };
        (0..self.f.k).filter(|j| self.f.r[j * self.s.n + j].powi(2) > least).count()
    }

    /// Which multipliers are more than rounding: they are larger than their last correction `nu`, and carry a share above
    /// rounding and above `opt_tol` of the terms of some gradient component at x. A multiplier 0 never is.
    fn matters(&self, x: &[f64], mu: &[f64], nu: &[f64]) -> Vec<bool> {
        let n = self.s.n;
        let mut size: Vec<f64> = self.s.h.chunks_exact(n).zip(&self.s.g).map(|(row, g)| absdot(row, x) + g.abs()).collect();
        let row = |c: usize| &self.s.a[(c - n) * n..(c - n + 1) * n];
        for (it, v) in self.w.iter().zip(mu) {
            match it {
                Item::Con(c, _) if *c < n => size[*c] += v.abs(),
                Item::Con(c, _) => size.iter_mut().zip(row(*c)).for_each(|(s, a)| *s += (a * v).abs()),
                Item::Temp(..) => {}
            }
        }
        let tol = self.opt.opt_tol;
        // the residuals behind the multipliers carry this much rounding, also beside a component whose terms are all 0
        let least = 8.0 * (n as f64 + 10.0) * EPS * EPS * inf(&size);
        self.w
            .iter()
            .zip(mu.iter().zip(nu))
            .map(|(it, (v, nu))| match it {
                Item::Con(..) if v.abs() <= 16.0 * nu.abs() => false,
                Item::Con(c, _) if *c < n => v.abs() > least.max(tol * size[*c]),
                Item::Con(c, _) => size.iter().zip(row(*c)).any(|(s, a)| (a * v).abs() > least.max(tol * s)),
                Item::Temp(..) => false,
            })
            .collect()
    }

    /// x satisfies the first-order conditions: decide between leaving it and reporting it. `None`: moved on, start a phase again.
    fn terminal(&mut self) -> Result<Option<End>, Error> {
        self.drop_temps();
        let mut turns = 0;
        let (mu, nu, settled) = loop {
            poll(self.cancel)?;
            let cv = self.last_curvature()?;
            if cv.negative && !self.convex {
                let gr = self.grad();
                match self.escape(&cv.dir, &gr) {
                    Escape::Moved => return Ok(None),
                    Escape::Ray(d) => return Ok(Some(End::Ray(d))),
                    // an active constraint outside the working set is in the way: it joins, and the null space shrinks
                    Escape::Blocked(h) => {
                        if self.try_add(h.c, h.side) {
                            // it was active within the tolerance only
                            self.refresh();
                            continue;
                        }
                        return Ok(Some(End::Lost));
                    }
                }
            }
            // a constraint can be deleted by its multiplier and stand in the way again, for ever: then the answer stays in doubt
            turns += 1;
            match self.settle(turns > self.s.n + 20)? {
                Settled::Kkt { mu, nu, done } => break (mu, nu, done),
                // the working set is another one: is Z'HZ still without negative curvature?
                Settled::Changed => {}
                Settled::Ray(d) => return Ok(Some(End::Ray(d))),
                Settled::Limit => return Ok(Some(End::Limit(true))),
            }
        };
        self.doubt = !settled;
        let gr = self.grad2();
        // what is decided from here on has to be true of the numbers returned: some of them become 0 in the end test
        let (last_x, last_mu) = report::returned(self.p, self, &mu, self.cvx);
        let firm = self.firm();
        let inertia = Inertia { positive: firm, negative: 0, zero: self.f.nz - firm };
        let matters = self.matters(&last_x, &last_mu, &nu);
        let zero: Vec<usize> = (0..self.w.len())
            .filter(|&i| !matches!(self.w[i], Item::Con(_, Side::Equal)) && !matters[i])
            .collect();
        if zero.is_empty() {
            return Ok(Some(End::Kkt { inertia, strict: inertia.zero == 0, mu }));
        }
        // without the zero multipliers: definite there is condition (S)
        let keep = (self.f.clone(), self.w.clone(), self.inw.clone());
        for &i in zero.iter().rev() {
            self.remove(i);
        }
        let cv = self.last_curvature()?;
        let strict = self.firm() == self.f.nz;
        if cv.negative && !self.convex {
            match self.escape(&cv.dir, &gr) {
                Escape::Moved => return Ok(None),
                Escape::Ray(d) => return Ok(Some(End::Ray(d))),
                Escape::Blocked(_) => {}
            }
        }
        (self.f, self.w, self.inw) = keep;
        if !strict && !self.convex && inertia.zero == 0 {
            // one at a time
            for &i in &zero {
                poll(self.cancel)?;
                let keep = (self.f.clone(), self.w.clone(), self.inw.clone());
                let it = self.remove(i);
                let soft = self.soft(self.f.nz - 1);
                if let (Item::Con(c, side), true) = (it, soft.delta < -soft.noise) {
                    let mut d = soft.d;
                    if (self.con_dot(c, &d) > 0.0) == (side == Side::Upper) {
                        d.iter_mut().for_each(|v| *v = -*v);
                    }
                    let ad = self.all_dot(&d);
                    match self.ratio(&d, &ad, &|_| false) {
                        None => return Ok(Some(End::Ray(d))),
                        Some(h) if self.pays(h.step, &d, &gr) => {
                            self.advance(h.step, &d, &ad);
                            self.try_add(h.c, h.side);
                            return Ok(None);
                        }
                        _ => {}
                    }
                }
                (self.f, self.w, self.inw) = keep;
            }
        }
        Ok(Some(End::Kkt { inertia, strict, mu }))
    }
}

enum Settled {
    /// multipliers of the working set and their last corrections; is nothing left to be done?
    Kkt { mu: Vec<f64>, nu: Vec<f64>, done: bool },
    Changed,
    Ray(Vec<f64>),
    Limit,
}

/// The stationary point of a working set.
struct Refined {
    /// the point is x + rest, unevaluated
    x: Vec<f64>,
    mu: Vec<f64>,
    /// Hx + g - A_W' mu there
    left: Vec<f64>,
    /// size of the last correction of x, and the last correction of the multipliers
    step: f64,
    nu: Vec<f64>,
}

struct Soft {
    r: Vec<f64>,
    delta: f64,
    noise: f64,
    d: Vec<f64>,
}

/// The solution, and whether a given start left it far from 0 (in the scaled variables).
pub fn run<'a>(p: &'a Problem<'a>, opt: &Options, feasibility_only: bool, cancel: Cancel<'a>) -> Result<(Solution, bool), Error> {
    let (n, m) = (p.n, p.m);
    poll(cancel)?;
    let cvx = convexity(p.h, n, cancel)?;
    let s = scale(p, cancel)?;
    let mut x: Vec<f64> = match p.x0 {
        Some(v) => v.iter().zip(&s.d).map(|(&v, &d)| ldexp(v, -d)).collect(),
        None => vec![0.0; n],
    };
    if x.iter().any(|v| !(v.abs() <= 1e140)) {
        return Err(Error::Range);
    }
    for j in 0..n {
        x[j] = x[j].max(s.lo[j]).min(s.hi[j]);
    }
    let mut st = State::new(p, opt, cvx, s, x, cancel);
    // equality rows first: they never leave
    for i in 0..m {
        if st.s.lo[n + i] == st.s.hi[n + i] {
            poll(cancel)?;
            st.try_add(n + i, Side::Equal);
        }
    }
    let mut rounds = 0;
    // an accepted answer that smaller tolerances may improve, in case they do not
    let mut kept: Option<Solution> = None;
    let end = loop {
        if let Some(e) = st.phase1()? {
            break e;
        }
        if feasibility_only {
            break End::Limit(true);
        }
        let before = st.iter;
        if let Some(e) = st.phase2()? {
            // the tolerances are relative to the largest terms; the answer has to be right row by row and component by component
            let mu = match &e {
                End::Kkt { mu, .. } => Some(&mu[..]),
                End::Ray(_) => None,
                _ => break e,
            };
            let (rows, stat) = report::accepted(p, &st, mu, cvx);
            let stat = stat && !(mu.is_some() && st.rough);
            let good = rows && stat;
            if good && !(st.doubt && matches!(e, End::Kkt { .. })) || !st.sharpen(rows, stat && !good) {
                break e;
            }
            if good {
                kept = Some(report::finish(p, &st, e, cvx, cancel)?);
            }
            st.drop_temps();
            continue;
        }
        // back here after an escape from a saddle point (progress) or a loss of feasibility
        rounds += 1;
        if st.iter == before || rounds > 10 * n + 100 || st.losses > 30 {
            break End::Lost;
        }
    };
    if let End::Limit(_) = end {
        st.tighten();
    }
    let far = p.x0.is_some() && inf(&st.x) > 1e4;
    let kkt = matches!(end, End::Kkt { .. });
    let s = report::finish(p, &st, end, cvx, cancel)?;
    match kept {
        // the objective only falls from there on; without a KKT point at the end the first answer stands
        Some(mut k) if !kkt || s.verdict == Verdict::Unresolved => {
            k.iterations = s.iterations;
            Ok((k, far))
        }
        _ => Ok((s, far)),
    }
}

/// Relative rounding level of a quadratic form, for report.rs.
pub fn noise_level(n: usize) -> f64 {
    32.0 * (n as f64 + 10.0) * EPS
}

pub fn is_kkt(v: &Verdict) -> bool {
    matches!(v, Verdict::Global | Verdict::NearGlobal | Verdict::StrictLocal | Verdict::KktPoint)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FREE: [f64; 3] = [INF; 3];
    const LOW: [f64; 3] = [-INF; 3];

    /// The state that `run` would start from, scaled.
    fn state<'a>(p: &'a Problem<'a>, cvx: Convexity) -> State<'a> {
        let s = scale(p, &|| false).unwrap();
        let x = p.x0.map_or(vec![0.0; p.n], |v| v.iter().zip(&s.d).map(|(&v, &d)| ldexp(v, -d)).collect());
        State::new(p, &Options::default(), cvx, s, x, &|| false)
    }

    #[test]
    fn a_gradient_that_is_not_zero_ends_no_phase_1() {
        // by hand: x1 >= 1 and x1 <= x2/16 at (1/2, 0): the violated normals (-1, 0) and (1, -1/16) leave a gradient of 1/16, not 0
        let p = Problem {
            n: 2,
            m: 2,
            h: &[1.0, 0.0, 0.0, 1.0],
            g: &[0.0; 2],
            a: &[1.0, 0.0, 1.0, -0.0625],
            cl: &[1.0, -INF],
            cu: &[INF, 0.0],
            l: &LOW[..2],
            u: &FREE[..2],
            x0: Some(&[0.5, 0.0]),
        };
        let mut st = state(&p, Convexity::Definite);
        assert!(matches!(st.phase1(), Ok(None)));
        // multipliers taken from there would prove nothing, and leave the finer tolerances behind
        assert!(!st.fine && st.x[0] >= 1.0 - 1e-8 && st.x[1] >= 16.0 - 1e-6, "{:?}", st.x);
    }

    #[test]
    fn multipliers_at_the_rounding_level_do_not_matter() {
        // H = 0, g = (1, 0, 0), x = 0: the terms of the second and third component of the gradient are 0 but for the multiplier itself
        let p = Problem { n: 3, m: 0, h: &[0.0; 9], g: &[1.0, 0.0, 0.0], a: &[], cl: &[], cu: &[], l: &[0.0; 3], u: &FREE, x0: None };
        let mut st = state(&p, Convexity::Semidefinite);
        for c in 0..3 {
            assert!(st.try_add(c, Side::Lower));
        }
        // by hand: the bound of SPEC.md is 8 (3 + 10) eps^2 = 5.1e-30 times the largest sum of terms, 1 + 1
        assert_eq!(st.matters(&[0.0; 3], &[1.0, 9e-30, 12e-30], &[0.0; 3]), [true, false, true]);
        // 16 times the last correction
        assert_eq!(st.matters(&[0.0; 3], &[1.0, 1e-10, 1e-10], &[0.0, 1e-11, 5e-12]), [true, false, true]);
    }

    #[test]
    fn the_noise_floor_of_a_slope() {
        // each component at least 1000 eps times the largest gradient term, and 4 eps |H| max|x| (by hand: |H| = 3, x = 2^20)
        let p = Problem { n: 3, m: 0, h: &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], g: &[0.0, 0.0, 0.5], a: &[], cl: &[], cu: &[], l: &LOW, u: &FREE, x0: None };
        let mut st = state(&p, Convexity::Semidefinite);
        let t = Refined { x: vec![0.0; 3], mu: vec![], left: vec![0.0, 0.25, 0.0], step: 0.0, nu: vec![] };
        assert_eq!(st.flat_size(&t, &[1.0, 8.0, 2.0]), [8e3 * EPS, 0.25 + 8e3 * EPS, 0.5 + 8e3 * EPS]);
        st.x = vec![0.0, -1048576.0, 0.0];
        assert_eq!(st.flat_size(&t, &[1.0, 8.0, 2.0])[0], 12.0 * 1048576.0 * EPS);
        st.cvx = Convexity::WithinRounding(1e-15);
        assert_eq!(st.flat_size(&t, &[1.0, 8.0, 2.0]), [1.0, 8.0, 2.0]);
    }

    #[test]
    fn negative_curvature_in_a_pair_of_columns() {
        // by hand: no pivot of (1 1.5; 1.5 1) is above 1 times its terms, and (1, -1) has the curvature 2 - 3 < 0
        let p = Problem { n: 2, m: 0, h: &[1.0, 1.5, 1.5, 1.0], g: &[0.0; 2], a: &[], cl: &[], cu: &[], l: &LOW[..2], u: &FREE[..2], x0: None };
        let c = state(&p, Convexity::NotConvex).pivoted(1.0).unwrap();
        assert!(c.negative && c.dir[0] == -c.dir[1] && c.dir[0].abs() == 1.0, "{:?}", c.dir);
    }

    #[test]
    fn a_saddle_is_left_downhill_first() {
        // by hand: x/8 - x^2/2 on [-1, 1] at 0: both ends are lower, but the slope points to -1
        let p = Problem { n: 1, m: 0, h: &[-1.0], g: &[0.125], a: &[], cl: &[], cu: &[], l: &[-1.0], u: &[1.0], x0: None };
        for dir in [1.0, -1.0] {
            let mut st = state(&p, Convexity::NotConvex);
            assert!(matches!(st.escape(&[dir], &[0.125]), Escape::Moved));
            assert_eq!(st.x, [-1.0]);
        }
    }

    #[test]
    fn bounds_are_moved_outwards_only() {
        // by at most feas_tol times the largest |x|, 8; an equation and infinite bounds stay
        let p = Problem { n: 3, m: 0, h: &[0.0; 9], g: &[0.0; 3], a: &[], cl: &[], cu: &[], l: &[0.0, 2.0, -INF], u: &[8.0, 2.0, 4.0], x0: Some(&[8.0, 2.0, 0.0]) };
        let mut st = state(&p, Convexity::Semidefinite);
        st.loosen();
        assert!(st.moved && st.lo[0] < 0.0 && st.lo[0] >= -8e-9 && st.hi[0] > 8.0 && st.hi[0] <= 8.0 + 8.1e-9, "{:?} {:?}", st.lo, st.hi);
        assert!((st.lo[1], st.hi[1], st.lo[2]) == (2.0, 2.0, -INF) && st.hi[2] > 4.0);
        st.tighten();
        assert_eq!((&st.lo[..], &st.hi[..]), (&p.l[..], &p.u[..]));
    }
}
