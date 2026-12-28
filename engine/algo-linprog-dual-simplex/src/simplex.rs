//! The simplex iterations on min cost'v, [A, -I] v = 0, lo <= v <= up, with v = (x, r) and r = Ax.
//! References are to Koberstein's thesis. The reduced cost of the logical of row i is y_i.

use crate::lu::Lu;
use crate::mat::{Mat, SVec, DROP};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum St {
    Basic,
    Lower,
    Upper,
    Free,
    Fixed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    Optimal,
    /// Dual: row r of the tableau proves that there is no feasible point (`farkas` has y).
    Infeasible,
    /// Primal: `ray` has the direction.
    Unbounded,
    /// Primal: the basis is not primal feasible.
    NotFeasible,
    Limit,
    Cancelled,
    /// Numerical trouble: change the strategy.
    Trouble,
}

/// Iterations without progress after which costs (dual) or bounds (primal) are perturbed: three times the
/// refactorisation frequency of a small problem (Section 6.3.1).
const STALL: usize = 300;
/// Relative difference of the two values of a pivot that asks for a new factorisation.
const PIVOT_CHECK: f64 = 1e-7;
/// Setbacks (refused pivots, repaired bases) after which a run gives up.
const PATIENCE: usize = 60;
/// Passes of phase 2 of the ratio test.
const DOUBLINGS: usize = 8;
/// A run gives up after LONG + LONG_PER * (m + n) iterations, so that every call ends.
const LONG: usize = 10_000;
const LONG_PER: usize = 100;

pub struct Core<'a> {
    pub a: &'a Mat,
    pub rows: &'a Mat,
    pub m: usize,
    pub n: usize,
    pub lo: Vec<f64>,
    pub up: Vec<f64>,
    /// The true costs; `cost` has the perturbations and shifts as well.
    pub true_cost: Vec<f64>,
    pub cost: Vec<f64>,
    pub cost_changed: bool,
    pub x: Vec<f64>,
    pub d: Vec<f64>,
    pub y: SVec,
    pub st: Vec<St>,
    pub head: Vec<u32>,
    /// `st` at the last successful factorisation; at first the logical basis.
    sound: Vec<St>,
    pub tol_p: Vec<f64>,
    pub tol_d: Vec<f64>,
    pub iterations: usize,
    pub limit: usize,
    pub farkas: Vec<f64>,
    pub ray: Vec<f64>,
    pub lu: Lu,
    /// Updates between two factorisations, (6.26).
    period: usize,
    w: Vec<f64>,
    w_valid: bool,
    /// Squared infeasibility by row, and a list that has every row with inf / w > cut. Of the rows with inf / w = cut
    /// it may leave some out; `left_out` is the smallest `tie` among those.
    inf: Vec<f64>,
    short: Vec<u32>,
    listed: Vec<bool>,
    cut: f64,
    left_out: u32,
    skip: Vec<bool>,
    skipped: bool,
    alpha: SVec,
    rho: SVec,
    col: SVec,
    tau: SVec,
    flip: SVec,
    rank: Vec<u32>,
    rng: u64,
    cands: Vec<Cand>,
}

#[derive(Clone, Copy)]
struct Cand {
    j: u32,
    /// |alpha_j|
    a: f64,
    /// The dual step at which d_j reaches 0, and the one at which it is wrong by its tolerance.
    zero: f64,
    harris: f64,
}

/// The seed in Section 3 of G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003), issue 14.
const XOR64_SEED: u64 = 88_172_645_463_325_252;

