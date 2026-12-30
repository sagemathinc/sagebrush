//! Independent check of the answers to
//!
//!   minimise (1/2) x'Hx + g'x   subject to   l <= x <= u
//!
//! on the original data. Shares no code with the solver: every sum of products that decides something is formed exactly in integers
//! (`fixed::Fixed`) and rounded once. What is accepted, and why it proves something: SPEC.md.

pub mod exact;
pub mod fixed;
use fixed::Fixed;

const INF: f64 = f64::INFINITY;

/// H by columns, all entries of both triangles.
#[derive(Clone, Debug, Default)]
pub struct Data {
    pub h: Vec<Vec<(usize, f64)>>,
    pub g: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Refused {
    /// Lengths, an index, or an entry that is there twice.
    Malformed,
    NotSymmetric(usize, usize),
    /// x_j is outside its bounds.
    Outside(usize),
    /// The projected gradient and what is allowed.
    Gradient(f64, f64),
    /// q is above its value at the projected start.
    Above(f64, f64),
    /// The gap and what is allowed.
    Gap(f64, f64),
    /// H is not diagonally dominant: this column.
    NotDominant(usize),
    /// The vector proves nothing.
    NoProof(f64),
    /// d_j points to a finite bound.
    Direction(usize),
    /// A number that the answer states, and what it is.
    Stated(&'static str, f64, f64),
}

/// In what sense q is convex.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Convex {
    /// H - diag(margins) is diagonally dominant: checked.
    Dominant,
    /// H - c I is positive semidefinite by assumption.
    Assumed(f64),
    Unknown,
}

/// The numbers of a point, computed again.
#[derive(Clone, Debug)]
pub struct Numbers {
    pub pg: Vec<f64>,
    /// |g_j| + sum_i |h_ij x_i|: what rounding in r_j is relative to.
    pub sizes: Vec<f64>,
    pub pg_norm: f64,
    /// What it is compared with if the floor of SPEC.md is 0.
    pub reference: f64,
    /// The same two in units in which h_jj = 1 (the largest |h_ij| = 1 if h_jj <= 0).
    pub scaled: (f64, f64),
    /// |b| and |Hx|, plain and in those units: of all variables with l < u, and of the problem left when the held ones are substituted,
    /// Hx without them.
    pub parts: [[(f64, f64); 2]; 2],
    /// The norm of `sizes` over the variables that are not held, or whose multiplier is only rounding, in both units.
    pub rounding: [f64; 2],
    /// All variables are held.
    pub none_left: bool,
    /// `sizes` in those units.
    pub scaled_sizes: f64,
    pub objective: f64,
    /// The exact maximum of the concave function in SPEC.md, and the sum of the simple bounds of SPEC.md with the
    /// rounding of a solver in every r_j and c_j: at most twice as much.
    pub gap: f64,
    pub gap_most: f64,
    /// |x'Hx| / 2 + sum |g_j x_j|
    pub size: f64,
    /// The same with all products x_i h_ij x_j by their size: what rounding is relative to.
    pub terms: f64,
}

fn close(a: f64, b: f64, rel: f64) -> bool {
    a == b || a.is_finite() && b.is_finite() && (a - b).abs() <= rel * a.abs().max(b.abs()) + 1e-300
}

/// A sum of sizes that overflowed, as the largest f64: not above the true one, so that a small multiple of it allows no more than it may.
fn capped(v: f64) -> f64 {
    if v == INF { f64::MAX } else { v }
}

fn norm(v: &[f64]) -> f64 {
    let big = v.iter().fold(0.0, |a: f64, t| a.max(t.abs()));
    if big == 0.0 || big == INF {
        return big;
    }
    big * v.iter().map(|t| (t / big) * (t / big)).sum::<f64>().sqrt()
}

/// The smaller size of the two problems; a linear term of 0 counts as `floor`, and the second is not less than `rounding`.
fn size_of(parts: &[(f64, f64); 2], floor: f64, rounding: f64, none_left: bool) -> f64 {
    let one = |p: (f64, f64)| p.0.max(p.1).max(if p.0 == 0.0 { floor } else { 0.0 });
    capped(one(parts[0]).min(if none_left { 0.0 } else { one(parts[1]) }.max(rounding)))
}

impl Data {
    /// Call this first: the other functions index by the lengths that it tests, and panic on data that it refuses.
    pub fn check(&self) -> Result<(), Refused> {
        let n = self.g.len();
        if self.h.len() != n || self.l.len() != n || self.u.len() != n || self.h.iter().flatten().any(|e| e.0 >= n) {
            return Err(Refused::Malformed);
        }
        for (j, col) in self.h.iter().enumerate() {
            for (k, &(i, v)) in col.iter().enumerate() {
                if col[..k].iter().any(|e| e.0 == i) {
                    return Err(Refused::Malformed);
                }
                if !self.h[i].iter().any(|e| e.0 == j && e.1 == v) {
                    return Err(Refused::NotSymmetric(i, j));
                }
            }
        }
        Ok(())
    }

