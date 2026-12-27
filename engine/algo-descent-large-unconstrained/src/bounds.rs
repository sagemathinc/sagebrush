//! Methods for bounds: L-BFGS-B (Byrd, Lu, Nocedal, Zhu 1995) and projected truncated Newton (Bertsekas 1982).

use crate::driver::{inward, HvSource, Move, Run};
use crate::lines::{newton_direction, Pairs};
use crate::trust::inner;
use crate::vecs::*;
use crate::*;

const EPS: f64 = f64::EPSILON;

/// Inverse of a small k x k matrix by Gauss-Jordan elimination with row pivoting; `None` if it is singular.
fn invert(a: &[f64], k: usize) -> Option<Vec<f64>> {
    let mut m = a.to_vec();
    let mut inv = vec![0.0; k * k];
    (0..k).for_each(|i| inv[i * k + i] = 1.0);
    for c in 0..k {
        let mut p = c;
        for i in c + 1..k {
            if m[i * k + c].abs() > m[p * k + c].abs() {
                p = i;
            }
        }
        let piv = m[p * k + c];
        if !(piv != 0.0 && piv.is_finite()) {
            return None;
        }
        if p != c {
            for j in 0..k {
                m.swap(p * k + j, c * k + j);
                inv.swap(p * k + j, c * k + j);
            }
        }
        for j in 0..k {
            m[c * k + j] /= piv;
            inv[c * k + j] /= piv;
        }
        for i in 0..k {
            if i != c {
                let t = m[i * k + c];
                if t != 0.0 {
                    for j in 0..k {
                        m[i * k + j] -= t * m[c * k + j];
                        inv[i * k + j] -= t * inv[c * k + j];
                    }
                }
            }
        }
    }
    inv.iter().all(|v| v.is_finite()).then_some(inv)
}

fn mul(a: &[f64], v: &[f64]) -> Vec<f64> {
    a.chunks_exact(v.len().max(1)).map(|r| dot(r, v)).collect()
}

/// The pairs (s, y) as the rows of one matrix, with their inner products. A new pair costs one pass over the rows.
struct Memory {
    n: usize,
    m: usize,
    /// n rows: y_i in the slots 0..m, s_i in the slots m..2m.
    w: Vec<f64>,
    /// Slots in use, oldest first.
    order: Vec<usize>,
    /// W'W
    ww: Vec<f64>,
}

impl Memory {
    fn new(p: &Pairs, n: usize) -> Memory {
        let m = p.m;
        let mut a = Memory { n, m, w: Vec::new(), order: Vec::new(), ww: vec![0.0; 4 * m * m] };
        p.list.iter().for_each(|(s, y, _)| a.push(s, y));
        a
    }
    fn push(&mut self, s: &[f64], y: &[f64]) {
        let (m, k2) = (self.m, 2 * self.m);
        if self.w.is_empty() {
            self.w = vec![0.0; self.n * k2];
        }
        let slot = if self.order.len() == m {
            self.order.remove(0)
        } else {
            (0..m).find(|i| !self.order.contains(i)).unwrap_or(0)
        };
        self.order.push(slot);
        let (mut a, mut b) = (vec![0.0; k2], vec![0.0; k2]);
        for ((row, si), yi) in self.w.chunks_exact_mut(k2).zip(s).zip(y) {
            row[slot] = *yi;
            row[m + slot] = *si;
            axpy(*yi, row, &mut a);
            axpy(*si, row, &mut b);
        }
        for i in 0..k2 {
            self.ww[i * k2 + slot] = a[i];
            self.ww[slot * k2 + i] = a[i];
            self.ww[i * k2 + m + slot] = b[i];
            self.ww[(m + slot) * k2 + i] = b[i];
        }
    }
    fn clear(&mut self) {
        self.order.clear();
    }
    fn save(&self) -> Vec<(Vec<f64>, Vec<f64>)> {
        let column = |j: usize| self.w.chunks_exact(2 * self.m).map(|r| r[j]).collect();
        self.order.iter().map(|&j| (column(self.m + j), column(j))).collect()
    }
    fn row(&self, i: usize) -> &[f64] {
        &self.w[i * 2 * self.m..(i + 1) * 2 * self.m]
    }
    /// -H g by the two loops, H the inverse of B.
    fn direction(&self, g: &[f64]) -> Vec<f64> {
        let (m, k2) = (self.m, 2 * self.m);
        let mut d: Vec<f64> = g.iter().map(|v| -v).collect();
        let along = |j: usize, d: &[f64]| -> f64 { self.w.chunks_exact(k2).zip(d).map(|(r, v)| r[j] * v).sum() };
        let add = |a: f64, j: usize, d: &mut [f64]| self.w.chunks_exact(k2).zip(d).for_each(|(r, v)| *v += a * r[j]);
        let sy = |j: usize| self.ww[(m + j) * k2 + j];
        let mut a = vec![0.0; m];
        for &j in self.order.iter().rev() {
            a[j] = along(m + j, &d) / sy(j);
            add(-a[j], j, &mut d);
        }
        if let Some(&j) = self.order.last() {
            let c = sy(j) / self.ww[j * k2 + j];
            d.iter_mut().for_each(|v| *v *= c);
        }
        for &j in &self.order {
            let b = along(j, &d) / sy(j);
            add(a[j] - b, m + j, &mut d);
        }
        d
    }
}

