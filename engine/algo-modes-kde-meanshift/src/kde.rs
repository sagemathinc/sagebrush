//! Kernel density by a k-d tree with certified bounds. The error accounting is in SPEC.md, section 1.
use crate::exact::cmp_radius;
use crate::fmath::{cos_half_pi, exp_neg, exp_neg_scaled, ln, two_sum, Dd, Scaled, EXP_MAX, U};
use crate::tree::{check_points, check_values, room, zeros, Node, Tree, Unit, Work, LEAF};
use crate::{Cancel, Error, MAX_DIM};
use std::cmp::Ordering;
use std::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kernel {
    Gaussian,
    Tophat,
    Epanechnikov,
    Exponential,
    Linear,
    Cosine,
}

impl Kernel {
    pub const ALL: [Kernel; 6] = [
        Kernel::Gaussian,
        Kernel::Tophat,
        Kernel::Epanechnikov,
        Kernel::Exponential,
        Kernel::Linear,
        Kernel::Cosine,
    ];
    pub fn name(self) -> &'static str {
        match self {
            Kernel::Gaussian => "gaussian",
            Kernel::Tophat => "tophat",
            Kernel::Epanechnikov => "epanechnikov",
            Kernel::Exponential => "exponential",
            Kernel::Linear => "linear",
            Kernel::Cosine => "cosine",
        }
    }
    pub fn from_name(s: &str) -> Option<Kernel> {
        Kernel::ALL.into_iter().find(|k| k.name() == s)
    }
    /// Zero from r = h on.
    pub fn bounded(self) -> bool {
        !matches!(self, Kernel::Gaussian | Kernel::Exponential)
    }
}

/// C_d: the constant that makes the kernel integrate to 1 in R^d for h = 1; relative error at most
/// (4d+40)u, unless it is no normal double. NaN for d = 0 or above MAX_DIM.
pub fn norm_const(kernel: Kernel, d: usize) -> f64 {
    if d == 0 || d > MAX_DIM { f64::NAN } else { constant(kernel, d).value() }
}

/// `norm_const` for 1 <= d <= MAX_DIM, also where a double is too small or too large for it.
pub fn constant(kernel: Kernel, d: usize) -> Scaled {
    let (new, one) = (Scaled::new, Scaled { m: 1.0, e: 0 });
    if kernel == Kernel::Gaussian {
        let mut p = if d % 2 == 1 { new((2.0 * PI).sqrt()) } else { one };
        for _ in 0..d / 2 {
            p = p.mul(new(2.0 * PI));
        }
        return one.div(p);
    }
    let mut v = if d % 2 == 1 { new(2.0) } else { one };
    let mut k = 2 + d % 2;
    while k <= d {
        v = v.mul(new(2.0 * PI / k as f64));
        k += 2;
    }
    let df = d as f64;
    match kernel {
        Kernel::Gaussian | Kernel::Tophat => one.div(v),
        Kernel::Epanechnikov => new(df + 2.0).div(new(2.0).mul(v)),
        Kernel::Linear => new(df + 1.0).div(v),
        Kernel::Exponential => one.div(v.mul((1..=d).fold(one, |p, k| p.mul(new(k as f64))))),
        Kernel::Cosine => {
            // I_m = (1/a - I_(m+2)) a^2/((m+1)(m+2)), downwards from I ~ 0 at a large m
            let a = PI / 2.0;
            let mut m = d - 1 + 80;
            let mut i = 0.0;
            while m > d - 1 {
                m -= 2;
                i = (1.0 / a - i) * (a * a) / ((m + 1) as f64 * (m + 2) as f64);
            }
            one.div(new(df).mul(v).mul(new(i)))
        }
    }
}

/// n^(-1/(d+4)), without any scale of the data. NaN if n or d is 0.
pub fn scott(n: usize, d: usize) -> f64 {
    if n == 0 || d == 0 {
        return f64::NAN;
    }
    (n as f64).powf(-1.0 / (d as f64 + 4.0))
}