    /// 2 q(x) as an exact sum, plus `sign` times the same at another point.
    fn twice(&self, x: &[f64], sign: f64, s: &mut Fixed) {
        for (j, col) in self.h.iter().enumerate() {
            col.iter().for_each(|&(i, a)| s.product(&[a, x[i], sign * x[j]]));
            s.product(&[2.0 * sign, self.g[j], x[j]]);
        }
    }

    pub fn objective(&self, x: &[f64]) -> f64 {
        let mut s = Fixed::default();
        self.twice(x, 1.0, &mut s);
        0.5 * s.value()
    }

    fn margin(&self, j: usize) -> f64 {
        let mut s = Fixed::default();
        self.h[j].iter().for_each(|&(i, a)| s.add(if i == j { a } else { -a.abs() }));
        s.value()
    }

    pub fn numbers(&self, x: &[f64], convex: Convex) -> Result<Numbers, Refused> {
        let n = self.g.len();
        if x.len() != n {
            return Err(Refused::Malformed);
        }
        let (mut pg, mut hx) = (Vec::new(), Vec::new());
        let (mut gap, mut gap_most) = (0.0, 0.0);
        let (mut stays, mut clearly) = (Vec::new(), Vec::new());
        let sizes: Vec<f64> = self.h.iter().zip(&self.g).map(|(c, g)| g.abs() + c.iter().map(|&(i, a)| (a * x.get(i).unwrap_or(&0.0)).abs()).sum::<f64>()).map(capped).collect();
        for j in 0..n {
            let (l, u, v) = (self.l[j], self.u[j], x[j]);
            if !(l <= v && v <= u && v.is_finite()) {
                return Err(Refused::Outside(j));
            }
            let mut s = Fixed::default();
            self.h[j].iter().for_each(|&(i, a)| s.product(&[a, x[i]]));
            hx.push(if l < u { s.value() } else { 0.0 });
            s.add(self.g[j]);
            let r = s.value();
            let held = l == u || (v == l && r >= 0.0) || (v == u && r <= 0.0);
            pg.push(if held { 0.0 } else { r });
            let clear = 1e-15 * sizes[j];
            stays.push(l == u || (v == l && r >= -clear) || (v == u && r <= clear));
            clearly.push(l == u || (v == l && r > clear) || (v == u && r < -clear));
            let c = match convex {
                Convex::Dominant => {
                    let m = self.margin(j);
                    if !(m >= 0.0) {
                        return Err(Refused::NotDominant(j));
                    }
                    m
                }
                Convex::Assumed(c) => c,
                Convex::Unknown => 0.0,
            };
            let most = |r: f64, c: f64| {
                let end = if r > 0.0 { v - l } else { v - u };
                if r == 0.0 || end == 0.0 { 0.0 } else if c > 0.0 { (r / c * (0.5 * r)).min((r * end).abs()) } else { (r * end).abs() }
            };
            let (blur, below) = (1e-26 * sizes[j], (c * (1.0 - 1e-14) - 1e-26 * self.h[j].iter().map(|e| e.1.abs()).sum::<f64>()).max(0.0));
            gap_most += f64::max(most(r + blur, below), most(r - blur, below)) * (1.0 + 1e-6) + 1e-300;
            // the exact maximum of r t - c t^2 / 2 for t = v - w between v - u and v - l
            let (lo, hi) = (v - u, v - l);
            if r != 0.0 {
                let best = if c > 0.0 { (r / c).clamp(lo, hi) } else if r > 0.0 { hi } else { lo };
                gap += if best == 0.0 { 0.0 } else if best.is_infinite() { INF } else { best * (r - 0.5 * c * best) };
            }
        }
        // the linear term after the fixed variables are substituted
        let linear = |j: usize, gone: &dyn Fn(usize) -> bool| {
            let mut s = Fixed::default();
            s.add(self.g[j]);
            self.h[j].iter().filter(|e| gone(e.0)).for_each(|&(i, a)| s.product(&[a, x[i]]));
            s.value()
        };
        let only = |gone: &dyn Fn(usize) -> bool, hx: &dyn Fn(usize) -> f64| -> [Vec<f64>; 2] {
            [(0..n).map(|j| if gone(j) { 0.0 } else { linear(j, gone) }).collect(), (0..n).map(|j| if gone(j) { 0.0 } else { hx(j) }).collect()]
        };
        // the product of the problem that is left: without the load of the variables that are held
        let inner = |j: usize| {
            let mut s = Fixed::default();
            self.h[j].iter().filter(|e| !stays[e.0]).for_each(|&(i, a)| s.product(&[a, x[i]]));
            s.value()
        };
        let views = [only(&|j| self.l[j] == self.u[j], &|j| hx[j]), only(&|j| stays[j], &inner)];
        let unit = |v: &[f64]| {
            let d = |j: usize| {
                let own = self.h[j].iter().find(|e| e.0 == j).map_or(0.0, |e| e.1);
                if own > 0.0 { own } else { self.h[j].iter().fold(0.0, |a: f64, e| a.max(e.1.abs())) }
            };
            norm(&(0..n).map(|j| if d(j) > 0.0 { v[j] / d(j).sqrt() } else { 0.0 }).collect::<Vec<_>>())
        };
        let parts = [views.each_ref().map(|v| (norm(&v[0]), norm(&v[1]))), views.each_ref().map(|v| (unit(&v[0]), unit(&v[1])))];
        let none_left = stays.iter().all(|s| *s);
        let loose: Vec<f64> = (0..n).map(|j| if clearly[j] { 0.0 } else { sizes[j] }).collect();
        let mut quad = Fixed::default();
        for (j, col) in self.h.iter().enumerate() {
            col.iter().for_each(|&(i, a)| quad.product(&[a, x[i], x[j]]));
        }
        let linear_size = self.g.iter().zip(x).map(|(a, b)| (a * b).abs()).sum::<f64>();
        let all: f64 = self.h.iter().zip(x).map(|(c, t)| c.iter().map(|&(i, a)| (a * x[i] * t).abs()).sum::<f64>()).sum();
        let size = capped(0.5 * quad.value().abs() + linear_size);
        Ok(Numbers {
            scaled: (unit(&pg), size_of(&parts[1], 0.0, 0.0, none_left)),
            scaled_sizes: capped(unit(&sizes)),
            rounding: [capped(norm(&loose)), capped(unit(&loose))],
            none_left,
            pg_norm: norm(&pg),
            pg,
            sizes,
            reference: size_of(&parts[0], 0.0, 0.0, none_left),
            parts,
            objective: self.objective(x),
            gap: if convex == Convex::Unknown { INF } else { gap },
            gap_most: if convex == Convex::Unknown { INF } else { gap_most },
            size,
            terms: capped(0.5 * all + linear_size),
        })
    }