/// B = theta I - W M W' with W = [Y, S] (the paper has [Y, theta S]; theta is in M here).
struct Compact<'a> {
    /// 2 m, or 0 without pairs.
    k2: usize,
    theta: f64,
    m: Vec<f64>,
    mem: &'a Memory,
}

impl<'a> Compact<'a> {
    /// `bare`: theta if there are no pairs.
    fn new(mem: &'a Memory, bare: f64) -> Option<Compact<'a>> {
        let Some(&last) = mem.order.last() else { return Some(Compact { k2: 0, theta: bare, m: Vec::new(), mem }) };
        let (m, k2, k) = (mem.m, 2 * mem.m, mem.order.len());
        let ww = |i: usize, j: usize| mem.ww[i * k2 + j];
        let theta = ww(last, last) / ww(m + last, last);
        // the matrix (3.4) of the paper over the slots in use, equilibrated: the diagonal becomes -1 and 1
        let slot = |i: usize| if i < k { mem.order[i] } else { m + mem.order[i - k] };
        let size: Vec<f64> = (0..2 * k)
            .map(|i| if i < k { ww(slot(i), slot(i + k)).sqrt() } else { (theta * ww(slot(i), slot(i))).sqrt() })
            .collect();
        let mut a = vec![0.0; 4 * k * k];
        for i in 0..2 * k {
            for j in 0..2 * k {
                let v = match (i < k, j < k) {
                    (true, true) if i == j => -ww(slot(i), slot(i + k)),
                    (true, true) => 0.0,
                    // L_ij = s_i'y_j for i > j
                    (false, true) if i - k > j => ww(slot(i), slot(j)),
                    (true, false) if j - k > i => ww(slot(j), slot(i)),
                    (false, false) => theta * ww(slot(i), slot(j)),
                    _ => 0.0,
                };
                a[i * 2 * k + j] = v / (size[i] * size[j]);
            }
        }
        let inv = invert(&a, 2 * k)?;
        let unit = |i: usize| if i < k { 1.0 / size[i] } else { theta / size[i] };
        let mut mm = vec![0.0; k2 * k2];
        for i in 0..2 * k {
            for j in 0..2 * k {
                mm[slot(i) * k2 + slot(j)] = inv[i * 2 * k + j] * unit(i) * unit(j);
            }
        }
        (theta > 0.0 && theta.is_finite()).then_some(Compact { k2, theta, m: mm, mem })
    }
    fn row(&self, i: usize) -> &[f64] {
        if self.k2 == 0 { &[] } else { self.mem.row(i) }
    }
}

/// A smallest-first heap of (breakpoint, index).
struct Heap(Vec<(f64, usize)>);

impl Heap {
    fn new(v: Vec<(f64, usize)>) -> Heap {
        let mut h = Heap(v);
        for i in (0..h.0.len() / 2).rev() {
            h.down(i);
        }
        h
    }
    fn down(&mut self, mut i: usize) {
        let n = self.0.len();
        loop {
            let mut c = 2 * i + 1;
            if c >= n {
                return;
            }
            if c + 1 < n && self.0[c + 1] < self.0[c] {
                c += 1;
            }
            if self.0[c] < self.0[i] {
                self.0.swap(i, c);
                i = c;
            } else {
                return;
            }
        }
    }
    fn pop(&mut self) -> Option<(f64, usize)> {
        let last = self.0.len().checked_sub(1)?;
        self.0.swap(0, last);
        let out = self.0.pop();
        self.down(0);
        out
    }
}

/// The generalised Cauchy point (Algorithm CP) and c = W'(xc - x).
fn cauchy(b: &Compact, x: &[f64], g: &[f64], l: &[f64], u: &[f64], cancel: Option<&dyn Fn() -> bool>) -> Option<(Vec<f64>, Vec<f64>)> {
    let n = x.len();
    let k2 = b.k2;
    let mut d = vec![0.0; n];
    let mut breaks = Vec::new();
    for i in 0..n {
        let t = if g[i] < 0.0 {
            (x[i] - u[i]) / g[i]
        } else if g[i] > 0.0 {
            (x[i] - l[i]) / g[i]
        } else {
            continue;
        };
        if t > 0.0 {
            d[i] = -g[i];
            if t < f64::INFINITY {
                breaks.push((t, i));
            }
        }
    }
    let mut p = vec![0.0; k2];
    for i in 0..n {
        if d[i] != 0.0 {
            axpy(d[i], b.row(i), &mut p);
        }
    }
    let mut c = vec![0.0; k2];
    let mut xc = x.to_vec();
    let dd = dot(&d, &d);
    let mut f1 = -dd;
    let mut f2 = b.theta * dd - dot(&p, &mul(&b.m, &p));
    let f20 = b.theta * dd;
    if !(f1 < 0.0) {
        return Some((xc, c));
    }
    let mut heap = Heap::new(breaks);
    let mut told = 0.0;
    let mut turn = 0usize;
    let dt = loop {
        if !(f2 > 0.0 && f2.is_finite()) {
            // lost to rounding: the model isn't usable any more
            if told == 0.0 {
                return None;
            }
            f2 = f2.max(EPS * f20);
        }
        let dtmin = -f1 / f2;
        let Some((t, i)) = heap.pop() else { break dtmin };
        let dt = t - told;
        if dtmin < dt {
            break dtmin;
        }
        turn += 1;
        if turn % 1024 == 0 && crate::subproblem::cancelled(cancel) {
            break 0.0;
        }
        xc[i] = if d[i] > 0.0 { u[i] } else { l[i] };
        let z = xc[i] - x[i];
        let gi = g[i];
        axpy(dt, &p, &mut c);
        f1 += dt * f2 + gi * gi + b.theta * gi * z;
        f2 -= b.theta * gi * gi;
        if k2 > 0 {
            let w = b.row(i);
            let mw = mul(&b.m, w);
            f1 -= gi * dot(&mw, &c);
            f2 -= 2.0 * gi * dot(&mw, &p) + gi * gi * dot(&mw, w);
            axpy(gi, w, &mut p);
        }
        d[i] = 0.0;
        told = t;
        if !(f1 < 0.0) {
            break 0.0;
        }
    };
    let dt = dt.max(0.0);
    let t = told + dt;
    for i in 0..n {
        if d[i] != 0.0 {
            xc[i] = (x[i] + t * d[i]).max(l[i]).min(u[i]);
        }
    }
    axpy(dt, &p, &mut c);
    xc.iter().all(|v| v.is_finite()).then_some((xc, c))
}

/// The direct primal step from the Cauchy point, projected into the box or truncated at the first bound: -B^-1 r on
/// the free variables, that is -(1/theta) r - (1/theta^2) Z'W (I - M W'ZZ'W / theta)^-1 M W'Z r.
fn subspace(b: &Compact, x: &[f64], g: &[f64], l: &[f64], u: &[f64], xc: &mut [f64], c: &[f64]) -> Option<()> {
    let k2 = b.k2;
    let n = x.len();
    let free: Vec<usize> = (0..n).filter(|&i| xc[i] != l[i] && xc[i] != u[i]).collect();
    if free.is_empty() || k2 == 0 {
        return Some(());
    }
    if free.len() == n {
        // the model's minimiser over all variables is x - H g; the two loops lose fewer digits than the formula below
        let du: Vec<f64> = b.mem.direction(g).iter().zip(x).zip(xc.iter()).map(|((d, x), c)| d + (x - c)).collect();
        return step_from(x, g, l, u, xc, &free, &du);
    }
    let mc = mul(&b.m, c);
    let r: Vec<f64> = free.iter().map(|&i| g[i] + b.theta * (xc[i] - x[i]) - dot(b.row(i), &mc)).collect();
    let mut v = vec![0.0; k2];
    for (ri, &i) in r.iter().zip(&free) {
        axpy(*ri, b.row(i), &mut v);
    }
    let v = mul(&b.m, &v);
    // W'ZZ'W from the free rows, or from W'W less the others
    let few = free.len() <= n / 2;
    let mut q = if few { vec![0.0; k2 * k2] } else { b.mem.ww.clone() };
    let mut add = |i: usize, s: f64| {
        let w = b.row(i);
        for (a, row) in q.chunks_exact_mut(k2).enumerate() {
            axpy(s * w[a], &w[..=a], &mut row[..=a]);
        }
    };
    if few {
        free.iter().for_each(|&i| add(i, 1.0));
    } else {
        (0..n).filter(|&i| xc[i] == l[i] || xc[i] == u[i]).for_each(|i| add(i, -1.0));
    }
    for i in 0..k2 {
        for j in 0..i {
            q[j * k2 + i] = q[i * k2 + j];
        }
    }
    let mut nn = vec![0.0; k2 * k2];
    for i in 0..k2 {
        for j in 0..k2 {
            let t: f64 = dot(&b.m[i * k2..(i + 1) * k2], &q[j * k2..(j + 1) * k2]);
            nn[i * k2 + j] = f64::from(u8::from(i == j)) - t / b.theta;
        }
    }
    let v = mul(&invert(&nn, k2)?, &v);
    let du: Vec<f64> = r.iter().zip(&free).map(|(ri, &i)| -(ri + dot(b.row(i), &v) / b.theta) / b.theta).collect();
    step_from(x, g, l, u, xc, &free, &du)
}

/// From the Cauchy point by `du` in the free variables, projected or truncated.
fn step_from(x: &[f64], g: &[f64], l: &[f64], u: &[f64], xc: &mut [f64], free: &[usize], du: &[f64]) -> Option<()> {
    let n = x.len();
    let mut alpha = 1.0f64;
    for (&s, &i) in du.iter().zip(free) {
        if !s.is_finite() {
            return None;
        }
        if s > 0.0 {
            alpha = alpha.min((u[i] - xc[i]) / s);
        } else if s < 0.0 {
            alpha = alpha.min((l[i] - xc[i]) / s);
        }
    }
    // the projected point if it lies downhill (Morales and Nocedal's remark), else the truncated step
    let full: Vec<f64> = du.iter().zip(free).map(|(s, &i)| (xc[i] + s).max(l[i]).min(u[i])).collect();
    if alpha < 1.0 {
        let mut old = Vec::with_capacity(free.len());
        for (v, &i) in full.iter().zip(free) {
            old.push(xc[i]);
            xc[i] = *v;
        }
        let slope: f64 = (0..n).map(|i| g[i] * (xc[i] - x[i])).sum();
        if slope < 0.0 {
            return Some(());
        }
        for (v, &i) in old.iter().zip(free) {
            xc[i] = *v;
        }
    }
    for (s, &i) in du.iter().zip(free) {
        let e = if *s > 0.0 { u[i] } else { l[i] };
        let hits = *s != 0.0 && (e - xc[i]) / s <= alpha;
        xc[i] = if hits { e } else { (xc[i] + alpha * s).max(l[i]).min(u[i]) };
    }
    Some(())
}

fn limits(run: &Run) -> (Vec<f64>, Vec<f64>) {
    match run.ev.bounds {
        Some(b) => (b.lower.clone(), b.upper.clone()),
        None => (vec![f64::NEG_INFINITY; run.x.len()], vec![f64::INFINITY; run.x.len()]),
    }
}

pub(crate) fn lbfgsb(run: &mut Run) -> Result<Status, Error> {
    let opt = run.opt;
    let n = run.x.len();
    let (l, u) = limits(run);
    let mut mem = Memory::new(&Pairs::new(run), n);
    let c2 = opt.c2.unwrap_or(0.9);
    let status = loop {
        if let Some(s) = run.may_go_on() {
            break s;
        }
        let mut target = None;
        // without pairs the model's curvature gives -g / theta the length of a first trial
        if let Some(b) = Compact::new(&mem, norm2(&run.g) / run.trial_length()) {
            if let Some((xc, c)) = cauchy(&b, &run.x, &run.g, &l, &u, run.ev.cancel) {
                let mut xb = xc.clone();
                if subspace(&b, &run.x, &run.g, &l, &u, &mut xb, &c).is_none() {
                    xb = xc;
                }
                target = Some(xb);
            }
        }
        if run.ev.cancelled() {
            break Status::Cancelled;
        }
        let bare = mem.order.is_empty();
        if bare && target.is_none() {
            // g'g is out of range: a projected gradient step of a reasonable length
            let gn = norm2(&run.g);
            let t = run.trial_length();
            target = Some((0..n).map(|i| (run.x[i] - run.g[i] / gn * t).max(l[i]).min(u[i])).collect());
        }
        let mut change = f64::INFINITY;
        if let Some(xb) = target {
            let d: Vec<f64> = xb.iter().zip(&run.x).map(|(a, b)| a - b).collect();
            let dn = norm2(&d);
            let slope = dot(&d, &run.g);
            if slope < 0.0 && slope.is_finite() && dn.is_finite() {
                match run.line_step(&d, slope, 1.0, Some(&xb), c2, true) {
                    (Move::Stop(s), _) => break s,
                    (Move::Failed { change: c }, _) => change = c,
                    (Move::Done { s, y, sy, .. }, st) => {
                        if sy > 0.0 {
                            mem.push(&s, &y);
                        }
                        if let Some(s) = st {
                            break s;
                        }
                        continue;
                    }
                }
            }
        }
        // no step: once more without the pairs
        if bare {
            break run.failure(change, change.is_infinite());
        }
        mem.clear();
    };
    run.warm.pairs = mem.save();
    Ok(status)
}

pub(crate) fn projected_newton(run: &mut Run) -> Result<Status, Error> {
    let opt = run.opt;
    let n = run.x.len();
    let (l, u) = limits(run);
    let mut plain = false;
    // turns a gradient into a length: s'y / y'y of the last step, an inverse curvature (a tenth of it is used)
    let mut unit = run.trial_length() / norm2(&inward(&run.x, &run.g, run.ev.bounds));
    let status = loop {
        if let Some(s) = run.may_go_on() {
            break s;
        }
        if run.ev.source == HvSource::Unknown {
            run.ev.find_source(&run.x)?;
        } else {
            run.ev.at_new_point(&run.x)?;
        }
        // the set I+: at or nearly at a bound with the gradient pushing outwards
        let mut w2 = 0.0;
        for i in 0..n {
            let v = pg1(run.x[i], 0.1 * unit * run.g[i], l[i], u[i]);
            w2 += v * v;
        }
        let eps = f64::sqrt(w2).min(1e-3);
        let near: Vec<bool> = (0..n)
            .map(|i| {
                let e = eps.min(0.25 * (u[i] - l[i]));
                run.g[i] > 0.0 && run.x[i] <= l[i] + e || run.g[i] < 0.0 && run.x[i] >= u[i] - e
            })
            .collect();
        let gf: Vec<f64> = (0..n).map(|i| if near[i] { 0.0 } else { run.g[i] }).collect();
        let mut curved = false;
        let gfn = norm2(&gf);
        // -g with the length of a first trial, unless a Newton direction is found
        let len = run.trial_length();
        let mut d: Vec<f64> = gf.iter().map(|v| if gfn > 0.0 { -v / gfn * len } else { 0.0 }).collect();
        let mut newton = false;
        if !plain && gfn > 0.0 {
            let cancel = run.ev.cancel;
            let (x, g, ev) = (&run.x, &run.g, &mut run.ev);
            let mut hv = |v: &[f64], o: &mut [f64]| {
                let ok = ev.hv(x, g, v, o);
                for i in 0..n {
                    if near[i] {
                        o[i] = 0.0;
                    }
                }
                ok
            };
            if let Ok((p, c)) = newton_direction(&mut hv, &gf, inner(opt, n, 1000), norm2(x).max(1.0), cancel) {
                let s = dot(&p, &gf);
                if s < -1e-14 * gfn * norm2(&p) && s.is_finite() {
                    d = p;
                    curved = c;
                    newton = true;
                }
            }
        }
        for i in 0..n {
            if near[i] {
                // towards the bound, no farther than the inverse curvature says: a length of its own, so that neither the
                // unit of f nor the slopes of other variables hold it back
                let room = if run.g[i] > 0.0 { l[i] - run.x[i] } else { u[i] - run.x[i] };
                let step = -unit * run.g[i];
                d[i] = if step.abs() < room.abs() { step } else { room };
            }
        }
        let dn = norm2(&d);
        let slope = dot(&d, &gf);
        let mut alpha = f64::min(1.0, opt.max_step / dn);
        let mut gt = vec![0.0; n];
        // |f - f_old| of the last three finite trials; no evidence without one
        let mut changes = [0.0f64; 3];
        let mut tried = false;
        let mut done: Option<(Vec<f64>, f64, f64)> = None;
        let mut stop = None;
        for t in 0..60 {
            if run.ev.cancelled() {
                stop = Some(Status::Cancelled);
                break;
            }
            if run.ev.counts.f >= opt.max_evaluations {
                stop = Some(Status::EvaluationLimit);
                break;
            }
            let xt: Vec<f64> = (0..n).map(|i| (run.x[i] + alpha * d[i]).max(l[i]).min(u[i])).collect();
            if xt == run.x || done.as_ref().is_some_and(|b| b.0 == xt) {
                break;
            }
            let ft = if inf_norm(&xt).is_finite() { run.ev.value(&xt) } else { f64::NAN };
            if run.ev.unbounded {
                run.ev.gradient(&xt, &mut gt);
                if inf_norm(&gt).is_finite() {
                    run.x = xt;
                    run.g = gt.clone();
                    run.f = ft;
                }
                stop = Some(Status::Unbounded);
                break;
            }
            // (37) of Bertsekas
            let mut want = -alpha * slope;
            for i in 0..n {
                if near[i] {
                    want += run.g[i] * (run.x[i] - xt[i]);
                }
            }
            if ft.is_finite() {
                changes[t % 3] = (ft - run.f).abs();
                tried = true;
                if run.f - ft >= opt.c1 * want {
                    if curved && t < 40 && done.as_ref().is_none_or(|b| ft < b.1) {
                        // unbounded model: go further while f falls
                        done = Some((xt, ft, alpha));
                        alpha *= 2.0;
                        if alpha * dn <= opt.max_step {
                            continue;
                        }
                        break;
                    }
                    if done.is_none() {
                        done = Some((xt, ft, alpha));
                    }
                    break;
                }
                if done.is_some() {
                    break;
                }
                let noise = opt.noise * run.f.abs();
                if (ft - run.f).abs() <= noise && want <= noise / opt.c1 {
                    // f can't decide; the projected gradient does
                    run.ev.gradient(&xt, &mut gt);
                    let (mut a, mut b) = (0.0f64, 0.0f64);
                    for i in 0..n {
                        a = a.max(pg1(xt[i], gt[i], l[i], u[i]).abs());
                        b = b.max(pg1(run.x[i], run.g[i], l[i], u[i]).abs());
                    }
                    let fallen = a < 0.9 * b;
                    if fallen {
                        done = Some((xt, ft, alpha));
                    }
                    // (equal values where the slope promises much more than rounding: a shorter step can still show a decrease)
                    if fallen || want <= 100.0 * noise {
                        // (the longer trials before this one say nothing about rounding)
                        changes = [changes[t % 3]; 3];
                        break;
                    }
                }
                // the parabola through phi(0), phi'(0) = -want / alpha and phi(alpha)
                let q = 0.5 * alpha * want / (ft - run.f + want);
                alpha = if q.is_finite() { q.clamp(0.1 * alpha, 0.5 * alpha) } else { 0.5 * alpha };
            } else {
                if done.is_some() {
                    break;
                }
                alpha *= 0.25;
            }
        }
        if let Some(s) = stop {
            break s;
        }
        if let Some((xt, ft, alpha)) = done {
            run.ev.gradient(&xt, &mut gt);
            if inf_norm(&gt).is_finite() {
                let s: Vec<f64> = xt.iter().zip(&run.x).map(|(a, b)| a - b).collect();
                let y: Vec<f64> = gt.iter().zip(&run.g).map(|(a, b)| a - b).collect();
                let t = dot(&s, &y) / dot(&y, &y);
                if t > 0.0 && t.is_finite() {
                    unit = t;
                }
                let step = Step {
                    kind: StepKind::Projected,
                    f_old: run.f,
                    f_new: ft,
                    slope_old: dot(&d, &run.g),
                    slope_new: dot(&d, &gt),
                    alpha,
                    sy: dot(&s, &gt) - dot(&s, &run.g),
                    stored: false,
                };
                let f_old = run.f;
                run.x = xt;
                run.g = gt;
                run.f = ft;
                plain = false;
                if let Some(s) = run.stepped(f_old, &s, step) {
                    break s;
                }
                continue;
            }
        }
        if plain || !newton {
            break run.failure(changes.iter().fold(0.0, |a: f64, b| a.max(*b)), !tried);
        }
        plain = true;
    };
    Ok(status)
}

#[cfg(test)]
mod tests {
    //! The Cauchy point and the subspace step against dense matrices and a segment by segment search.
    use super::*;