/// (n (d+2)/4)^(-1/(d+4)), without any scale of the data. NaN if n or d is 0.
pub fn silverman(n: usize, d: usize) -> f64 {
    if n == 0 || d == 0 {
        return f64::NAN;
    }
    (n as f64 * (d as f64 + 2.0) / 4.0).powf(-1.0 / (d as f64 + 4.0))
}

/// The least positive double.
const LEAST: f64 = f64::from_bits(1);

/// The density at one point. lo <= f <= hi and log_lo <= ln f <= log_hi.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Density {
    /// The logarithm of the middle of the interval; just some number in the bounds if they are [-inf, -1e149].
    pub log_density: f64,
    pub log_lo: f64,
    pub log_hi: f64,
    pub lo: f64,
    pub hi: f64,
    /// hi is finite and hi - lo <= atol + rtol f is certain, for the `lo` and `hi` returned here.
    pub tolerance_met: bool,
    /// Number of kernel values computed.
    pub points: usize,
}

/// The points and weights, arranged; independent of kernel and bandwidth.
struct Model {
    tree: Tree,
    /// Weights in tree order, scaled so that the largest is in [1, 2). None: all 1.
    w: Option<Vec<f64>>,
    /// Weight of each node, relative error at most 60u.
    node_w: Vec<f64>,
    total: f64,
}

impl Model {
    fn new(data: &[f64], d: usize, weights: Option<&[f64]>, work: &Work) -> Result<Model, Error> {
        let n = check_points(data, d)?;
        let Some(weights) = weights else {
            let tree = Tree::all(data, d, work)?;
            let mut node_w = room(tree.nodes.len())?;
            node_w.extend(tree.nodes.iter().map(|k| k.len() as f64));
            return Ok(Model { tree, w: None, node_w, total: n as f64 });
        };
        if weights.len() != n {
            return Err(Error::Shape);
        }
        let (mut least, mut most) = (f64::INFINITY, 0.0f64);
        for &w in weights {
            if !w.is_finite() || w < 0.0 {
                return Err(Error::BadWeight);
            }
            if w > 0.0 {
                least = least.min(w);
                most = most.max(w);
            }
        }
        if most == 0.0 {
            return Err(Error::ZeroWeight);
        }
        let (least, most) = (Scaled::new(least), Scaled::new(most));
        if most.e - least.e >= 900 {
            return Err(Error::BadWeight);
        }
        let mut idx = room(n)?;
        idx.extend((0..n as u32).filter(|&i| weights[i as usize] > 0.0));
        let tree = Tree::new(data, d, idx, work)?;
        let mut w = room(tree.n)?;
        w.extend(tree.idx.iter().map(|&i| {
            let x = Scaled::new(weights[i as usize]);
            Scaled { m: x.m, e: x.e - most.e }.value()
        }));
        let mut node_w = room(tree.nodes.len())?;
        node_w.resize(tree.nodes.len(), 0.0);
        // children come after their parents
        for k in (0..tree.nodes.len()).rev() {
            let node = tree.nodes[k];
            node_w[k] = if node.is_leaf() {
                w[node.start as usize..node.end as usize].iter().sum()
            } else {
                node_w[node.left as usize] + node_w[node.right as usize]
            };
        }
        let total = node_w[0];
        Ok(Model { tree, w: Some(w), node_w, total })
    }

    fn weight(&self, p: usize) -> f64 {
        self.w.as_ref().map_or(1.0, |w| w[p])
    }
}

/// One kernel sum in progress.
struct Sum<'a> {
    m: &'a Model,
    kernel: Kernel,
    unit: Unit,
    q: &'a [f64],
    skip: usize,
    /// exponent = f(r2 * inv): the factor that makes the argument of the kernel
    inv: f64,
    /// exponent of the nearest point (0 for bounded kernels)
    t0: f64,
    atol: f64,
    rtol: f64,
    /// (d+8)u
    arg_err: f64,
    /// absolute error of a bounded kernel value
    abs_err: f64,
    lower: f64,
    lower_c: f64,
    gap: f64,
    round: f64,
    done: f64,
    points: usize,
    work: &'a Work<'a>,
}