    /// The point itself: inside the box, not above the projected start, and every stated number right. `gap` and `pg_norm` are bounds: they
    /// may not be too small, and not much too large.
    pub fn point(&self, x: &[f64], x0: Option<&[f64]>, convex: Convex, stated: &Stated) -> Result<Numbers, Refused> {
        let mut t = self.numbers(x, convex)?;
        if x0.is_some_and(|v| v.len() != x.len()) {
            return Err(Refused::Malformed);
        }
        let start: Vec<f64> = (0..x.len()).map(|j| x0.map_or(0.0, |v| v[j]).max(self.l[j]).min(self.u[j])).collect();
        let first = self.numbers(&start, Convex::Unknown)?;
        t.reference = size_of(&t.parts[0], 1e-16 * capped(first.pg_norm), 1e-15 * t.rounding[0] / stated.tol.max(f64::MIN_POSITIVE), t.none_left);
        t.scaled.1 = size_of(&t.parts[1], 1e-16 * capped(first.scaled.0), 1e-15 * t.rounding[1] / stated.tol.max(f64::MIN_POSITIVE), t.none_left);
        let differ = |name, a: f64, b: f64, rel| if close(a, b, rel) { Ok(()) } else { Err(Refused::Stated(name, a, b)) };
        // 1e-26: the arithmetic of the solver has twice the working precision
        for (name, a, b) in [("objective", stated.objective, &t), ("start_objective", stated.start_objective, &first)] {
            if !((a - b.objective).abs() <= 1e-15 * b.objective.abs() + 1e-26 * b.terms) {
                return Err(Refused::Stated(name, a, b.objective));
            }
        }
        differ("reference", stated.reference, t.reference, 1e-9)?;
        differ("scaled_reference", stated.scaled_reference, t.scaled.1, 1e-9)?;
        for (name, a, b, size) in [
            ("pg_norm", stated.pg_norm, t.pg_norm, capped(norm(&t.sizes))),
            ("scaled_pg_norm", stated.scaled_pg_norm, t.scaled.0, t.scaled_sizes),
            ("start_pg_norm", stated.start_pg_norm, first.pg_norm, capped(norm(&first.sizes))),
        ] {
            if !(a >= b * (1.0 - 1e-12) && a <= b * (1.0 + 1e-6) + 1e-26 * size + 1e-300) {
                return Err(Refused::Stated(name, a, b));
            }
        }
        if stated.projected_gradient.len() != t.pg.len() {
            return Err(Refused::Malformed);
        }
        for ((a, b), size) in stated.projected_gradient.iter().zip(&t.pg).zip(&t.sizes) {
            if !((a - b).abs() <= 1e-15 * b.abs() + 1e-26 * size) {
                return Err(Refused::Stated("projected_gradient", *a, *b));
            }
        }
        if !(stated.gap >= t.gap * (1.0 - 1e-12) && stated.gap <= t.gap_most) {
            return Err(Refused::Stated("gap", stated.gap, t.gap));
        }
        // q(x) - q(start), one sum; one unit in the last place is the rounding of the two values
        let mut s = Fixed::default();
        self.twice(x, 1.0, &mut s);
        self.twice(&start, -1.0, &mut s);
        if !(0.5 * s.value() <= f64::EPSILON * t.objective.abs() + 1e-26 * t.terms + 1e-300) {
            return Err(Refused::Above(t.objective, self.objective(&start)));
        }
        Ok(t)
    }