    /// theta I updated by the direct BFGS formula, pair by pair.
    fn dense(p: &Pairs, n: usize) -> Vec<f64> {
        let mut b = vec![0.0; n * n];
        let theta = p.list.back().map_or(1.0, |(_, y, sy)| y.iter().map(|v| v * v).sum::<f64>() / sy);
        (0..n).for_each(|i| b[i * n + i] = theta);
        for (s, y, sy) in &p.list {
            let bs = product(&b, s);
            let sbs: f64 = s.iter().zip(&bs).map(|(a, b)| a * b).sum();
            for i in 0..n {
                for j in 0..n {
                    b[i * n + j] += y[i] * y[j] / sy - bs[i] * bs[j] / sbs;
                }
            }
        }
        b
    }
    fn product(b: &[f64], v: &[f64]) -> Vec<f64> {
        b.chunks_exact(v.len()).map(|r| r.iter().zip(v).map(|(a, b)| a * b).sum()).collect()
    }
    fn solve(mut a: Vec<f64>, mut r: Vec<f64>) -> Vec<f64> {
        let n = r.len();
        for c in 0..n {
            for i in c + 1..n {
                let t = a[i * n + c] / a[c * n + c];
                (c..n).for_each(|j| a[i * n + j] -= t * a[c * n + j]);
                r[i] -= t * r[c];
            }
        }
        for i in (0..n).rev() {
            let s: f64 = (i + 1..n).map(|j| a[i * n + j] * r[j]).sum();
            r[i] = (r[i] - s) / a[i * n + i];
        }
        r
    }