impl Sum<'_> {
    fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.lower, x);
        self.lower = s;
        self.lower_c += e;
    }

    /// Kernel value at the computed argument t = r2 * inv, for bounded kernels, t <= 1.
    #[inline(always)]
    fn bounded_value(kernel: Kernel, t: f64) -> f64 {
        match kernel {
            Kernel::Epanechnikov => 1.0 - t,
            Kernel::Linear => 1.0 - t.sqrt(),
            Kernel::Cosine => cos_half_pi(t.sqrt()).max(0.0),
            _ => 1.0,
        }
    }

    fn exponent(&self, r2: f64) -> f64 {
        if self.kernel == Kernel::Gaussian { r2 * self.inv } else { r2.sqrt() * self.inv }
    }

    fn run(&mut self, k: u32, range: (f64, f64)) -> Result<(), Error> {
        self.work.tick(1)?;
        let node = self.m.tree.node(k);
        let holds_skip = (node.start as usize..node.end as usize).contains(&self.skip);
        if !holds_skip && self.take(k, range) {
            return Ok(());
        }
        if node.is_leaf() {
            self.work.tick(LEAF)?;
            self.leaf(node);
            self.done += self.m.node_w[k as usize];
            return Ok(());
        }
        let a = self.m.tree.box_range(node.left, self.q, self.unit.s);
        let b = self.m.tree.box_range(node.right, self.q, self.unit.s);
        if a.0 <= b.0 {
            self.run(node.left, a)?;
            self.run(node.right, b)
        } else {
            self.run(node.right, b)?;
            self.run(node.left, a)
        }
    }

    /// Takes the node unopened if the tolerance allows it.
    fn take(&mut self, k: u32, (near, far): (f64, f64)) -> bool {
        let w = self.m.node_w[k as usize];
        let slack = self.m.tree.slack();
        // bounds of the kernel over the node, up to the error `err`
        let (k_lo, k_hi, err);
        if self.kernel.bounded() {
            let (tn, tf) = (near * self.inv, far * self.inv);
            if tn >= 1.0 + slack {
                self.done += w;
                return true;
            }
            if tn >= 1.0 - slack {
                // perhaps no point is inside: the leaves decide exactly
                return false;
            }
            k_hi = Self::bounded_value(self.kernel, tn.min(1.0));
            k_lo = if tf <= 1.0 - slack { Self::bounded_value(self.kernel, tf) } else { 0.0 };
            err = self.abs_err + 100.0 * U * k_hi;
        } else {
            // no point has a computed exponent below t0
            let x = (self.exponent(near) - self.t0).max(0.0);
            let y = self.exponent(far) - self.t0;
            k_hi = exp_neg(x.min(EXP_MAX));
            k_lo = if y <= EXP_MAX { exp_neg(y.max(0.0)) } else { 0.0 };
            let xe = x.min(EXP_MAX) * k_hi + if k_lo > 0.0 { y * k_lo } else { 0.0 };
            err = xe * self.arg_err + 100.0 * U * k_hi;
        }
        let (l, g) = (w * k_lo, w * (k_hi - k_lo).max(0.0));
        if self.gap + g > self.atol * (self.done + w) + self.rtol * (self.lower + l) {
            return false;
        }
        self.add(l);
        self.gap += g;
        self.round += w * err;
        self.done += w;
        true
    }

    fn leaf(&mut self, node: Node) {
        let mut r2 = [0.0; LEAF];
        let len = self.m.tree.leaf_dist(node, self.q, self.unit.s, &mut r2);
        let start = node.start as usize;
        let mut w = [1.0; LEAF];
        if let Some(all) = &self.m.w {
            w[..len].copy_from_slice(&all[start..start + len]);
        }
        let mut count = len;
        if let Some(i) = self.skip.checked_sub(start).filter(|&i| i < len) {
            w[i] = 0.0;
            count -= 1;
        }
        self.points += count;
        if self.kernel.bounded() {
            self.leaf_bounded(start, len, &r2, &w);
        } else {
            self.leaf_exponential(len, &r2, &w);
        }
    }

    fn leaf_exponential(&mut self, len: usize, r2: &[f64; LEAF], w: &[f64; LEAF]) {
        let mut x = [0.0; LEAF];
        let (inv, t0) = (self.inv, self.t0);
        if self.kernel == Kernel::Gaussian {
            for i in 0..LEAF {
                x[i] = r2[i] * inv - t0;
            }
        } else {
            for i in 0..LEAF {
                x[i] = r2[i].sqrt() * inv - t0;
            }
        }
        // unused places get weight 0; the excluded point may lie below t0. Small loops: they vectorize.
        let mut wn = [0.0; LEAF];
        wn[..len].copy_from_slice(&w[..len]);
        let mut wf = [0.0; LEAF];
        let mut y = [0.0; LEAF];
        for i in 0..LEAF {
            let near = x[i] <= EXP_MAX;
            wf[i] = if near { 0.0 } else { wn[i] };
            wn[i] = if near { wn[i] } else { 0.0 };
            y[i] = if near { x[i] } else { EXP_MAX };
            y[i] = if y[i] > 0.0 { y[i] } else { 0.0 };
        }
        let mut v = [0.0; LEAF];
        for i in 0..LEAF {
            v[i] = wn[i] * exp_neg(y[i]);
        }
        let mut c = [0.0; LEAF];
        for i in 0..LEAF {
            c[i] = v[i] * y[i];
        }
        let far: f64 = wf.iter().sum();
        let sum: f64 = v.iter().sum();
        let arg: f64 = c.iter().sum();
        self.add(sum);
        self.round += arg * self.arg_err + 45.0 * U * sum;
        if far > 0.0 {
            // each such value lies in [0, exp(-708)], up to the error of the argument
            self.round += far * exp_neg(EXP_MAX - 1.0);
        }
    }

    fn leaf_bounded(&mut self, start: usize, len: usize, r2: &[f64; LEAF], w: &[f64; LEAF]) {
        let slack = self.m.tree.slack();
        let mut t = [2.0; LEAF];
        let mut close = 0usize;
        for i in 0..len {
            t[i] = r2[i] * self.inv;
            close += usize::from((t[i] - 1.0).abs() <= slack);
        }
        if close > 0 {
            // decide |x - q| < h exactly
            for (i, ti) in t.iter_mut().enumerate().take(len) {
                if (*ti - 1.0).abs() <= slack {
                    let x = self.m.tree.point(start + i);
                    let inside = cmp_radius(x, self.q, self.unit.h) == Ordering::Less;
                    *ti = if inside { ti.min(1.0 - U) } else { 2.0 };
                }
            }
        }
        let (mut sum, mut weight) = (0.0, 0.0);
        macro_rules! go {
            ($k:expr) => {{
                let mut v = [0.0; LEAF];
                let mut c = [0.0; LEAF];
                for i in 0..LEAF {
                    let on = if t[i] < 1.0 { w[i] } else { 0.0 };
                    c[i] = on;
                    v[i] = on * Self::bounded_value($k, t[i].min(1.0));
                }
                for i in 0..LEAF {
                    sum += v[i];
                    weight += c[i];
                }
            }};
        }
        match self.kernel {
            Kernel::Epanechnikov => go!(Kernel::Epanechnikov),
            Kernel::Linear => go!(Kernel::Linear),
            Kernel::Cosine => go!(Kernel::Cosine),
            _ => go!(Kernel::Tophat),
        }
        self.add(sum);
        self.round += weight * self.abs_err + 45.0 * U * sum;
    }
}