/// The 64-bit generator of that section, shifts (13, 7, 17), period 2^64 - 1. The state must not be 0.
fn next_random(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

impl<'a> Core<'a> {
    pub fn new(a: &'a Mat, rows: &'a Mat, cost: Vec<f64>, lo: Vec<f64>, up: Vec<f64>, seed: u64) -> Core<'a> {
        let (m, n) = (a.m, a.n);
        let nt = n + m;
        let mut rng = if seed == XOR64_SEED { seed } else { seed ^ XOR64_SEED };
        let mut rank: Vec<u32> = (0..nt as u32).collect();
        for i in (1..nt).rev() {
            rank.swap(i, (next_random(&mut rng) % (i as u64 + 1)) as usize);
        }
        let mut c = Core {
            a,
            rows,
            m,
            n,
            lo,
            up,
            true_cost: cost.clone(),
            cost,
            cost_changed: false,
            x: vec![0.0; nt],
            d: vec![0.0; nt],
            y: SVec::new(m),
            st: vec![St::Lower; nt],
            head: (n as u32..nt as u32).collect(),
            sound: Vec::new(),
            tol_p: vec![1e-7; nt],
            tol_d: vec![1e-7; nt],
            iterations: 0,
            limit: usize::MAX,
            farkas: Vec::new(),
            ray: Vec::new(),
            lu: Lu::new(m),
            period: (100 + m / 200).min(2000),
            w: vec![1.0; m],
            w_valid: true,
            inf: vec![0.0; m],
            short: Vec::new(),
            listed: vec![false; m],
            cut: 0.0,
            left_out: u32::MAX,
            skip: vec![false; m],
            skipped: false,
            alpha: SVec::new(nt),
            rho: SVec::new(m),
            col: SVec::new(m),
            tau: SVec::new(m),
            flip: SVec::new(m),
            rank,
            rng,
            cands: Vec::new(),
        };
        for i in 0..m {
            c.st[n + i] = St::Basic;
        }
        c.place_all();
        c.sound = c.st.clone();
        c
    }

    /// Replaces the basis. `st` has exactly m members `Basic`.
    pub fn set_basis(&mut self, st: Vec<St>) {
        self.head = (0..st.len() as u32).filter(|&j| st[j as usize] == St::Basic).collect();
        self.w_valid = self.head.iter().all(|&j| j as usize >= self.n);
        self.st = st;
        self.place_all();
    }

    /// Puts a nonbasic variable on a bound it has, keeping its side if possible.
    fn place(&mut self, j: usize) {
        if self.st[j] == St::Basic {
            return;
        }
        let (l, u) = (self.lo[j], self.up[j]);
        let (st, x) = if l == u {
            (St::Fixed, l)
        } else if l.is_finite() && (self.st[j] != St::Upper || !u.is_finite()) {
            (St::Lower, l)
        } else if u.is_finite() {
            (St::Upper, u)
        } else {
            (St::Free, 0.0)
        };
        self.st[j] = st;
        self.x[j] = x;
    }

    pub fn place_all(&mut self) {
        for j in 0..self.st.len() {
            self.place(j);
        }
    }

    fn boxed(&self, j: usize) -> bool {
        self.lo[j].is_finite() && self.up[j].is_finite()
    }

    /// By how much d_j has the wrong sign.
    pub fn dual_violation(&self, j: usize) -> f64 {
        match self.st[j] {
            St::Lower => -self.d[j],
            St::Upper => self.d[j],
            St::Free => self.d[j].abs(),
            _ => 0.0,
        }
    }

    /// Any dual infeasibility that no bound flip repairs?
    pub fn dual_infeasible(&self) -> bool {
        (0..self.st.len()).any(|j| self.dual_violation(j) > self.tol_d[j] && !self.boxed(j))
    }

    pub fn primal_violation(&self, j: usize) -> f64 {
        (self.lo[j] - self.x[j]).max(self.x[j] - self.up[j])
    }

    pub fn primal_feasible(&self) -> bool {
        self.head.iter().all(|&j| self.primal_violation(j as usize) <= self.tol_p[j as usize])
    }

    fn put_column(a: &Mat, j: usize, scale: f64, v: &mut SVec) {
        if j >= a.n {
            v.add(j - a.n, -scale);
        } else {
            for (i, t) in a.iter(j) {
                v.add(i, t * scale);
            }
        }
    }

    /// Factors the basis; dependent columns give way to logicals. Returns how many did, or None when cancelled: then
    /// there are no factors, the basis is the last one that was factored (the one at hand may be singular), and the
    /// caller has to end the run.
    pub fn refactor(&mut self, cancel: &mut dyn FnMut() -> bool) -> Option<usize> {
        let repaired = self.factor_or_repair(cancel);
        if repaired.is_some() {
            self.sound.copy_from_slice(&self.st);
        } else {
            self.st.copy_from_slice(&self.sound);
            self.place_all();
        }
        repaired
    }

    fn factor_or_repair(&mut self, cancel: &mut dyn FnMut() -> bool) -> Option<usize> {
        let mut repaired = 0;
        for _ in 0..5 {
            let f = self.lu.factor(self.a, &self.head, cancel)?;
            if f.dropped.is_empty() {
                self.head = f.place.iter().map(|&p| self.head[p as usize]).collect();
                self.w = f.place.iter().map(|&p| self.w[p as usize]).collect();
                return Some(repaired);
            }
            repaired += f.dropped.len();
            let mut free = (0..self.m).filter(|&i| f.place[i] == u32::MAX);
            for &p in &f.dropped {
                let Some(i) = free.next() else { break };
                let out = self.head[p as usize] as usize;
                let near_up = (self.x[out] - self.up[out]).abs() < (self.x[out] - self.lo[out]).abs();
                self.st[out] = if near_up { St::Upper } else { St::Lower };
                self.place(out);
                self.st[self.n + i] = St::Basic;
                self.head[p as usize] = (self.n + i) as u32;
                self.w[p as usize] = 1.0;
            }
        }
        // The all-logical basis always factors.
        for j in 0..self.n {
            if self.st[j] == St::Basic {
                self.st[j] = St::Lower;
                self.place(j);
            }
        }
        for i in 0..self.m {
            self.st[self.n + i] = St::Basic;
            self.head[i] = (self.n + i) as u32;
        }
        self.w.fill(1.0);
        self.lu.factor(self.a, &self.head, cancel)?;
        Some(repaired + self.m)
    }

    pub fn compute_primal(&mut self) {
        let mut b = std::mem::take(&mut self.flip);
        b.clear();
        for j in 0..self.n + self.m {
            if self.st[j] != St::Basic && self.x[j] != 0.0 {
                Self::put_column(self.a, j, -self.x[j], &mut b);
            }
        }
        self.lu.ftran(&mut b);
        for i in 0..self.m {
            self.x[self.head[i] as usize] = b.val[i];
        }
        self.flip = b;
    }

    pub fn compute_dual(&mut self) {
        self.y.clear();
        for i in 0..self.m {
            let c = self.cost[self.head[i] as usize];
            if c != 0.0 {
                self.y.add(i, c);
            }
        }
        self.lu.btran(&mut self.y);
        self.reduced_costs();
    }

    /// d from y.
    pub fn reduced_costs(&mut self) {
        for j in 0..self.n {
            self.d[j] = if self.st[j] == St::Basic {
                0.0
            } else {
                self.cost[j] - self.a.iter(j).map(|(i, v)| v * self.y.val[i]).sum::<f64>()
            };
        }
        for i in 0..self.m {
            let j = self.n + i;
            self.d[j] = if self.st[j] == St::Basic { 0.0 } else { self.cost[j] + self.y.val[i] };
        }
    }

    /// Flips boxed variables to the side their reduced cost asks for and shifts the costs of the others.
    fn correct_dual(&mut self) {
        for j in 0..self.d.len() {
            if self.dual_violation(j) > self.tol_d[j] {
                self.correct_one(j);
            }
        }
    }

    /// Returns the change of x_j.
    fn correct_one(&mut self, j: usize) -> f64 {
        if self.boxed(j) {
            let old = self.x[j];
            (self.st[j], self.x[j]) =
                if self.st[j] == St::Lower { (St::Upper, self.up[j]) } else { (St::Lower, self.lo[j]) };
            self.x[j] - old
        } else {
            self.cost[j] -= self.d[j];
            self.d[j] = 0.0;
            self.cost_changed = true;
            0.0
        }
    }

    fn set_inf(&mut self, i: usize) {
        let j = self.head[i] as usize;
        let v = self.primal_violation(j);
        self.inf[i] = if v > self.tol_p[j] { v * v } else { 0.0 };
        self.enlist(i);
    }

    /// To be called when inf[i] grew or w[i] fell.
    #[inline]
    fn enlist(&mut self, i: usize) {
        if self.inf[i] > 0.0 && self.inf[i] / self.w[i] >= self.cut && !self.listed[i] {
            self.listed[i] = true;
            self.short.push(i as u32);
        }
    }

    pub fn restore_costs(&mut self) {
        self.cost.copy_from_slice(&self.true_cost);
        self.cost_changed = false;
    }

    /// Random cost changes that keep the signs of the reduced costs: steps 1 to 4 of Section 6.3.1 with
    /// (6.36) to (6.40). A boxed variable moves away from 0 on the side where its reduced cost is.
    ///
    /// Koberstein's weights for columns of 1 and 2 entries are 0.01 and 0.1. With costs near 1 the first gives changes
    /// near 1e-7, the size of the dual tolerance: equal costs then stay together in one group of the ratio test, and a
    /// row over 10^5 equal columns takes one iteration for each column that has to move. Here both are 1.
    pub fn perturb(&mut self) {
        const TOL: f64 = 1e-7;
        const PSI: f64 = 1e-5;
        const WEIGHT: [f64; 11] = [1.0, 1.0, 1.0, 1.0, 2.0, 5.0, 10.0, 20.0, 30.0, 40.0, 100.0];
        let mean = self.true_cost.iter().map(|c| c.abs()).sum::<f64>() / self.n.max(1) as f64;
        let (least, most) = ((1e-2 * TOL).min(PSI), (1e3 * TOL).max(PSI * 10.0 * mean));
        for j in 0..self.n {
            let (l, u) = (self.lo[j].is_finite(), self.up[j].is_finite());
            if self.lo[j] == self.up[j] || !(l || u) {
                continue;
            }
            let mu = next_random(&mut self.rng) as f64 / u64::MAX as f64;
            let count = self.a.ptr[j + 1] - self.a.ptr[j];
            let mut xi = (100.0 * TOL + PSI * self.cost[j].abs()) * 0.5 * (1.0 + mu) * WEIGHT[count.min(10)];
            if !xi.is_finite() {
                continue; // a scaled cost that overflowed
            }
            while xi > most {
                xi *= 0.1;
            }
            while xi < least {
                xi *= 10.0;
            }
            let down = if l && u { if self.st[j] == St::Basic { mu < 0.5 } else { self.d[j] < 0.0 } } else { u };
            self.cost[j] += if down { -xi } else { xi };
        }
        self.cost_changed = true;
    }

    /// alpha = [A, -I]' rho on the nonbasic variables that are not fixed.
    fn price_row(&mut self) {
        self.alpha.clear();
        if self.rho.idx.len() * 10 > self.m * 3 {
            for j in 0..self.n {
                if !matches!(self.st[j], St::Basic | St::Fixed) {
                    let (ind, val) = self.a.col(j);
                    let mut s = 0.0;
                    for (&i, v) in ind.iter().zip(val) {
                        s += v * self.rho.val[i as usize];
                    }
                    if s.abs() >= DROP {
                        self.alpha.val[j] = s;
                        self.alpha.idx.push(j as u32);
                    }
                }
            }
        } else {
            for &i in &self.rho.idx {
                let t = self.rho.val[i as usize];
                let (ind, val) = self.rows.col(i as usize);
                for (&j, v) in ind.iter().zip(val) {
                    if !matches!(self.st[j as usize], St::Basic | St::Fixed) {
                        self.alpha.add(j as usize, v * t);
                    }
                }
            }
        }
        for &i in &self.rho.idx {
            let j = self.n + i as usize;
            if !matches!(self.st[j], St::Basic | St::Fixed) {
                self.alpha.val[j] = -self.rho.val[i as usize];
                self.alpha.idx.push(j as u32);
            }
        }
    }

    /// The order of rows with equal merit: random. In the order of the indices the rows of a chain (x_i + x_(i+1) >= 1) are
    /// worked off one after the other; the inverse then has rows with entries for all of them.
    fn tie(&self, i: usize) -> u32 {
        self.rank[self.n + i]
    }

    /// Largest infeasibility^2 / weight, random order on ties (`tie`). Only the short list is looked at as long as it has a
    /// row; then all rows are, and the best 50 + 2 sqrt(m) or so make the next list. The length changes the time only, not
    /// the choice: a scan of the list per iteration against one of all rows each time that it is used up.
    fn choose_row(&mut self) -> Option<usize> {
        let keep = 50 + 2 * (self.m as f64).sqrt() as usize;
        for full in [false, true] {
            if !full && self.short.len() > 4 * keep {
                continue; // at the start all rows are listed
            }
            if full {
                let mut merit: Vec<f64> =
                    self.inf.iter().zip(&self.w).filter(|(v, _)| **v > 0.0).map(|(v, w)| v / w).collect();
                self.cut = if merit.len() > 2 * keep {
                    *merit.select_nth_unstable_by(keep, |a, b| b.total_cmp(a)).1
                } else {
                    0.0
                };
                self.short.clear();
                self.listed.fill(false);
                self.left_out = u32::MAX;
                let mut equal: Vec<u32> = Vec::new();
                for i in 0..self.m {
                    if self.cut > 0.0 && self.inf[i] / self.w[i] == self.cut {
                        equal.push(self.tie(i));
                    }
                }
                if equal.len() > keep {
                    self.left_out = *equal.select_nth_unstable(keep).1;
                }
                for i in 0..self.m {
                    if self.tie(i) < self.left_out || self.inf[i] / self.w[i] > self.cut {
                        self.enlist(i);
                    }
                }
            }
            let mut best: Option<usize> = None;
            let (mut a, mut b) = (0.0, 1.0); // inf / w of the best
            let mut k = 0;
            while k < self.short.len() {
                let i = self.short[k] as usize;
                let (v, w) = (self.inf[i], self.w[i]);
                if v == 0.0 || v / w < self.cut {
                    self.listed[i] = false;
                    self.short.swap_remove(k);
                    continue;
                }
                k += 1;
                let (x, y) = (v * b, a * w);
                if (x > y || (x == y && best.is_some_and(|b| self.tie(i) < self.tie(b)))) && !self.skip[i] {
                    (best, a, b) = (Some(i), v, w);
                }
            }
            // among equals the smallest rank counts, and it may not be on the list
            if best.is_some_and(|i| full || self.tie(i) < self.left_out || a / b > self.cut) {
                return best;
            }
        }
        None
    }

    /// The bound flipping ratio test for a leaving variable that is `slope` outside its bound; `sigma` is +1 above the
    /// upper bound and -1 below the lower one. Returns the entering variable, or None when the row proves
    /// infeasibility.
    fn ratio_test(&mut self, sigma: f64, slope: f64, tol: f64, pivot_tol: f64) -> Option<usize> {
        let mut c = std::mem::take(&mut self.cands);
        c.clear();
        for &j in &self.alpha.idx {
            let k = j as usize;
            let t = sigma * self.alpha.val[k];
            let s = match self.st[k] {
                St::Lower if t > pivot_tol => self.d[k],
                St::Upper if t < -pivot_tol => -self.d[k],
                St::Free if t.abs() > pivot_tol => 0.0,
                _ => continue,
            };
            let a = t.abs();
            c.push(Cand { j, a, zero: s / a, harris: (s + self.tol_d[k]) / a });
        }
        let q = self.groups(&mut c, slope, tol);
        self.cands = c;
        q
    }

    fn groups(&self, c: &mut [Cand], mut slope: f64, tol: f64) -> Option<usize> {
        let count = c.len();
        let drop = |e: &Cand| (self.up[e.j as usize] - self.lo[e.j as usize]) * e.a;
        let harris = |c: &[Cand]| c.iter().fold(f64::INFINITY, |t: f64, e| t.min(e.harris));
        // Phase 2 of algorithm 18: find a set of breakpoints that surely holds the last one, by doubling the step. Data
        // that need many doublings are left to the sort.
        let mut end = c.len();
        if c.len() > 30 {
            let mut step = harris(c);
            let (mut from, mut left) = (0, slope);
            for _ in 0..DOUBLINGS {
                for i in from..c.len() {
                    if c[i].zero <= step {
                        left -= drop(&c[i]);
                        c.swap(i, from);
                        from += 1;
                    }
                }
                if left < 0.0 || from == c.len() {
                    end = from;
                    break;
                }
                step = (2.0 * step).max(harris(&c[from..]));
            }
        }
        // Phase 3: groups under a common Harris bound, (6.20) to (6.24). In the order of `zero` every group is a run,
        // and its bound is the least `harris` from its first member on.
        let all = end == count;
        let c = &mut c[..end];
        c.sort_unstable_by(|x, y| x.zero.total_cmp(&y.zero).then(x.j.cmp(&y.j)));
        let mut least = f64::INFINITY;
        for e in c.iter_mut().rev() {
            least = least.min(e.harris);
            e.harris = least;
        }
        let mut from = 0;
        let mut picks: Vec<Cand> = Vec::new();
        while from < end {
            let step = c[from].harris;
            let k = c[from..].iter().take_while(|e| e.zero <= step).count().max(1);
            let group = &c[from..from + k];
            let mut best = group[0];
            for e in group {
                if e.a > best.a || (e.a == best.a && self.rank[e.j as usize] < self.rank[best.j as usize]) {
                    best = *e;
                }
            }
            picks.push(best);
            slope -= group.iter().map(drop).sum::<f64>();
            from += k;
            if slope < 0.0 {
                break;
            }
        }
        if slope > tol && all {
            return None; // every candidate flipped, and the row is still infeasible
        }
        // The farthest group with a pivot of good size: HEkkDualRow::chooseFinalLargeAlpha of HiGHS 1.16.1, as are the
        // largest pivot of a group and the ties by a random permutation above (MIT, LICENSE-HiGHS.txt).
        let top = picks.iter().fold(0.0, |s: f64, e| s.max(e.a));
        picks.iter().rev().find(|e| e.a >= 0.1 * top.min(1.0)).map(|e| e.j as usize)
    }

    /// Dual steepest edge weights from their definition (one BTRAN for each row that is not a logical's).
    /// False when cancelled.
    fn exact_weights(&mut self, cancel: &mut dyn FnMut() -> bool) -> bool {
        let structurals = self.head.iter().filter(|&&j| (j as usize) < self.n).count();
        self.w.fill(1.0);
        if structurals <= 500 {
            for i in 0..self.m {
                if (self.head[i] as usize) < self.n {
                    if cancel() {
                        return false;
                    }
                    self.lu.btran_unit(i, &mut self.rho);
                    self.w[i] = self.rho.norm2().max(1e-4);
                }
            }
        }
        self.w_valid = true;
        true
    }

    /// Dual simplex from the current basis; dual infeasibilities are flipped or shifted away. With `perturb` the
    /// costs may be perturbed when the method stalls.
    pub fn dual(&mut self, mut perturb: bool, cancel: &mut dyn FnMut() -> bool) -> End {
        let mut need = true;
        let mut fresh = false;
        let mut setbacks = 0;
        let last = self.iterations.saturating_add(LONG + LONG_PER * (self.m + self.n));
        let mut claimed = false; // an end was reached, and the fresh factors have to confirm it
        let mut still = 0;
        loop {
            if cancel() {
                return End::Cancelled;
            }
            if setbacks > PATIENCE || self.iterations > last {
                return End::Trouble;
            }
            if need {
                let Some(repaired) = self.refactor(cancel) else { return End::Cancelled };
                if repaired > 0 {
                    setbacks += 5;
                    self.w_valid = false;
                }
                if !self.w_valid && !self.exact_weights(cancel) {
                    return End::Cancelled;
                }
                self.compute_dual();
                self.correct_dual();
                self.compute_primal();
                for i in 0..self.m {
                    self.set_inf(i);
                }
                need = false;
                fresh = true;
            }
            let Some(r) = self.choose_row() else {
                if !fresh {
                    (need, claimed) = (true, true);
                    continue;
                }
                return if self.inf.iter().all(|v| *v == 0.0) { End::Optimal } else { End::Trouble };
            };
            if self.iterations >= self.limit {
                return End::Limit;
            }
            let p = self.head[r] as usize;
            self.lu.btran_unit(r, &mut self.rho);
            let beta = self.rho.norm2().max(1e-4);
            // Huangfu's thesis, 3.2.2, has 0.5; 0.25 is kAcceptDseWeightThreshold of HiGHS 1.16.1
            let stale = self.w[r] < 0.25 * beta;
            self.w[r] = beta;
            if stale {
                continue; // the row was chosen on a wrong weight: choose again
            }
            self.price_row();
            let above = self.x[p] > self.up[p];
            let (sigma, bound) = if above { (1.0, self.up[p]) } else { (-1.0, self.lo[p]) };
            // looser when there were updates, as `Ta` in HEkkDualRow::choosePossible of HiGHS 1.16.1
            let pivot_tol = if self.lu.updates() < 20 { 1e-9 } else { 1e-7 };
            let Some(q) = self.ratio_test(sigma, (self.x[p] - bound).abs(), self.tol_p[p], pivot_tol) else {
                if !fresh {
                    (need, claimed) = (true, true);
                    continue;
                }
                self.farkas = self.rho.val.iter().map(|v| sigma * v).collect();
                // Should the proof not hold on the given data, a second call passes this row over.
                self.skip_row(r);
                return End::Infeasible;
            };
            self.col.clear();
            Self::put_column(self.a, q, 1.0, &mut self.col);
            self.lu.ftran_spike(&mut self.col);
            let pivot = self.col.val[r];
            let off = (pivot - self.alpha.val[q]).abs();
            if off > PIVOT_CHECK * pivot.abs() && !fresh {
                need = true;
                continue;
            }
            if off > 1e-3 * pivot.abs() || pivot.abs() < 1e-9 {
                self.skip_row(r);
                setbacks += 1;
                continue;
            }

            // The dual step
            let sd = self.d[q] * (sigma * self.alpha.val[q]).signum();
            if sd < 0.0 || self.st[q] == St::Free {
                if self.d[q] != 0.0 {
                    self.cost[q] -= self.d[q];
                    self.d[q] = 0.0;
                    self.cost_changed = true;
                }
            }
            let t = self.d[q] / self.alpha.val[q];
            self.flip.clear();
            for k in 0..self.alpha.idx.len() {
                let j = self.alpha.idx[k] as usize;
                if j == q {
                    continue;
                }
                self.d[j] -= t * self.alpha.val[j];
                if self.dual_violation(j) > self.tol_d[j] {
                    let dx = self.correct_one(j);
                    if dx != 0.0 {
                        Self::put_column(self.a, j, dx, &mut self.flip);
                    }
                }
            }
            self.d[q] = 0.0;
            self.d[p] = -t;

            // The primal step
            if !self.flip.idx.is_empty() {
                self.lu.ftran(&mut self.flip);
                for k in 0..self.flip.idx.len() {
                    let i = self.flip.idx[k] as usize;
                    self.x[self.head[i] as usize] -= self.flip.val[i];
                    self.set_inf(i);
                }
            }
            let step = (self.x[p] - bound) / pivot;
            self.tau.copy_from(&self.rho);
            self.lu.ftran(&mut self.tau);
            for k in 0..self.col.idx.len() {
                let i = self.col.idx[k] as usize;
                if i != r {
                    let v = self.col.val[i];
                    self.x[self.head[i] as usize] -= step * v;
                    self.set_inf(i);
                    // (8.1)
                    let g = v / pivot;
                    self.w[i] = (self.w[i] + g * (g * beta - 2.0 * self.tau.val[i])).max(1e-4);
                    self.enlist(i);
                }
            }
            self.w[r] = (beta / (pivot * pivot)).max(1e-4);
            self.x[q] += step;
            self.st[q] = St::Basic;
            self.x[p] = bound;
            self.st[p] = if self.lo[p] == self.up[p] {
                St::Fixed
            } else if above {
                St::Upper
            } else {
                St::Lower
            };
            self.head[r] = q as u32;
            self.set_inf(r);
            self.iterations += 1;
            fresh = false;
            setbacks += std::mem::take(&mut claimed) as usize;
            if self.skipped {
                self.skip.fill(false);
                self.skipped = false;
            }
            if !self.lu.update(r, pivot) {
                need = true;
                setbacks += 1;
            }
            if self.lu.updates() >= self.period || self.lu.bloated() {
                need = true;
                setbacks = setbacks.saturating_sub(1);
            }
            if t == 0.0 {
                still += 1;
                if still > STALL && perturb {
                    self.perturb();
                    perturb = false;
                    need = true;
                    still = 0;
                } else if still > 20_000 + 10 * self.m {
                    return End::Trouble;
                }
            } else {
                still = 0;
            }
        }
    }

    fn skip_row(&mut self, r: usize) {
        self.skip[r] = true;
        self.skipped = true;
    }

    /// Primal simplex from a primal feasible basis, with the costs as they are.
    pub fn primal(&mut self, cancel: &mut dyn FnMut() -> bool) -> End {
        let nt = self.n + self.m;
        let bounds = (self.lo.clone(), self.up.clone());
        let mut moved = false;
        let end = self.primal_loop(&mut moved, vec![1.0; nt], cancel);
        self.w_valid = false;
        if moved {
            (self.lo, self.up) = bounds;
            self.place_all();
            if end == End::Cancelled {
                return end; // perhaps without factors
            }
            self.compute_primal();
            if end == End::Optimal && !self.primal_feasible() {
                return End::NotFeasible;
            }
        }
        end
    }

    fn primal_loop(&mut self, moved: &mut bool, mut g: Vec<f64>, cancel: &mut dyn FnMut() -> bool) -> End {
        let mut need = true;
        let mut fresh = false;
        let mut setbacks = 0;
        let last = self.iterations.saturating_add(LONG + LONG_PER * (self.m + self.n));
        let mut claimed = false; // an end was reached, and the fresh factors have to confirm it
        let mut still = 0;
        let mut banned: Vec<u32> = Vec::new();
        loop {
            if cancel() {
                return End::Cancelled;
            }
            if setbacks > PATIENCE || self.iterations > last {
                return End::Trouble;
            }
            if need {
                let Some(repaired) = self.refactor(cancel) else { return End::Cancelled };
                if repaired > 0 {
                    setbacks += 5;
                }
                self.compute_dual();
                self.compute_primal();
                if !self.primal_feasible() {
                    return End::NotFeasible;
                }
                need = false;
                fresh = true;
            }
            let mut q = usize::MAX;
            let mut top = 0.0;
            for j in 0..self.d.len() {
                let v = self.dual_violation(j);
                if v > self.tol_d[j] && v * v > top * g[j] && !banned.contains(&(j as u32)) {
                    top = v * v / g[j];
                    q = j;
                }
            }
            if q == usize::MAX {
                if !fresh {
                    (need, claimed) = (true, true);
                    continue;
                }
                return if banned.is_empty() { End::Optimal } else { End::Trouble };
            }
            if self.iterations >= self.limit {
                return End::Limit;
            }
            let dir = -self.d[q].signum();
            self.col.clear();
            Self::put_column(self.a, q, 1.0, &mut self.col);
            self.lu.ftran_spike(&mut self.col);
            // Harris in two passes; basic variable i moves by -dir * step * col_i.
            let room = |c: &Self, i: usize| {
                let v = -dir * c.col.val[i];
                let b = c.head[i] as usize;
                let gap = if v < 0.0 { c.x[b] - c.lo[b] } else { c.up[b] - c.x[b] };
                (v, gap, b)
            };
            let small = if self.lu.updates() < 20 { 1e-9 } else { 1e-7 };
            let mut most = f64::INFINITY;
            for &i in &self.col.idx {
                let (v, gap, b) = room(self, i as usize);
                if v.abs() > small {
                    most = most.min((gap.max(0.0) + 0.5 * self.tol_p[b]) / v.abs());
                }
            }
            let mut r = usize::MAX;
            let mut step = f64::INFINITY;
            let mut size = 0.0;
            for &i in &self.col.idx {
                let (v, gap, _) = room(self, i as usize);
                if v.abs() > small && v.abs() > size && gap.is_finite() && gap <= most * v.abs() {
                    (r, size, step) = (i as usize, v.abs(), gap.max(0.0) / v.abs());
                }
            }
            let range = self.up[q] - self.lo[q];
            if range <= step && range.is_finite() {
                for k in 0..self.col.idx.len() {
                    let i = self.col.idx[k] as usize;
                    self.x[self.head[i] as usize] -= dir * range * self.col.val[i];
                }
                (self.st[q], self.x[q]) = if dir > 0.0 { (St::Upper, self.up[q]) } else { (St::Lower, self.lo[q]) };
                self.iterations += 1;
                fresh = false;
                continue;
            }
            if r == usize::MAX {
                if !fresh {
                    (need, claimed) = (true, true);
                    continue;
                }
                self.ray = vec![0.0; self.n + self.m];
                self.ray[q] = dir;
                for &i in &self.col.idx {
                    self.ray[self.head[i as usize] as usize] = -dir * self.col.val[i as usize];
                }
                return End::Unbounded;
            }
            self.lu.btran_unit(r, &mut self.rho);
            self.price_row();
            let pivot = self.col.val[r];
            let off = (pivot - self.alpha.val[q]).abs();
            if off > PIVOT_CHECK * pivot.abs() && !fresh {
                need = true;
                continue;
            }
            if off > 1e-3 * pivot.abs() {
                banned.push(q as u32);
                setbacks += 1;
                continue;
            }
            let p = self.head[r] as usize;
            for k in 0..self.col.idx.len() {
                let i = self.col.idx[k] as usize;
                self.x[self.head[i] as usize] -= dir * step * self.col.val[i];
            }
            self.x[q] += dir * step;
            let t = self.d[q] / pivot;
            let gq = g[q];
            for k in 0..self.alpha.idx.len() {
                let j = self.alpha.idx[k] as usize;
                self.d[j] -= t * self.alpha.val[j];
                let e = self.alpha.val[j] / pivot;
                g[j] = g[j].max(e * e * gq);
            }
            self.d[q] = 0.0;
            self.d[p] = -t;
            g[p] = (gq / (pivot * pivot)).max(1.0);
            self.st[q] = St::Basic;
            self.st[p] = if -dir * pivot < 0.0 { St::Lower } else { St::Upper };
            self.place(p);
            self.head[r] = q as u32;
            self.iterations += 1;
            fresh = false;
            setbacks += std::mem::take(&mut claimed) as usize;
            banned.clear();
            if !self.lu.update(r, pivot) {
                need = true;
                setbacks += 1;
            }
            if self.lu.updates() >= self.period || self.lu.bloated() {
                need = true;
                setbacks = setbacks.saturating_sub(1);
            }
            if step == 0.0 {
                still += 1;
                if still > STALL && !*moved {
                    // Degenerate: widen the bounds that are met by small random amounts; the dual simplex method
                    // repairs what is infeasible when they return.
                    for i in 0..self.m {
                        let b = self.head[i] as usize;
                        let e = (1.0 + next_random(&mut self.rng) as f64 / u64::MAX as f64) * 1e-6;
                        self.lo[b] -= e * (1.0 + if self.lo[b].is_finite() { self.lo[b].abs() } else { 0.0 });
                        self.up[b] += e * (1.0 + if self.up[b].is_finite() { self.up[b].abs() } else { 0.0 });
                    }
                    *moved = true;
                    still = 0;
                } else if still > 20_000 + 10 * self.m {
                    return End::Trouble;
                }
            } else {
                still = 0;
            }
        }
    }
}