    /// `point`, and the test of the projected gradient: Converged, KktPoint.
    pub fn converged(&self, x: &[f64], x0: Option<&[f64]>, convex: Convex, stated: &Stated, tol: f64, tol_abs: f64) -> Result<Numbers, Refused> {
        if stated.tol != tol {
            return Err(Refused::Malformed);
        }
        let t = self.point(x, x0, convex, stated)?;
        let up = 1.0 + 1e-9;
        if t.pg_norm < INF && t.pg_norm <= tol_abs * up {
            return Ok(t);
        }
        for (v, r) in [(t.pg_norm, t.reference), t.scaled] {
            if !(v < INF && v <= tol * r * up) {
                return Err(Refused::Gradient(v, tol * r));
            }
        }
        Ok(t)
    }

    /// `converged`, and the gap: no point of the box has a value below objective - gap.
    #[allow(clippy::too_many_arguments)]
    pub fn optimal(&self, x: &[f64], x0: Option<&[f64]>, convex: Convex, stated: &Stated, tol: f64, tol_abs: f64, gap_rel: f64, gap_abs: f64) -> Result<Numbers, Refused> {
        let t = self.converged(x, x0, convex, stated, tol, tol_abs)?;
        let allowed = (gap_rel * t.size + gap_abs) * (1.0 + 1e-9);
        if !(stated.gap < INF && t.gap < INF && stated.gap <= allowed && t.gap <= allowed) {
            return Err(Refused::Gap(t.gap, allowed));
        }
        Ok(t)
    }

    fn quad(&self, d: &[f64]) -> f64 {
        let mut s = Fixed::default();
        for (j, col) in self.h.iter().enumerate() {
            col.iter().for_each(|&(i, a)| s.product(&[a, d[i], d[j]]));
        }
        s.value()
    }