/// Whether hi - lo <= atol + rtol f is certain for every f >= lo. Each step is rounded to the safe side.
fn within_tolerance(lo: f64, hi: f64, (atol, rtol): (f64, f64)) -> bool {
    if hi == lo {
        return true;
    }
    let part = (rtol.min(f64::MAX) * lo).next_down().max(0.0);
    let allowed = if part == 0.0 { atol } else { (atol + part).next_down() };
    let width = if lo == 0.0 { hi } else { (hi - lo).next_up() };
    hi < f64::INFINITY && width <= allowed
}

fn density(
    m: &Model,
    kernel: Kernel,
    unit: Unit,
    q: &[f64],
    tol: (f64, f64),
    skip: usize,
    total: f64,
    work: &Work,
) -> Result<Density, Error> {
    let d = m.tree.d;
    let df = d as f64;
    let hh = unit.m * unit.m;
    let inv = match kernel {
        Kernel::Gaussian => 0.5 / hh,
        Kernel::Exponential => 1.0 / unit.m,
        _ => 1.0 / hh,
    };
    let mut t0 = 0.0;
    if !kernel.bounded() {
        let r2 = m.tree.nearest_r2(q, unit.s, skip, work)?;
        t0 = if kernel == Kernel::Gaussian { r2 * inv } else { r2.sqrt() * inv };
        if t0 >= 1e150 {
            // so far away that only the order of magnitude is certain: the constants and weights are
            // below exp(1e11), and the true exponent is above 1e149
            return Ok(Density {
                log_density: -t0.min(f64::MAX),
                log_lo: f64::NEG_INFINITY,
                log_hi: -1e149,
                lo: 0.0,
                hi: LEAST,
                tolerance_met: within_tolerance(0.0, LEAST, tol),
                points: 0,
            });
        }
    }
    // f = S exp(-t0) factor, S the shifted sum
    let mut hd = Scaled { m: 1.0, e: 0 };
    let hm = Scaled { m: unit.m, e: unit.e };
    for _ in 0..d {
        hd = hd.mul(hm);
    }
    let factor = constant(kernel, d).div(hd.mul(Scaled::new(total)));
    // beyond this the density is below every positive double: h^-d is at most 2^(990 d), C_d at most 1
    let shrink = if t0 <= 1048576.0 * (df / 64.0).max(1.0) { Some(exp_neg_scaled(t0)) } else { None };
    // tolerance per unit of weight, in units of the shifted kernel
    let atol = if tol.0 == 0.0 {
        0.0
    } else {
        // the density is atol: S = atol / (factor exp(-t0)), spread over the total weight
        shrink.map_or(1e300, |s| {
            let a = Scaled::new(tol.0.min(f64::MAX)).div(factor.mul(s).mul(Scaled::new(total)));
            a.value().min(1e300)
        })
    };
    let mut s = Sum {
        m,
        kernel,
        unit,
        q,
        skip,
        inv,
        t0,
        atol: 0.99 * atol.min(1e300),
        rtol: (0.99 * tol.1.min(1e300)).max(U / 4.0),
        arg_err: (df + 8.0) * U,
        abs_err: if kernel == Kernel::Tophat { 0.0 } else { (2.0 * df + 24.0) * U },
        lower: 0.0,
        lower_c: 0.0,
        gap: 0.0,
        round: 0.0,
        done: 0.0,
        points: 0,
        work,
    };
    let range = m.tree.box_range(0, q, unit.s);
    s.run(0, range)?;
    let sum = s.lower + s.lower_c;
    // constant, powers of h, total weight, products, compensated sum
    let rel = (6.0 * df + 150.0) * U;
    let round = s.round * 1.0001;
    let lo = ((sum - round) * (1.0 - rel)).max(0.0);
    let hi = (sum + s.gap * (1.0 + 1e-7) + round) * (1.0 + rel);
    if hi == 0.0 {
        return Ok(Density {
            log_density: f64::NEG_INFINITY,
            log_lo: f64::NEG_INFINITY,
            log_hi: f64::NEG_INFINITY,
            lo: 0.0,
            hi: 0.0,
            tolerance_met: true,
            points: s.points,
        });
    }
    // the error of the common exponent t0
    let shift = t0 * (df + 8.0) * U + 1e-100;
    let log = |x: f64| {
        let (l, e) = ln(Scaled::new(x).mul(factor));
        let v = l - t0;
        (v, (e + shift + 2.0 * U * (l.abs() + v.abs())) * 1.0001)
    };
    let (h, he) = log(hi);
    let log_hi = (h + he).next_up();
    let log_lo = if lo > 0.0 {
        let (l, e) = log(lo);
        (l - e).next_down()
    } else {
        f64::NEG_INFINITY
    };
    let mid = log(lo + (hi - lo) / 2.0).0.clamp(log_lo, log_hi);
    let (dlo, dhi) = match shrink {
        Some(z) => {
            let c = factor.mul(z);
            // (above 2^20 the reduction in `exp_neg_scaled` rounds too: at most t0 u)
            let shift = if t0 > 1048576.0 { shift + 2.0 * t0 * U } else { shift };
            // exp(-shift) >= 1 - shift; exp(shift) <= 1 + 1.01 shift up to 0.01, which only d > 64 passes
            let e = 1.01 * shift + 20.0 * U;
            let grow = if shift <= 0.01 {
                1.0 + e
            } else if shift <= EXP_MAX {
                (1.0 + 40.0 * U) / exp_neg(shift)
            } else {
                f64::INFINITY
            };
            let low = lo * (1.0 - e);
            let dlo = if low > 0.0 {
                let v = Scaled::new(low).mul(c);
                if v.value() == f64::INFINITY { f64::MAX } else { v.below() }
            } else {
                0.0
            };
            let high = hi * grow;
            (dlo, if high < f64::INFINITY { Scaled::new(high).mul(c).above() } else { f64::INFINITY })
        }
        None => (0.0, LEAST),
    };
    Ok(Density {
        log_density: mid,
        log_lo,
        log_hi,
        lo: dlo,
        hi: dhi,
        tolerance_met: within_tolerance(dlo, dhi, tol),
        points: s.points,
    })
}