    #[test]
    fn against_dense_matrices() {
        let mut rng = Rng(42);
        let (mut cut, mut full, mut hit, mut uphill) = (0, 0, 0, 0);
        for rep in 0..20000 {
            let n = 6;
            let k = rep % 5;
            let mut p = Pairs { m: 3, list: Default::default() };
            let mut mem: Option<Memory> = None;
            let v: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
            for _ in 0..k {
                let s: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
                // (every other time y = s + K v v's with a large K: then the projected point can lie uphill)
                let vs: f64 = v.iter().zip(&s).map(|(a, b)| a * b).sum();
                let mut y: Vec<f64> = if rep % 2 == 0 {
                    s.iter().enumerate().map(|(i, t)| t * (1.0 + i as f64) + 0.3 * rng.sym()).collect()
                } else {
                    s.iter().zip(&v).map(|(t, w)| t + 1e3 * w * vs).collect()
                };
                let mut sy: f64 = s.iter().zip(&y).map(|(a, b)| a * b).sum();
                if sy < 0.1 {
                    y = s.clone();
                    sy = s.iter().map(|v| v * v).sum();
                }
                p.push(s, y, sy);
                // (built up step by step and all at once)
                mem = match mem {
                    Some(mut a) => {
                        let (s, y, _) = p.list.back().unwrap();
                        Memory::push(&mut a, s, y);
                        Some(a)
                    }
                    None => Some(Memory::new(&p, n)),
                };
            }
            let mem = mem.unwrap_or_else(|| Memory::new(&p, n));
            assert!(mem.save().iter().zip(&p.list).all(|(a, b)| a.0 == b.0 && a.1 == b.1) && mem.order.len() == p.list.len());
            let b = Compact::new(&mem, 1.0).unwrap();
            let bd = dense(&p, n);
            let l: Vec<f64> = (0..n).map(|i| if i == 5 { f64::NEG_INFINITY } else { -rng.sym().abs() }).collect();
            let u: Vec<f64> = (0..n).map(|i| if i == 4 { f64::INFINITY } else { rng.sym().abs() }).collect();
            let x: Vec<f64> = (0..n).map(|i| if i == 3 { l[3] } else { 0.0 }).collect();
            let g: Vec<f64> = (0..n).map(|_| 3.0 * rng.sym()).collect();
            // the path P(x - t g), segment by segment
            let at = |t: f64| -> Vec<f64> { (0..n).map(|i| (x[i] - t * g[i]).max(l[i]).min(u[i])).collect() };
            let mut ts: Vec<f64> = (0..n)
                .map(|i| if g[i] < 0.0 { (x[i] - u[i]) / g[i] } else { (x[i] - l[i]) / g[i] })
                .filter(|t| t.is_finite() && *t > 0.0)
                .collect();
            ts.sort_by(f64::total_cmp);
            ts.push(f64::INFINITY);
            let mut t0 = 0.0;
            let mut tc = 0.0;
            for t1 in ts {
                let end = |i: usize| if g[i] < 0.0 { (x[i] - u[i]) / g[i] } else { (x[i] - l[i]) / g[i] };
                let d: Vec<f64> = (0..n).map(|i| if end(i) <= t0 { 0.0 } else { -g[i] }).collect();
                let z: Vec<f64> = at(t0).iter().zip(&x).map(|(a, b)| a - b).collect();
                let bz = product(&bd, &z);
                let slope: f64 = (0..n).map(|i| d[i] * (g[i] + bz[i])).sum();
                let bend: f64 = product(&bd, &d).iter().zip(&d).map(|(a, b)| a * b).sum();
                tc = t0;
                if slope >= 0.0 {
                    break;
                }
                if t0 - slope / bend < t1 {
                    tc = t0 - slope / bend;
                    break;
                }
                t0 = t1;
            }
            let want = at(tc);
            let (xc, c) = cauchy(&b, &x, &g, &l, &u, None).unwrap();
            assert!(xc.iter().zip(&want).all(|(a, b)| (a - b).abs() < 1e-8), "{rep}: {xc:?} {want:?}");
            let z: Vec<f64> = xc.iter().zip(&x).map(|(a, b)| a - b).collect();
            let mut wz = vec![0.0; b.k2];
            (0..n).for_each(|i| axpy(z[i], b.row(i), &mut wz));
            assert!(c.iter().zip(&wz).all(|(a, b)| (a - b).abs() < 1e-9));
            // B itself: theta z - W M W'z
            let mw = mul(&b.m, &wz);
            let bz = product(&bd, &z);
            assert!((0..n).all(|i| (b.theta * z[i] - dot(b.row(i), &mw) - bz[i]).abs() < 1e-9));
            // the subspace step
            let mut xb = xc.clone();
            subspace(&b, &x, &g, &l, &u, &mut xb, &c).unwrap();
            let free: Vec<usize> = (0..n).filter(|&i| xc[i] != l[i] && xc[i] != u[i]).collect();
            if b.k2 == 0 || free.is_empty() {
                assert_eq!(xb, xc);
                continue;
            }
            let a: Vec<f64> = free.iter().flat_map(|&i| free.iter().map(move |&j| (i, j))).map(|(i, j)| bd[i * n + j]).collect();
            let s = solve(a, free.iter().map(|&i| -g[i] - bz[i]).collect());
            let room = |i: usize, s: f64| if s > 0.0 { (u[i] - xc[i]) / s } else { (l[i] - xc[i]) / s };
            let alpha = free.iter().zip(&s).map(|(&i, s)| room(i, *s)).fold(1.0f64, f64::min);
            let mut proj = xc.clone();
            free.iter().zip(&s).for_each(|(&i, s)| proj[i] = (xc[i] + s).max(l[i]).min(u[i]));
            let downhill = (0..n).map(|i| g[i] * (proj[i] - x[i])).sum::<f64>() < 0.0;
            for (&i, s) in free.iter().zip(&s) {
                let want = if downhill { proj[i] } else { xc[i] + alpha * s };
                assert!((xb[i] - want).abs() < 1e-7, "{rep} {} {want}", xb[i]);
            }
            hit += usize::from((0..n).any(|i| xb[i] != xc[i] && (xb[i] == l[i] || xb[i] == u[i])));
            uphill += usize::from(!downhill);
            if alpha < 1.0 { cut += 1 } else { full += 1 }
        }
        assert!(cut > 50 && full > 50 && hit > 50 && uphill > 5, "{cut} {full} {hit} {uphill}");
    }
}
