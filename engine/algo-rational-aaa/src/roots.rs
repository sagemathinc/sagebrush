//! Poles, residues and zeros: the zeros of sum c_j / (x - z_j).
//! Starting values from the arrowhead pencil with its two eigenvalues at infinity taken out (qz.rs), then simultaneous
//! Newton steps on the sum itself with 31 digits (double.rs) and a proof that all roots are found, or, where that fails,
//! the same steps in f64; then Gerschgorin discs for the rounding errors of the coefficients. SPEC.md, "Poles and zeros".

use crate::double::Cd;
use crate::qz::{eigenvalues, Pencil};
use crate::rational::Rational;
use crate::scalar::{exponent, ldexp, nrm2, Scalar, Wide, C64, U};
use crate::types::{cancelled, AaaError, Cancel};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pole {
    /// The pole, `points[support]` + offset, rounded.
    pub value: C64,
    /// n(p) / d'(p). Meaningful for a simple pole; of no use when `isolated` is false.
    pub residue: C64,
    /// The disc of this radius about `points[support]` + offset belongs to a union of discs that holds all finite poles.
    /// Not to be relied on for an offset below 2^-1022, which has lost digits: the radius can then be 0 and the offset not exact.
    pub radius: f64,
    /// The disc meets no other pole's disc: it holds exactly one pole of r. (The disc can be far larger than the pole's
    /// distance from the points, above all beside poles at infinity: look at `radius` too.) If false, the entry can still
    /// be right to all digits; only the discs don't prove it.
    pub isolated: bool,
    /// Index of the nearest support point.
    pub support: usize,
    /// The pole minus that point: known to more digits than `value` when they are close.
    pub offset: C64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Poles {
    /// Sorted by real part, then imaginary part.
    pub list: Vec<Pole>,
    /// How many of the m - 1 poles of the form are at infinity up to rounding (see SPEC.md).
    pub at_infinity: usize,
}

/// As `Pole`, for the zeros of the numerator: use an entry on its own only if it is `isolated` and `radius` is small.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Zero {
    pub value: C64,
    pub radius: f64,
    pub isolated: bool,
    pub support: usize,
    pub offset: C64,
}

/// All finite zeros of the form. What can be wrong with such a list: see `Rational::zeros`.
#[derive(Clone, Debug, PartialEq)]
pub struct Zeros {
    pub list: Vec<Zero>,
    pub at_infinity: usize,
    /// r is the zero function: the list is empty and says nothing.
    pub identically_zero: bool,
}

/// z_k + off, z_k the nearest node
#[derive(Clone, Copy, Debug)]
struct Root {
    k: usize,
    off: C64,
}

/// The same with twice the digits
#[derive(Clone, Copy, Debug)]
struct Fine {
    k: usize,
    off: Cd,
}

struct Found {
    root: Root,
    radius: f64,
    isolated: bool,
}

/// The largest ratio of two coefficients, as a power of 2, for which the sums below keep their digits: a term is at
/// least 2^-900 2^-61 then (a root lies at most 2^60 away from the points). SPEC.md, "Range".
const SPREAD: i32 = 900;

/// The coefficients times a power of 2, the largest component of all in [1, 2).
fn level(c: &[Wide]) -> Result<Vec<C64>, AaaError> {
    let (low, top) = c.iter().fold((i32::MAX, i32::MIN), |(l, t), c| (l.min(c.e), t.max(c.e)));
    if c.len() > 1 && top - low > SPREAD {
        return Err(AaaError::Range);
    }
    Ok(c.iter().map(|c| c.value(-top)).collect())
}

struct Sum {
    z: Vec<C64>,
    c: Vec<C64>,
    real: bool,
    /// relative error of the c_j, in units roundoff
    fuzz: f64,
}

/// At x = z_k + off: g = off * sum c_j / (x - z_j) and the same with moduli; s, s1 = the sums over j != k of
/// c_j / (x - z_j) and -c_j / (x - z_j)^2; e = the sum over j != k of 1 / (x - z_j).
struct At {
    g: C64,
    abs: f64,
    s: C64,
    s1: C64,
    e: C64,
}

impl Sum {
    fn diff(&self, r: Root, j: usize) -> C64 {
        (self.z[r.k] - self.z[j]) + r.off
    }

    fn at(&self, r: Root) -> At {
        let (mut s, mut s1, mut e, mut abs) = (C64::ZERO, C64::ZERO, C64::ZERO, 0.0);
        for j in 0..self.z.len() {
            if j != r.k {
                let q = C64::ONE.div(self.diff(r, j));
                let t = self.c[j] * q;
                s = s + t;
                s1 = s1 - t * q;
                e = e + q;
                abs += t.abs();
            }
        }
        At { g: self.c[r.k] + r.off * s, abs: self.c[r.k].abs() + r.off.abs() * abs, s, s1, e }
    }

    /// The same number with its nearest node. (Seen from a node far away the nodes near the root can look alike: again
    /// from the one found, until it stays.)
    fn anchor(&self, mut r: Root) -> Root {
        for _ in 0..8 {
            let (mut k, mut near) = (r.k, r.off.abs());
            for j in 0..self.z.len() {
                let a = self.diff(r, j).abs();
                if a < near {
                    (k, near) = (j, a);
                }
            }
            if k == r.k {
                break;
            }
            r = Root { k, off: self.diff(r, k) };
        }
        r
    }

    /// a - b and a bound for the error of the difference
    fn gap(&self, a: Root, b: Root) -> (C64, f64) {
        if a.k == b.k {
            let d = a.off - b.off;
            return (d, 2.0 * U * d.abs());
        }
        let z = self.z[a.k] - self.z[b.k];
        (z + (a.off - b.off), 6.0 * U * (z.abs() + a.off.abs() + b.off.abs()))
    }