/// A kernel density estimate.
pub struct Kde {
    model: Model,
    kernel: Kernel,
    unit: Unit,
    /// Weights and points as given, for sampling.
    data: Vec<f64>,
    weights: Option<Vec<f64>>,
}

impl Kde {
    /// `data` holds the points row by row, d coordinates each.
    pub fn new(
        data: &[f64],
        d: usize,
        weights: Option<&[f64]>,
        kernel: Kernel,
        h: f64,
        cancel: Cancel,
    ) -> Result<Kde, Error> {
        let unit = Unit::new(h)?;
        let model = Model::new(data, d, weights, &Work::new(cancel, d))?;
        let mut copy = room(data.len())?;
        copy.extend_from_slice(data);
        let weights = match weights {
            Some(w) => {
                let mut v = room(w.len())?;
                v.extend_from_slice(w);
                Some(v)
            }
            None => None,
        };
        Ok(Kde { model, kernel, unit, data: copy, weights })
    }

    pub fn dim(&self) -> usize {
        self.model.tree.d
    }

    /// The density at q, with bounds.
    pub fn eval(&self, q: &[f64], atol: f64, rtol: f64, cancel: Cancel) -> Result<Density, Error> {
        if q.len() != self.dim() {
            return Err(Error::Shape);
        }
        self.one(q, atol, rtol, &Work::new(cancel, self.dim()))
    }