    /// q falls without end from x along d. A defect above 0 is accepted up to 1e-14 with a slope below -1e-8 of its terms: a proof for a
    /// matrix that near only.
    pub fn ray(&self, x: &[f64], d: &[f64], curvature: f64, slope: f64, defect: f64) -> Result<(), Refused> {
        if d.len() != self.g.len() || x.len() != d.len() || d.iter().any(|t| !t.is_finite()) {
            return Err(Refused::Malformed);
        }
        if let Some(j) = (0..x.len()).find(|&j| !(self.l[j] <= x[j] && x[j] <= self.u[j] && x[j].is_finite())) {
            return Err(Refused::Outside(j));
        }
        for (j, &t) in d.iter().enumerate() {
            if (t > 0.0 && self.u[j] < INF) || (t < 0.0 && self.l[j] > -INF) {
                return Err(Refused::Direction(j));
            }
        }
        let mut s = Fixed::default();
        let (mut terms, mut quad_terms) = (0.0, 0.0);
        for (j, col) in self.h.iter().enumerate() {
            s.product(&[self.g[j], d[j]]);
            terms += (self.g[j] * d[j]).abs();
            for &(i, a) in col {
                s.product(&[a, x[i], d[j]]);
                terms += (a * x[i] * d[j]).abs();
                quad_terms += (a * d[i] * d[j]).abs();
            }
        }
        let (g, k) = (s.value(), self.quad(d));
        (terms, quad_terms) = (capped(terms), capped(quad_terms));
        if !((curvature - k).abs() <= 1e-15 * k.abs() + 1e-26 * quad_terms) {
            return Err(Refused::Stated("curvature", curvature, k));
        }
        if !((slope - g).abs() <= 1e-15 * g.abs() + 1e-26 * terms) {
            return Err(Refused::Stated("slope", slope, g));
        }
        if defect == 0.0 {
            return if k < 0.0 || (g < 0.0 && k == 0.0) { Ok(()) } else { Err(Refused::NoProof(k)) };
        }
        if !(k.abs() <= defect * quad_terms * (1.0 + 1e-12) && defect <= 1.1e-14 && g < -1e-8 * (1.0 - 1e-9) * terms) {
            return Err(Refused::NoProof(k));
        }
        Ok(())
    }

    /// v'Hv = value < 0.
    pub fn negative(&self, v: &[f64], value: f64) -> Result<(), Refused> {
        if v.len() != self.g.len() {
            return Err(Refused::Malformed);
        }
        let k = self.quad(v);
        if !(k < 0.0) {
            return Err(Refused::NoProof(k));
        }
        if close(value, k, 1e-9) { Ok(()) } else { Err(Refused::Stated("v'Hv", value, k)) }
    }

    /// Projected SOR: a second method for positive definite H. Returns x and the last largest change.
    pub fn sor(&self, omega: f64, sweeps: usize, tol: f64) -> (Vec<f64>, f64) {
        let n = self.g.len();
        let diag: Vec<f64> = (0..n).map(|j| self.h[j].iter().filter(|e| e.0 == j).map(|e| e.1).sum()).collect();
        let mut x: Vec<f64> = (0..n).map(|j| 0f64.max(self.l[j]).min(self.u[j])).collect();
        let mut change = INF;
        for _ in 0..sweeps {
            change = 0.0;
            for j in 0..n {
                let r: f64 = self.g[j] + self.h[j].iter().map(|&(i, a)| a * x[i]).sum::<f64>();
                let v = (x[j] - omega * r / diag[j]).max(self.l[j]).min(self.u[j]);
                change = f64::max(change, (v - x[j]).abs());
                x[j] = v;
            }
            if change <= tol {
                break;
            }
        }
        (x, change)
    }
}

/// What an answer says about its point and the projected start.
#[derive(Clone, Debug)]
pub struct Stated {
    /// The tolerance that was asked: the reference depends on it.
    pub tol: f64,
    pub objective: f64,
    pub start_objective: f64,
    pub projected_gradient: Vec<f64>,
    pub pg_norm: f64,
    pub start_pg_norm: f64,
    pub reference: f64,
    pub scaled_pg_norm: f64,
    pub scaled_reference: f64,
    pub gap: f64,
}

#[cfg(test)]
mod tests;