    /// The finite roots and the number of those at infinity.
    fn roots(&self, cancel: Cancel) -> Result<(Vec<Found>, usize), AaaError> {
        let m = self.z.len();
        if m < 2 {
            return Ok((Vec::new(), 0));
        }
        // centre and size of the nodes
        let mid = |g: fn(&C64) -> f64| {
            let (lo, hi) = self.z.iter().map(g).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), x| (l.min(x), h.max(x)));
            0.5 * lo + 0.5 * hi
        };
        let c0 = C64::new(mid(|z| z.re), mid(|z| z.im));
        let rho = self.z.iter().fold(0.0f64, |r, z| r.max((*z - c0).abs()));
        let t: Vec<C64> = self.z.iter().map(|z| (*z - c0).scale(1.0 / rho)).collect();

        // roots at infinity: as many as leading moments sum c_j t_j^i that vanish up to rounding
        let mut power = self.c.clone();
        let mut infinite = 0;
        // (a lower bound for each)
        let mut low = Vec::new();
        while infinite < m {
            let lead = power.iter().fold(C64::ZERO, |s, x| s + *x);
            let abs: f64 = power.iter().map(|x| x.abs()).sum();
            let lead_err = (m as f64 + 8.0 * (infinite + 1) as f64 + self.fuzz) * U * abs;
            low.push(lead.abs() - lead_err);
            if lead.abs() > lead_err || infinite == m - 1 {
                break;
            }
            infinite += 1;
            for (p, t) in power.iter_mut().zip(&t) {
                *p = *p * *t;
            }
        }
        let n = m - 1 - infinite;
        if n == 0 {
            return Ok((Vec::new(), infinite));
        }

        let mut start: Vec<C64> = Vec::new();
        for (a, b) in eigenvalues(self.pencil(&t, cancel)?, cancel)? {
            let l = if b == C64::ZERO { C64::new(1e18, 0.0) } else { a.div(b) };
            start.push(if l.finite() && l.abs() < 1e18 { l } else { C64::new(1e18, 0.0) });
        }
        start.sort_by(|a, b| a.abs().total_cmp(&b.abs()));
        let mut roots: Vec<Root> = Vec::new();
        for (i, l) in start.iter().enumerate() {
            // (equal starting values would repel each other with infinite force)
            let l = if start[..i].contains(l) { *l * C64::new(1.0 + 1e-10 * i as f64, 1e-10 * (i + 1) as f64) } else { *l };
            let x = c0 + l.scale(rho);
            roots.push(self.anchor(Root { k: 0, off: x - self.z[0] }));
        }
        // Moments can be small only because most t_j are nearly equal. To make them 0 then moves some coefficient by more
        // than rounding, and the values found are no roots: fewer are taken as 0.
        let mut q = infinite;
        while let Some(all) = self.exact(&roots[..m - 1 - q], c0, rho, q, cancel)? {
            match self.finish(all, &t, low[q], q, rho, cancel) {
                Err(AaaError::NoConvergence) if q > 0 => q /= 2,
                Err(AaaError::NoConvergence) => break,
                other => return Ok((other?, q)),
            }
        }
        roots.truncate(n);
        let low = low[infinite];
        // (points at several scales can leave these values without digits, or two of them end on one root)
        let found = match self.settle(roots, &t, low, infinite, rho, cancel) {
            Err(AaaError::NoConvergence) => self.settle(self.beside_nodes(n), &t, low, infinite, rho, cancel),
            other => other,
        };
        Ok((found?, infinite))
    }

    /// The finite roots of the sum, rounded; None if they can't be proved to be all. The coefficients are taken as exact, but
    /// for the change that makes the moments counted as 0 vanish. In f64 the sum is nothing but rounding far away from the
    /// nodes when its leading moments nearly vanish: every value there passes for a root, and a root near the nodes can be
    /// left out. With 31 digits these regions are gone.
    fn exact(&self, first: &[Root], c0: C64, rho: f64, infinite: usize, cancel: Cancel) -> Result<Option<Vec<Root>>, AaaError> {
        let n = first.len();
        // (time: the polynomials below take m infinite^2 steps)
        if self.z.len() as f64 * (infinite as f64).powi(2) > 1e8 {
            return Ok(None);
        }
        let e = exponent(rho);
        let t: Vec<Cd> = self.z.iter().map(|z| (Cd::of(*z) - Cd::of(c0)).shift(-e)).collect();
        let c = self.without_moments(&t, infinite, cancel)?;
        // sum c_j t_j^i for i = infinite and the next FAR ones
        let mut power = c.clone();
        let mut moments = Vec::new();
        for i in 0..infinite + FAR {
            cancelled(cancel)?;
            if i >= infinite {
                moments.push(power.iter().fold(Cd::ZERO, |s, x| s + *x));
            }
            power.iter_mut().zip(&t).for_each(|(p, t)| *p = *p * *t);
        }
        let size = self.c.iter().map(|c| c.abs()).sum();
        let fine = FineSum { z: &self.z, c, c0, unit: e, infinite, moments, size };
        for start in 0..3 {
            let mut p: Vec<Fine> = match start {
                0 => first.to_vec(),
                1 => self.beside_nodes(n),
                _ => self.small_roots(n),
            }
            .iter()
            .map(|r| Fine { k: r.k, off: Cd::of(r.off) })
            .collect();
            if fine.refine(self, &mut p, cancel)? && fine.apart(&p, cancel)? {
                return Ok(Some(p.iter().map(|r| Root { k: r.k, off: r.off.near() }).collect()));
            }
        }
        Ok(None)
    }

    /// The coefficients changed as little as possible, each measured by its own size, so that sum c_j t_j^i = 0 for all
    /// i < q: SPEC.md, "Infinity". These sums are 0 up to rounding before.
    fn without_moments(&self, t: &[Cd], q: usize, cancel: Cancel) -> Result<Vec<Cd>, AaaError> {
        let mut c: Vec<Cd> = self.c.iter().map(|c| Cd::of(*c)).collect();
        // polynomials of degree 0, 1, .. at the t_j, orthonormal for the weights |c_j|^2
        let square: Vec<f64> = self.c.iter().map(|c| c.abs() * c.abs()).collect();
        let dot = |a: &[Cd], b: &[Cd]| a.iter().zip(b).zip(&square).fold(C64::ZERO, |s, ((a, b), w)| s + (a.near().conj() * b.near()).scale(*w));
        let mut basis: Vec<Vec<Cd>> = Vec::new();
        for i in 0..q {
            cancelled(cancel)?;
            let mut v: Vec<Cd> = match basis.last() {
                Some(l) => l.iter().zip(t).map(|(a, t)| *a * *t).collect(),
                None => vec![Cd::of(C64::ONE); t.len()],
            };
            for b in basis.iter().chain(&basis) {
                cancelled(cancel)?;
                let h = Cd::of(-dot(b, &v));
                v.iter_mut().zip(b).for_each(|(v, b)| *v = *v + *b * h);
            }
            let size = dot(&v, &v).re.sqrt();
            if !(size > 0.0) {
                break;
            }
            v.iter_mut().for_each(|v| *v = *v * Cd::of(C64::new(1.0 / size, 0.0)));
            basis.push(v);
            debug_assert_eq!(basis.len(), i + 1);
        }
        for _ in 0..3 {
            for b in &basis {
                cancelled(cancel)?;
                let sum = c.iter().zip(b).fold(Cd::ZERO, |s, (c, b)| s + *c * *b);
                c.iter_mut().zip(b).zip(&square).for_each(|((c, b), w)| *c = *c - sum * Cd::of(b.near().conj().scale(*w)));
            }
        }
        Ok(c)
    }

    /// Starting values for nodes with small coefficients: the root of c_k / off + the rest of the sum at z_k, but no
    /// farther than half way to the next node. The n nearest to their nodes.
    fn small_roots(&self, n: usize) -> Vec<Root> {
        let m = self.z.len();
        let mut list: Vec<Root> = (0..m)
            .map(|k| {
                let (mut rest, mut near) = (C64::ZERO, f64::INFINITY);
                for j in (0..m).filter(|&j| j != k) {
                    let d = self.z[k] - self.z[j];
                    rest = rest + self.c[j].div(d);
                    near = near.min(d.abs());
                }
                let off = -self.c[k].div(rest);
                let off = if off.abs() < 0.5 * near { off } else { C64::new(0.5 * near, 0.0) };
                // (turned a little: from real values the steps would never leave the axis)
                Root { k, off: off * C64::new(1.0, 0.01 + 0.3 * k as f64 / m as f64) }
            })
            .collect();
        list.sort_by(|a, b| a.off.abs().total_cmp(&b.off.abs()));
        list.truncate(n);
        list
    }

    /// Discs for roots that need no more steps.
    fn finish(&self, mut roots: Vec<Root>, t: &[C64], lead: f64, infinite: usize, rho: f64, cancel: Cancel) -> Result<Vec<Found>, AaaError> {
        let before = roots.clone();
        if self.real {
            pairs(&self.z, &mut roots, cancel)?;
        }
        let good = self.good();
        let fits = |(r, b): (&Root, &Root)| {
            let at = self.at(*r);
            at.g.abs() <= good * at.abs && self.gap(*r, *b).0.abs() <= 1e-6 * b.off.abs()
        };
        for pair in roots.iter().zip(&before) {
            cancelled(cancel)?;
            if !fits(pair) {
                return Err(AaaError::NoConvergence);
            }
        }
        self.judge(roots, t, lead, infinite, rho, cancel)
    }

    /// The relative size of the sum at which a value counts as a root.
    fn good(&self) -> f64 {
        4.0 * (self.z.len() as f64 + 16.0) * U
    }

    /// From starting values to roots and their discs.
    fn settle(&self, mut roots: Vec<Root>, t: &[C64], lead: f64, infinite: usize, rho: f64, cancel: Cancel) -> Result<Vec<Found>, AaaError> {
        let free = vec![None; roots.len()];
        self.polish(&mut roots, &free, cancel)?;
        if self.real {
            let mirror = pairs(&self.z, &mut roots, cancel)?;
            self.polish(&mut roots, &mirror, cancel)?;
        }
        self.judge(roots, t, lead, infinite, rho, cancel)
    }

    fn judge(&self, roots: Vec<Root>, t: &[C64], lead: f64, infinite: usize, rho: f64, cancel: Cancel) -> Result<Vec<Found>, AaaError> {
        let found = self.discs(&roots, t, lead, infinite, rho, cancel)?;
        // Two values can end on the same root, from different sides, while another root is left without one. They are then
        // far nearer to each other than their discs are large, and than the next support point is. (Roots far away whose
        // place isn't determined have large discs too, but lie apart in that second sense. An infinite radius says that
        // rounding covers the distance: a multiple root, or not to be told from one.)
        let twins = |i: usize, j: usize| {
            let (d, r) = (self.gap(roots[i], roots[j]).0.abs(), found[i].radius);
            d == 0.0 || (r.is_finite() && d < 1e-9 * r && d < 1e-3 * roots[i].off.abs())
        };
        for i in 1..roots.len() {
            cancelled(cancel)?;
            if (0..i).any(|j| twins(i, j)) {
                return Err(AaaError::NoConvergence);
            }
        }
        Ok(found)
    }

    /// Other starting values, for nodes that crowd together at several scales, where the pencil's eigenvalues have no
    /// digits: one beside each node, at half the distance of the next node, in a direction without a pattern. The nodes
    /// that stand most alone go without.
    fn beside_nodes(&self, n: usize) -> Vec<Root> {
        let m = self.z.len();
        let near = |k: usize| (0..m).filter(|&j| j != k).map(|j| (self.z[k] - self.z[j]).abs()).fold(f64::INFINITY, f64::min);
        let mut by: Vec<(f64, usize)> = (0..m).map(|k| (near(k), k)).collect();
        by.sort_by(|a, b| a.0.total_cmp(&b.0));
        let turn = |k: usize| 2.0 * std::f64::consts::PI * ((k + 1) as f64 * 0.618_033_988_749_895).fract();
        by[..n].iter().map(|&(d, k)| Root { k, off: C64::new(0.5 * d * turn(k).cos(), 0.5 * d * turn(k).sin()) }).collect()
    }

    /// A - x B of order m - 1 with the finite roots (in the variable t) as eigenvalues, two at infinity taken out:
    /// sum c_j y_j = 0 and x_0 + t_j y_j = x y_j say that y is orthogonal to conj(c) and (T - x) y a multiple of
    /// (1, .., 1). With reflections H1 and H2 that take these two vectors to multiples of the first unit vector, the
    /// pencil is H1 (T - x) H2 without its first row and column.
    fn pencil(&self, t: &[C64], cancel: Cancel) -> Result<Pencil, AaaError> {
        let m = t.len();
        let reflect = |mut v: Vec<C64>| {
            let s = 1.0 / nrm2(&v);
            v.iter_mut().for_each(|x| *x = x.scale(s));
            let a = v[0].abs();
            let ph = if a > 0.0 { v[0].scale(1.0 / a) } else { C64::ONE };
            v[0] = v[0] + if ph.finite() { ph } else { C64::ONE };
            let s = 1.0 / nrm2(&v);
            v.iter_mut().for_each(|x| *x = x.scale(s));
            v
        };
        let u = reflect(vec![C64::ONE; m]);
        let v = reflect(self.c.iter().map(|c| c.conj()).collect());
        // (I - 2 u u^H) D (I - 2 v v^H) = D - 2 u (u^H D) - 2 (D v) v^H + 4 u (u^H D v) v^H
        let n = m - 1;
        let build = |d: &dyn Fn(usize) -> C64| -> Result<Vec<C64>, AaaError> {
            let mid = (0..m).fold(C64::ZERO, |s, j| s + u[j].conj() * d(j) * v[j]).scale(4.0);
            let mut a = Vec::with_capacity(n * n);
            for i in 1..m {
                cancelled(cancel)?;
                for j in 1..m {
                    let vj = v[j].conj();
                    let mut x = u[i] * (mid * vj - (u[j].conj() * d(j)).scale(2.0)) - (d(i) * v[i] * vj).scale(2.0);
                    if i == j {
                        x = x + d(i);
                    }
                    a.push(x);
                }
            }
            Ok(a)
        };
        cancelled(cancel)?;
        Ok(Pencil { n, a: build(&|j| t[j])?, b: build(&|_| C64::ONE)? })
    }

    /// Newton's method for all roots at once, each step corrected for the other roots. `mirror`: None for a root of its
    /// own, its own index for a real root, another index for a conjugate pair.
    fn polish(&self, roots: &mut [Root], mirror: &[Option<usize>], cancel: Cancel) -> Result<(), AaaError> {
        let good = self.good();
        let n = roots.len();
        // (backward error, root) best so far; how many steps without a better one
        let mut best: Vec<(f64, Root)> = roots.iter().map(|r| (f64::INFINITY, *r)).collect();
        let mut idle = vec![0u32; n];
        let mut open: Vec<usize> = (0..n).filter(|&i| mirror[i].is_none_or(|j| j >= i)).collect();
        for _ in 0..300 {
            if open.is_empty() {
                break;
            }
            let mut still = Vec::new();
            for &i in &open {
                cancelled(cancel)?;
                let r = roots[i];
                let at = self.at(r);
                let eta = if at.g == C64::ZERO { 0.0 } else { at.g.abs() / at.abs };
                if eta < best[i].0 {
                    // (a gain of less than a tenth is noise)
                    idle[i] = if eta < 0.9 * best[i].0 { 0 } else { idle[i] + 1 };
                    best[i] = (eta, r);
                } else {
                    idle[i] += 1;
                }
                if eta == 0.0 || (best[i].0 <= good && idle[i] >= 2) {
                    continue;
                }
                let mut q = at.e;
                for (j, o) in roots.iter().enumerate() {
                    if j != i {
                        let d = self.gap(r, *o).0;
                        if d != C64::ZERO {
                            q = q - C64::ONE.div(d);
                        }
                    }
                }
                // 1 / (g' / g + q), written so that g' / g can't leave the range
                let mut step = at.g.div(at.s + r.off * at.s1 + q * at.g);
                if mirror[i] == Some(i) {
                    step.im = 0.0;
                }
                if !step.finite() {
                    // (a stationary point: move a little)
                    step = r.off.scale(1e-3);
                }
                let off = r.off - step;
                if !off.finite() {
                    continue;
                }
                roots[i] = self.anchor(Root { k: r.k, off });
                if let Some(j) = mirror[i] {
                    if j != i {
                        roots[j] = Root { k: roots[i].k, off: roots[i].off.conj() };
                    }
                }
                still.push(i);
            }
            open = still;
        }
        for i in 0..n {
            if mirror[i].is_none_or(|j| j >= i) {
                if best[i].0 > good {
                    return Err(AaaError::NoConvergence);
                }
                roots[i] = best[i].1;
                if let Some(j) = mirror[i] {
                    if j != i {
                        roots[j] = Root { k: roots[i].k, off: roots[i].off.conj() };
                    }
                }
            }
        }
        Ok(())
    }

    /// Radii n |W_i|, W_i = p(x_i) / (lead * product of (x_i - x_j)), p the polynomial with the finite roots.
    fn discs(&self, roots: &[Root], t: &[C64], lead: f64, infinite: usize, rho: f64, cancel: Cancel) -> Result<Vec<Found>, AaaError> {
        let (m, n) = (t.len(), roots.len());
        let mut radius = Vec::with_capacity(n);
        for (i, r) in roots.iter().enumerate() {
            cancelled(cancel)?;
            let at = self.at(*r);
            let g = at.g.abs() + (m as f64 + 24.0 + self.fuzz) * U * at.abs + 1e-300;
            let nodes = (0..m).filter(|&j| j != r.k).map(|j| self.diff(*r, j).abs());
            let others = (0..n).filter(|&j| j != i).map(|j| {
                let (d, err) = self.gap(*r, roots[j]);
                let low = d.abs() - err;
                if low > 0.0 { 1.0 / low } else { f64::INFINITY }
            });
            let units = std::iter::repeat_n(1.0 / rho, infinite);
            let w = if lead > 0.0 { product([g, 1.0 / lead].into_iter().chain(nodes).chain(units).chain(others)) } else { f64::INFINITY };
            // (at most 3 m factors, each with a few roundings)
            radius.push(w * n as f64 * (1.0 + 1e-11f64.max(1e-14 * m as f64)));
        }
        (0..n)
            .map(|i| {
                cancelled(cancel)?;
                let apart = |j: usize| {
                    let (d, err) = self.gap(roots[i], roots[j]);
                    d.abs() - err > (radius[i] + radius[j]) * (1.0 + 1e-10)
                };
                Ok(Found { root: roots[i], radius: radius[i], isolated: radius[i].is_finite() && (0..n).all(|j| j == i || apart(j)) })
            })
            .collect()
    }
}