    fn one(&self, q: &[f64], atol: f64, rtol: f64, work: &Work) -> Result<Density, Error> {
        check_values(q)?;
        if !(atol >= 0.0 && rtol >= 0.0) {
            return Err(Error::BadTolerance);
        }
        let m = &self.model;
        density(m, self.kernel, self.unit, q, (atol, rtol), usize::MAX, m.total, work)
    }

    /// The density at each row of `queries`.
    pub fn eval_many(
        &self,
        queries: &[f64],
        atol: f64,
        rtol: f64,
        cancel: Cancel,
    ) -> Result<Vec<Density>, Error> {
        let d = self.dim();
        if queries.len() % d != 0 {
            return Err(Error::Shape);
        }
        let mut out = room(queries.len() / d)?;
        // one count of work for all queries: many cheap ones must ask too
        let work = Work::new(cancel, self.dim());
        for q in queries.chunks_exact(d) {
            out.push(self.one(q, atol, rtol, &work)?);
        }
        Ok(out)
    }

    /// One sample per uniform number in [0, 1), with d standard normal numbers each.
    /// Gaussian and tophat kernels only. `Range` if a sample is no finite double.
    pub fn sample(&self, uniforms: &[f64], normals: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        if !matches!(self.kernel, Kernel::Gaussian | Kernel::Tophat) {
            return Err(Error::Unsupported);
        }
        let d = self.dim();
        if uniforms.len().checked_mul(d) != Some(normals.len()) {
            return Err(Error::Shape);
        }
        if normals.iter().any(|z| !z.is_finite()) {
            return Err(Error::NotFinite);
        }
        if uniforms.iter().any(|v| !(0.0..1.0).contains(v)) {
            return Err(Error::BadParameter);
        }
        let n = self.data.len() / d;
        // running sums of the weights, scaled as in the model
        let mut run: Vec<f64> = Vec::new();
        if let Some(w) = &self.weights {
            run = room(n)?;
            let most = w.iter().fold(0.0f64, |a, &b| a.max(b));
            let mut s = 0.0;
            for &x in w {
                s += x / most;
                run.push(s);
            }
        }
        let mut out = room(normals.len())?;
        let work = Work::new(cancel, self.dim());
        for (&v, z) in uniforms.iter().zip(normals.chunks_exact(d)) {
            work.tick(LEAF)?;
            let i = match run.last() {
                None => ((v * n as f64) as usize).min(n - 1),
                // v * total < total, so some running sum is larger, except after rounding
                Some(&total) => {
                    let i = run.partition_point(|&c| c <= v * total);
                    if i < n { i } else { run.partition_point(|&c| c < total).min(n - 1) }
                }
            };
            let (mut f, mut big) = (self.unit.h, 1.0);
            if self.kernel == Kernel::Tophat {
                let most = z.iter().fold(0.0f64, |a, b| a.max(b.abs()));
                if most > 0.0 {
                    // the length is big * len, which may overflow; the direction may not
                    big = most;
                    let len = z.iter().map(|x| (x / big) * (x / big)).sum::<f64>().sqrt();
                    f = radius(d, big * len) / len * self.unit.h;
                }
            }
            for (x, z) in self.data[i * d..][..d].iter().zip(z) {
                let y = x + z / big * f;
                if !y.is_finite() {
                    return Err(Error::Range);
                }
                out.push(y);
            }
        }
        Ok(out)
    }
}

/// P(d/2, len^2/2)^(1/d) for len > 0, by the series of DLMF 8.7.1:
/// P(a,x) = x^a e^-x / Gamma(a+1) (1 + x/(a+1) + x^2/((a+1)(a+2)) + ...).
fn radius(d: usize, len: f64) -> f64 {
    let (a, x) = (d as f64 / 2.0, len * len / 2.0);
    if d > 64 {
        return radius_of_many(d, a, x, len);
    }
    if len > 60.0 {
        return 1.0; // 1 - P < 1e-300
    }
    let (mut term, mut sum, mut k) = (1.0, 1.0, a);
    while term > sum * 1e-17 {
        k += 1.0;
        term *= x / k;
        sum += term;
    }
    // Gamma(d/2 + 1)
    let mut g = if d % 2 == 1 { PI.sqrt() } else { 1.0 };
    let mut j = 2 - d % 2;
    while j <= d {
        g *= j as f64 / 2.0;
        j += 2;
    }
    // (x^a)^(1/d) = sqrt(x)
    (len / 2f64.sqrt() * ((sum.ln() - x - g.ln()) / d as f64).exp()).min(1.0)
}

/// `radius` for d > 64, by logarithms: Gamma(a+1) and the series pass the largest double.
fn radius_of_many(d: usize, a: f64, x: f64, len: f64) -> f64 {
    if x > 2.0 * a + 800.0 {
        return 1.0; // 1 - P <= exp(a - x + a ln(x/a)) < 1e-300
    }
    let (mut term, mut sum, mut k, mut out) = (1.0, 1.0, a, 0.0);
    while term > sum * 1e-17 {
        k += 1.0;
        term *= x / k;
        sum += term;
        if sum > 1e250 {
            term /= sum;
            out += sum.ln();
            sum = 1.0;
        }
    }
    let first = if d % 2 == 1 { PI.ln() / 2.0 } else { 0.0 };
    let g = (1..=d).rev().step_by(2).fold(first, |g, j| g + (j as f64 / 2.0).ln());
    (len / 2f64.sqrt() * ((out + sum.ln() - x - g) / d as f64).exp()).min(1.0)
}