/// A product as mantissa and exponent: only the result can leave the range.
fn product(x: impl Iterator<Item = f64>) -> f64 {
    let (mut w, mut e) = (1.0f64, 0i64);
    for x in x {
        w *= x;
        if w != 0.0 && w.is_finite() {
            let k = exponent(w);
            w = ldexp(w, -k);
            e += k as i64;
        }
    }
    ldexp(w, e.clamp(-3000, 3000) as i32)
}

/// How many moments give the sum at a point 1e5 times as far away as the nodes: the rest is below 1e-35 of the first.
const FAR: usize = 7;

/// `Sum` with 31 digits. `moments`: sum c_j ((z_j - c0) / 2^unit)^i from i = `infinite` on, those before are 0.
struct FineSum<'a> {
    z: &'a [C64],
    c: Vec<Cd>,
    c0: C64,
    unit: i32,
    infinite: usize,
    moments: Vec<Cd>,
    size: f64,
}

struct FineAt {
    g: Cd,
    /// derivative of g
    g1: Cd,
    /// how far rounding can move g, and g1
    err: f64,
    err1: f64,
    /// the sum over j != k of 1 / (x - z_j)
    e: C64,
}

impl FineSum<'_> {
    fn diff(&self, r: Fine, j: usize) -> Cd {
        (Cd::of(self.z[r.k]) - Cd::of(self.z[j])) + r.off
    }

    fn gap(&self, a: Fine, b: Fine) -> C64 {
        ((Cd::of(self.z[a.k]) - Cd::of(self.z[b.k])) + (a.off - b.off)).near()
    }

    /// g = off sum c_j / (x - z_j) at x = z_k + off and its derivative sum c_j (z_k - z_j) / (x - z_j)^2, both times the
    /// same number. A product or quotient of two numbers with 31 digits is good to 4e-31, a sum to 4e-32.
    fn at(&self, r: Fine) -> FineAt {
        let unit = 4e-31 + 4e-32 * self.z.len() as f64;
        let x = (Cd::of(self.z[r.k]) - Cd::of(self.c0)) + r.off;
        let mut e = C64::ZERO;
        if x.near().abs() > 1e5 * ldexp(2.0, self.unit) {
            // Far away the terms cancel. With X = (x - c0) / 2^unit the sum is X^-(infinite + 1) times sum M_i X^-i, which
            // keeps its digits; g X^(infinite + 1) / off is returned.
            for j in (0..self.z.len()).filter(|&j| j != r.k) {
                e = e + C64::ONE.div(self.diff(r, j).near());
            }
            let q = x.shift(-self.unit).inverse();
            let (mut g, mut g1) = (Cd::ZERO, Cd::ZERO);
            for (i, m) in self.moments.iter().enumerate().rev() {
                g = g * q + *m;
                g1 = g1 * q + *m * Cd::of(C64::new((self.infinite + 1 + i) as f64, 0.0));
            }
            let g1 = g * r.off.inverse() - (g1 * q).shift(-self.unit);
            let err = 2.0 * unit * self.size;
            return FineAt { g, g1, err, err1: 2.0 * (self.infinite + 2) as f64 * err / r.off.near().abs(), e };
        }
        let (mut s, mut s1, mut abs) = (Cd::ZERO, Cd::ZERO, 0.0);
        for j in (0..self.z.len()).filter(|&j| j != r.k) {
            let q = self.diff(r, j).inverse();
            let t = self.c[j] * q;
            s = s + t;
            s1 = s1 + t * q * (Cd::of(self.z[r.k]) - Cd::of(self.z[j]));
            abs += t.near().abs();
            e = e + q.near();
        }
        // (|z_k - z_j| <= 2 |x - z_j|, z_k being the nearest)
        let off = r.off.near().abs();
        FineAt { g: self.c[r.k] + r.off * s, g1: s1, err: unit * (self.c[r.k].near().abs() + off * abs) + 1e-300, err1: 8.0 * unit * abs, e }
    }

    /// The steps of `polish` with 31 digits. False if they don't settle: 100 rounds, or 30 in which no value more does.
    fn refine(&self, sum: &Sum, p: &mut [Fine], cancel: Cancel) -> Result<bool, AaaError> {
        let mut open: Vec<usize> = (0..p.len()).collect();
        let mut idle = 0;
        for _ in 0..100 {
            let mut still = Vec::new();
            for &i in &open {
                cancelled(cancel)?;
                let r = p[i];
                let FineAt { g, g1, err, e: mut q, .. } = self.at(r);
                if g.near().abs() <= err {
                    continue;
                }
                for (j, o) in p.iter().enumerate() {
                    let d = self.gap(r, *o);
                    if j != i && d != C64::ZERO {
                        q = q - C64::ONE.div(d);
                    }
                }
                let low = g1 + g * Cd::of(q);
                let mut step = g * low.inverse();
                if !step.near().finite() || low.near() == C64::ZERO {
                    step = Cd::of(r.off.near().scale(1e-3));
                }
                let off = r.off - step;
                if !off.near().finite() || off.near() == C64::ZERO {
                    return Ok(false);
                }
                let k = sum.anchor(Root { k: r.k, off: off.near() }).k;
                p[i] = if k == r.k { Fine { k, off } } else { Fine { k, off: self.diff(Fine { k: r.k, off }, k) } };
                if step.near().abs() > 1e-28 * off.near().abs() {
                    still.push(i);
                }
            }
            idle = if still.len() < open.len() { 0 } else { idle + 1 };
            open = still;
            if open.is_empty() {
                return Ok(true);
            }
            if idle == 30 {
                break;
            }
        }
        Ok(false)
    }

    /// Are these values all the roots? P = the sum times the product of the x - z_j has n roots r_i and P' / P = sum
    /// 1 / (x - r_i), so one of them is no farther from x than n |P / P'|. If the n discs of these radii about the n values
    /// meet nowhere, each holds one root and there is no other. P' / P = g' / g + e.
    fn apart(&self, p: &[Fine], cancel: Cancel) -> Result<bool, AaaError> {
        let radius: Vec<f64> = p
            .iter()
            .map(|r| {
                cancelled(cancel)?;
                let at = self.at(*r);
                let g = at.g.near().abs() + at.err;
                let low = at.g1.near().abs() - at.err1 - g * at.e.abs();
                Ok(if low > 0.0 { 1.01 * p.len() as f64 * g / low } else { f64::INFINITY })
            })
            .collect::<Result<_, _>>()?;
        for i in 0..p.len() {
            cancelled(cancel)?;
            if !(radius[i].is_finite() && (0..i).all(|j| self.gap(p[i], p[j]).abs() > 1.01 * (radius[i] + radius[j]))) {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

/// For real nodes and coefficients: makes the list symmetric. A root goes with the one nearest to its conjugate if that
/// is nearer than the real axis, otherwise it is put on the axis.
fn pairs(z: &[C64], roots: &mut [Root], cancel: Cancel) -> Result<Vec<Option<usize>>, AaaError> {
    let n = roots.len();
    let mut mirror = vec![None; n];
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| roots[j].off.im.abs().total_cmp(&roots[i].off.im.abs()));
    for &i in &order {
        cancelled(cancel)?;
        if mirror[i].is_some() {
            continue;
        }
        let r = roots[i];
        let (mut to, mut near) = (i, r.off.im.abs());
        for j in 0..n {
            if j != i && mirror[j].is_none() {
                let o = roots[j];
                let d = ((z[r.k] - z[o.k]) + (r.off.conj() - o.off)).abs();
                if d < near {
                    (to, near) = (j, d);
                }
            }
        }
        mirror[i] = Some(to);
        mirror[to] = Some(i);
        if to == i {
            roots[i].off.im = 0.0;
        } else {
            roots[to] = Root { k: r.k, off: r.off.conj() };
        }
    }
    Ok(mirror)
}

impl<T: Scalar> Rational<T> {
    /// The poles of the form: the m - 1 zeros of d(x) = sum w_j / (x - z_j), with multiplicity, less those at infinity.
    /// For real r the list consists of real numbers and conjugate pairs, exactly.
    ///
    /// The list is proved complete for weights changed by rounding errors at most, except where 31 digits don't suffice for
    /// that (multiple poles; points or weights over some thirty decades and more). Then entries that are not `isolated` can
    /// be wrong and a pole can be missing, without another sign. Poles far beyond the points are often determined by rounding
    /// alone: large `radius`. Errors: `Range`, and rarely `NoConvergence`. SPEC.md, "Poles and zeros".
    ///
    /// These are the poles of the form, not of the function that was sampled: a small `radius` says nothing about that one.
    /// Where the function is small near a pole, compare `Fit::max_error` with its values there.
    pub fn poles(&self, cancel: Cancel) -> Result<Poles, AaaError> {
        let idx: Vec<usize> = (0..self.weights.len()).filter(|&j| self.weights[j] != T::default()).collect();
        let c: Vec<Wide> = idx.iter().map(|&j| Wide::of(self.weights[j].lift())).collect();
        let sum = Sum { z: idx.iter().map(|&j| self.z[j].lift()).collect(), c: level(&c)?, real: T::REAL, fuzz: 0.0 };
        let (found, at_infinity) = sum.roots(cancel)?;
        let mut list = Vec::with_capacity(found.len());
        for p in &found {
            cancelled(cancel)?;
            let r = p.root;
            // SPEC.md, "Residues": -off^2 sum w_j (f_j - f_k) / (p - z_j) / (w_k + off^2 sum w_j / (p - z_j)^2)
            // (off^2 and the products with a small weight or a small difference can lie below the range of f64)
            let value = |j: usize| Wide::of(self.values[idx[j]].lift());
            let (off, fk) = (Wide::of(r.off), value(r.k));
            let (mut a, mut b) = (Vec::new(), vec![c[r.k]]);
            for j in (0..idx.len()).filter(|&j| j != r.k) {
                let q = off.over(Wide::of(sum.diff(r, j)));
                let t = c[j].times(q);
                a.push(t.times(value(j).minus(fk)));
                b.push(t.times(q));
            }
            let mut residue = -off.times(Wide::sum(&a)).over(Wide::sum(&b)).value(self.ez);
            if T::REAL && r.off.im == 0.0 {
                residue.im = 0.0;
            }
            let (support, radius) = (idx[r.k], self.length(p.radius));
            list.push(Pole { value: self.place(support, r.off), residue, radius, isolated: p.isolated && radius.is_finite(), support, offset: Scalar::ldexp(r.off, self.ez) });
        }
        list.sort_by(|a, b| a.value.re.total_cmp(&b.value.re).then(a.value.im.total_cmp(&b.value.im)));
        Ok(Poles { list, at_infinity })
    }

    /// The zeros of the form: those of n(x) = sum w_j f_j / (x - z_j), and the support points with value 0.
    ///
    /// The list is proved complete for weights changed by rounding errors at most, except where 31 digits don't suffice for
    /// that (multiple zeros; points or weights over some thirty decades and more). Then entries that are not `isolated` can
    /// be wrong and a zero can be missing, without another sign. Zeros far beyond the points are often determined by rounding
    /// alone: large `radius`. Errors: `Range`, and rarely `NoConvergence`. SPEC.md, "Poles and zeros".
    ///
    /// These are the zeros of the form, not of the function that was sampled: a small `radius` says nothing about that one.
    /// Compare `Fit::max_error` with the values of the function near a zero: where they are not much larger, the samples
    /// don't determine it.
    pub fn zeros(&self, cancel: Cancel) -> Result<Zeros, AaaError> {
        if self.values.iter().all(|f| *f == T::default()) {
            return Ok(Zeros { list: Vec::new(), at_infinity: 0, identically_zero: true });
        }
        let idx: Vec<usize> = (0..self.values.len()).filter(|&j| self.values[j] != T::default()).collect();
        let c: Vec<Wide> = idx.iter().map(|&j| Wide::of(self.weights[j].lift()).times(Wide::of(self.values[j].lift()))).collect();
        let sum = Sum { z: idx.iter().map(|&j| self.z[j].lift()).collect(), c: level(&c)?, real: T::REAL, fuzz: 4.0 };
        let (found, at_infinity) = sum.roots(cancel)?;
        let mut list: Vec<Zero> = found
            .iter()
            .map(|p| {
                let support = idx[p.root.k];
                let radius = self.length(p.radius);
                Zero { value: self.place(support, p.root.off), radius, isolated: p.isolated && radius.is_finite(), support, offset: Scalar::ldexp(p.root.off, self.ez) }
            })
            .collect();
        for j in (0..self.values.len()).filter(|&j| self.values[j] == T::default()) {
            cancelled(cancel)?;
            let mut isolated = true;
            for (o, p) in list.iter_mut().zip(&found) {
                let d = self.z[idx[p.root.k]].lift() - self.z[j].lift();
                let err = 6.0 * U * (d.abs() + p.root.off.abs());
                if (d + p.root.off).abs() - err <= p.radius * (1.0 + 1e-10) {
                    o.isolated = false;
                    isolated = false;
                }
            }
            list.push(Zero { value: self.points[j].lift(), radius: 0.0, isolated, support: j, offset: C64::ZERO });
        }
        list.sort_by(|a, b| a.value.re.total_cmp(&b.value.re).then(a.value.im.total_cmp(&b.value.im)));
        Ok(Zeros { list, at_infinity, identically_zero: false })
    }

    fn place(&self, k: usize, off: C64) -> C64 {
        Scalar::ldexp(self.z[k].lift() + off, self.ez)
    }

    fn length(&self, r: f64) -> f64 {
        let s = ldexp(r, self.ez);
        // (scaling back below 1e-290 can round)
        if s < 1e-290 && r > 0.0 {
            s + 1e-323
        } else {
            s
        }
    }

    /// |residue| / (distance from the pole to the nearest sample): taking the pole's term residue / (x - p) out of r
    /// changes r on the samples by at most this. 0 for a residue 0.
    pub fn influence(&self, pole: &Pole, samples: &[T]) -> f64 {
        if pole.support >= self.points.len() || pole.residue == C64::ZERO {
            return if pole.residue == C64::ZERO { 0.0 } else { f64::NAN };
        }
        if !pole.residue.finite() {
            return f64::INFINITY;
        }
        let (zk, off) = (self.z[pole.support].lift(), Scalar::ldexp(pole.offset, -self.ez));
        let near = samples.iter().fold(f64::INFINITY, |m, s| m.min(((zk - s.ldexp(-self.ez).lift()) + off).abs()));
        let res = Wide::of(pole.residue);
        Wide { m: C64::new(res.m.abs(), 0.0), e: res.e }.over(Wide::of(C64::new(near, 0.0))).value(-self.ez).re
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// c_j = P(j) / prod_{k != j} (j - k), P = (x - 1/2) (x - 3/2) (x - 5/2) (x - 7/2), j = 0..4: by Lagrange's formula
    /// sum c_j / (x - j) = P / (x (x - 1) .. (x - 4)). All products are whole numbers over 16: 105, -15, 9, -15, 105 over
    /// 24, -6, 4, -6, 24.
    fn four_roots() -> Sum {
        let c = [105.0 / 384.0, 15.0 / 96.0, 9.0 / 64.0, 15.0 / 96.0, 105.0 / 384.0];
        Sum { z: (0..5).map(|j| C64::new(j as f64, 0.0)).collect(), c: c.iter().map(|c| C64::new(*c, 0.0)).collect(), real: true, fuzz: 0.0 }
    }

    /// The steps in f64 alone, which other tests reach only for data that 31 digits don't settle.
    #[test]
    fn steps_in_f64() {
        let s = four_roots();
        let t: Vec<C64> = s.z.iter().map(|z| (*z - C64::new(2.0, 0.0)).scale(0.5)).collect();
        for start in [s.beside_nodes(4), s.small_roots(4)] {
            // (the c_j add up to 1; rho = 2)
            let found = s.settle(start, &t, 1.0 - 1e-15, 0, 2.0, &|| false).unwrap();
            let mut x: Vec<f64> = found.iter().map(|f| s.z[f.root.k].re + f.root.off.re).collect();
            x.sort_by(f64::total_cmp);
            assert!(found.iter().all(|f| f.root.off.im == 0.0 && f.isolated && f.radius < 1e-12));
            assert!(x.iter().zip([0.5, 1.5, 2.5, 3.5]).all(|(x, y)| (x - y).abs() < 1e-14), "{x:?}");
        }
    }

    /// Two values on one root are no list; values nearer to each other than their discs reach, but apart, are one.
    #[test]
    fn two_values_on_one_root() {
        let s = four_roots();
        let t: Vec<C64> = s.z.iter().map(|z| (*z - C64::new(2.0, 0.0)).scale(0.5)).collect();
        let at = |x: [f64; 4]| x.iter().map(|x| s.anchor(Root { k: 0, off: C64::new(*x, 0.0) })).collect::<Vec<Root>>();
        assert!(s.judge(at([0.5, 1.5, 2.5, 3.5]), &t, 1.0, 0, 2.0, &never).is_ok());
        assert_eq!(s.judge(at([0.5, 0.5, 2.5, 3.5]), &t, 1.0, 0, 2.0, &never).err(), Some(AaaError::NoConvergence));
        // (a leading coefficient of 1e-30 makes all discs large)
        assert!(s.judge(at([0.5, 1.5, 2.5, 3.5]), &t, 1e-30, 0, 2.0, &never).is_ok_and(|f| f.iter().all(|f| f.radius.is_finite() && f.radius > 1e12 && !f.isolated)));
        assert_eq!(s.judge(at([0.25, 0.25 + 1e-7, 2.5, 3.5]), &t, 1e-30, 0, 2.0, &never).err(), Some(AaaError::NoConvergence));
    }

    /// Seen from the node 1, the nodes 1e-17 and 3e-17 are both 2^-53 away from x = 2^-53; seen from the first of them the
    /// second is nearer.
    #[test]
    fn the_nearest_node_is_looked_for_again() {
        let s = Sum { z: [1.0, 1e-17, 3e-17].iter().map(|z| C64::new(*z, 0.0)).collect(), c: vec![C64::ONE; 3], real: true, fuzz: 0.0 };
        let r = s.anchor(Root { k: 0, off: C64::new(U - 1.0, 0.0) });
        assert!(r.k == 2 && (r.off.re - (U - 3e-17)).abs() < 1.1e-17 && r.off.im == 0.0, "{r:?}");
    }

    /// Coefficients whose first two moments are near 1e-17, made 0 to 30 digits by a change at rounding level.
    #[test]
    fn moments_made_zero() {
        let mut s = four_roots();
        // (1, -4, 6, -4, 1) / 8: the fourth difference, all moments up to the third are 0
        s.c = [1.0 + 8e-17 * 2.0, -4.0, 6.0, -4.0, 1.0].iter().map(|c| C64::new(c / 8.0, 0.0)).collect();
        s.c[1].re += 1.1e-16;
        let t: Vec<Cd> = s.z.iter().map(|z| Cd::of(z.scale(0.5))).collect();
        let sum = |c: &[Cd], i: usize| c.iter().zip(&t).fold(Cd::ZERO, |s, (c, t)| s + (0..i).fold(*c, |p, _| p * *t)).near().abs();
        let before: Vec<Cd> = s.c.iter().map(|c| Cd::of(*c)).collect();
        assert!(sum(&before, 0) > 1e-17 && sum(&before, 1) > 1e-17);
        let c = s.without_moments(&t, 2, &|| false).unwrap();
        assert!(sum(&c, 0) < 1e-29 && sum(&c, 1) < 1e-29, "{:e} {:e}", sum(&c, 0), sum(&c, 1));
        assert!(c.iter().zip(&before).all(|(a, b)| (*a - *b).near().abs() < 1e-15 * b.near().abs()));
        // the exact roots of what is left: sum c_j / (x - z_j) has degree 5 - 1 - 2
        assert_eq!(s.exact(&s.beside_nodes(2), C64::new(2.0, 0.0), 2.0, 2, &|| false).unwrap().map(|r| r.len()), Some(2));
    }

    /// P' / P = sum 1 / (x - r) over the four roots, near the nodes and so far away that the moments are used; and the
    /// proof: right for the four roots, refused for one of them twice and for a value that is no root.
    #[test]
    fn the_proof() {
        let s = four_roots();
        let c: Vec<Cd> = s.c.iter().map(|c| Cd::of(*c)).collect();
        // sum c_j j^i / 2^i: P = x^4 - 8 x^3 + .. over x^5 - 10 x^4 + .. is 1 / x + 2 / x^2 + ..
        let moments: Vec<Cd> = (0..FAR).map(|i| c.iter().enumerate().fold(Cd::ZERO, |s, (j, c)| s + *c * Cd::of(C64::new((j as f64 / 2.0).powi(i as i32), 0.0)))).collect();
        assert!((moments[0].near().re - 1.0).abs() < 1e-15 && (moments[1].near().re - 1.0).abs() < 1e-15);
        let f = FineSum { z: &s.z, c, c0: C64::ZERO, unit: 1, infinite: 0, moments, size: 1.0 };
        let at = |x: f64| Fine { k: 0, off: Cd::of(C64::new(x, 0.0)) };
        for x in [0.3, -7.0, 1e7, -1e12] {
            let a = f.at(at(x));
            let want: f64 = [0.5, 1.5, 2.5, 3.5].iter().map(|r| 1.0 / (x - r)).sum();
            assert!((a.g1.near().div(a.g.near()) + a.e - C64::new(want, 0.0)).abs() < 1e-12 * want.abs(), "{x}");
        }
        assert!(f.apart(&[at(0.5), at(1.5), at(2.5), at(3.5)], &never).unwrap());
        assert!(!f.apart(&[at(0.5), at(1.5), at(2.5), at(0.5 + 1e-14)], &never).unwrap());
        assert!(!f.apart(&[at(0.5), at(1.5), at(2.5), at(3.0)], &never).unwrap());
    }
}