/// Leave-one-out log-likelihoods for a grid of bandwidths.
#[derive(Clone, Debug, PartialEq)]
pub struct Loo {
    /// -inf also where the sum is below every double.
    pub score: Vec<f64>,
    /// Bounds of each score.
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// The first index of the largest score; None if all are -inf.
    pub best: Option<usize>,
    /// The bounds prove that `best` is the only maximum.
    pub separated: bool,
}

/// For each h in the grid the sum over i of ln f_(-i)(x_i).
pub fn loo_grid(
    data: &[f64],
    d: usize,
    weights: Option<&[f64]>,
    kernel: Kernel,
    grid: &[f64],
    cancel: Cancel,
) -> Result<Loo, Error> {
    let work = Work::new(cancel, d);
    let mut units = room(grid.len())?;
    for &h in grid {
        units.push(Unit::new(h)?);
    }
    let m = Model::new(data, d, weights, &work)?;
    let n = m.tree.n;
    if n < 2 {
        return Err(Error::ZeroWeight);
    }
    // total weight without point p: before it plus after it, so that nothing cancels
    let mut others = room(n)?;
    let mut s = Dd::default();
    for p in 0..n {
        others.push(s.hi);
        s = s.add_f(m.weight(p));
    }
    s = Dd::default();
    for p in (0..n).rev() {
        others[p] += s.hi;
        s = s.add_f(m.weight(p));
    }
    let mut out =
        Loo { score: room(grid.len())?, lo: room(grid.len())?, hi: room(grid.len())?, best: None, separated: false };
    let mut q = zeros(d)?;
    for unit in units {
        let (mut a, mut lo, mut hi) = (Dd::default(), Dd::default(), Dd::default());
        // sums of the absolute values added to `lo` and to `hi`
        let (mut size_lo, mut size_hi) = (0.0, 0.0);
        let mut dead = false;
        let mut open = false;
        for p in 0..n {
            for (c, x) in q.iter_mut().zip(m.tree.point(p)) {
                *c = x;
            }
            let f = density(&m, kernel, unit, &q, (0.0, 0.0), p, others[p], &work)?;
            if f.log_hi == f64::NEG_INFINITY {
                dead = true;
                break;
            }
            hi = hi.add_f(f.log_hi);
            size_hi += f.log_hi.abs();
            if f.log_lo == f64::NEG_INFINITY {
                open = true;
            } else {
                lo = lo.add_f(f.log_lo);
                size_lo += f.log_lo.abs();
            }
            a = a.add_f(f.log_density);
        }
        let none = f64::NEG_INFINITY;
        // The terms are below 1e11, so a sum that is not finite has passed -1.8e308 (and may then have
        // become NaN). An upper bound of a term is above -1e151, so `hi` cannot get there.
        let down = |x: f64| if x.is_finite() { x } else { none };
        out.score.push(if dead { none } else { down(a.hi) });
        out.lo.push(if dead || open { none } else { down(lo.hi - 4.0 * U * size_lo) });
        out.hi.push(if dead { none } else { hi.hi + 4.0 * U * size_hi });
    }
    for (i, &x) in out.score.iter().enumerate() {
        if x > out.best.map_or(f64::NEG_INFINITY, |b| out.score[b]) {
            out.best = Some(i);
        }
    }
    if let Some(b) = out.best {
        out.separated = (0..grid.len()).all(|i| i == b || out.hi[i] < out.lo[b]);
    }
    Ok(out)
}
