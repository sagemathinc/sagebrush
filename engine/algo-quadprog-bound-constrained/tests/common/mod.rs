#![allow(dead_code)]
use box_check::{Convex, Data, Numbers, Refused, Stated};
use qp_box::*;

pub const INF: f64 = f64::INFINITY;

/// A linear congruential generator modulo 2^64.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    pub fn below(&mut self, k: u64) -> u64 {
        self.next() % k
    }
    /// Whole, between -k and k.
    pub fn int(&mut self, k: i64) -> i64 {
        self.below(2 * k as u64 + 1) as i64 - k
    }
    pub fn unit(&mut self) -> f64 {
        self.next() as f64 / (1u64 << 31) as f64
    }
}

pub fn csc(h: &[Vec<(usize, f64)>], upper: bool) -> Csc {
    let mut c = Csc { nrows: h.len(), ncols: h.len(), colptr: vec![0], ..Default::default() };
    for (j, col) in h.iter().enumerate() {
        for &(i, v) in col.iter().filter(|e| !upper || e.0 <= j) {
            c.rowind.push(i);
            c.values.push(v);
        }
        c.colptr.push(c.rowind.len());
    }
    c
}

pub fn dense(h: &[&[f64]], g: &[f64], l: &[f64], u: &[f64]) -> Data {
    let h = h.iter().map(|r| r.iter().copied().enumerate().filter(|e| e.1 != 0.0).collect()).collect();
    Data { h, g: g.to_vec(), l: l.to_vec(), u: u.to_vec() }
}

pub fn diagonal(h: &[f64], g: &[f64], l: &[f64], u: &[f64]) -> Data {
    Data { h: h.iter().enumerate().map(|(j, v)| if *v == 0.0 { vec![] } else { vec![(j, *v)] }).collect(), g: g.to_vec(), l: l.to_vec(), u: u.to_vec() }
}

/// Everything the solution states, by the independent check.
pub fn judge(d: &Data, x0: Option<&[f64]>, o: &Options, s: &Solution) -> Result<Option<Numbers>, Refused> {
    d.check()?;
    if s.x.len() != d.g.len() {
        return Err(Refused::Malformed);
    }
    if let Some(j) = (0..s.x.len()).find(|&j| !(d.l[j] <= s.x[j] && s.x[j] <= d.u[j])) {
        return Err(Refused::Outside(j));
    }
    if let Convexity::Negative { v, value } = &s.convexity {
        d.negative(v, *value)?;
    }
    if matches!(s.status, Status::NotFinite | Status::Cancelled) {
        assert!(s.ray.is_none());
        if s.projected_gradient.is_empty() {
            assert!(s.gap.is_nan() && s.objective.is_nan() && s.pg_norm.is_nan());
            return Ok(None);
        }
    }
    let convex = match s.convexity {
        Convexity::Proved | Convexity::Promised if s.gap_promised => {
            if s.convexity == Convexity::Proved {
                d.numbers(&s.x, Convex::Dominant)?;
            }
            let least = (0..d.g.len()).map(|j| d.h[j].iter().filter(|e| e.0 == j).map(|e| e.1).sum::<f64>()).fold(INF, f64::min).max(0.0);
            Convex::Assumed(o.curvature.unwrap().min(least))
        }
        Convexity::Proved => Convex::Dominant,
        // the promise gave nothing: the gap is infinite
        Convexity::Promised => Convex::Assumed(0.0),
        _ => Convex::Unknown,
    };
    assert_eq!(s.ray.is_some(), matches!(s.status, Status::Unbounded | Status::NearlyUnbounded));
    if let Some(r) = &s.ray {
        assert_eq!(r.defect == 0.0, s.status == Status::Unbounded);
        d.ray(&s.x, &r.d, r.curvature, r.slope, r.defect)?;
    }
    assert!(!s.gap_promised || o.curvature.is_some());
    let t = Stated {
        tol: o.tol,
        objective: s.objective,
        start_objective: s.start_objective,
        projected_gradient: s.projected_gradient.clone(),
        pg_norm: s.pg_norm,
        start_pg_norm: s.start_pg_norm,
        reference: s.reference,
        scaled_pg_norm: s.scaled_pg_norm,
        scaled_reference: s.scaled_reference,
        gap: s.gap,
    };
    let n = match s.status {
        Status::Optimal => {
            assert!(convex != Convex::Unknown);
            d.optimal(&s.x, x0, convex, &t, o.tol, o.tol_abs, o.gap_rel, o.gap_abs)?
        }
        Status::Converged => d.converged(&s.x, x0, convex, &t, o.tol, o.tol_abs)?,
        Status::KktPoint => {
            assert!(matches!(s.convexity, Convexity::Negative { .. }));
            d.converged(&s.x, x0, convex, &t, o.tol, o.tol_abs)?
        }
        _ => d.point(&s.x, x0, convex, &t)?,
    };
    assert!(s.objective <= s.start_objective);
    Ok(Some(n))
}

/// Solves with H as a sparse matrix and has everything checked.
pub fn solved(d: &Data, x0: Option<&[f64]>, o: &Options) -> Solution {
    let h = csc(&d.h, true);
    let s = solve(&Problem { h: Hessian::Sparse(&h), g: &d.g, l: &d.l, u: &d.u, x0 }, o).unwrap();
    if let Err(e) = judge(d, x0, o, &s) {
        panic!("{e:?}\n{s:?}\n{d:?}");
    }
    assert!(s.products <= o.max_products + 20, "{} products, {} allowed", s.products, o.max_products);
    s
}

/// The five point formula on an m x m grid, scaled to the diagonal 4.
pub fn grid(m: usize) -> Vec<Vec<(usize, f64)>> {
    (0..m * m)
        .map(|j| {
            let (a, b) = (j / m, j % m);
            let mut c = vec![(j, 4.0)];
            if a > 0 { c.push((j - m, -1.0)) }
            if b > 0 { c.push((j - 1, -1.0)) }
            if a + 1 < m { c.push((j + m, -1.0)) }
            if b + 1 < m { c.push((j + 1, -1.0)) }
            c
        })
        .collect()
}

/// Elastic-plastic torsion: -Laplace v = c, |v| <= distance to the boundary of the unit square.
pub fn torsion(m: usize, c: f64) -> Data {
    let s = 1.0 / (m + 1) as f64;
    let at = |k: usize| (k + 1) as f64 * s;
    let u: Vec<f64> = (0..m * m).map(|j| { let (a, b) = (at(j / m), at(j % m)); a.min(b).min(1.0 - a).min(1.0 - b) }).collect();
    Data { h: grid(m), g: vec![-c * s * s; m * m], l: u.iter().map(|v| -v).collect(), u }
}

/// A membrane over an obstacle: -Laplace v = -1 where it is free, v >= (sin 9a sin 9b)^3, v <= 2000.
pub fn obstacle(m: usize) -> Data {
    let s = 1.0 / (m + 1) as f64;
    let at = |k: usize| (k + 1) as f64 * s;
    let l: Vec<f64> = (0..m * m).map(|j| ((9.0 * at(j / m)).sin() * (9.0 * at(j % m)).sin()).powi(3)).collect();
    Data { h: grid(m), g: vec![s * s; m * m], l, u: vec![2000.0; m * m] }
}

/// A journal bearing: -div(w grad v) = -0.1 sin a, w = (1 + 0.1 cos a)^3, v >= 0 on (0, 2 pi) x (0, 20), finite differences.
pub fn bearing(m: usize) -> Data {
    let (ha, hb) = (std::f64::consts::TAU / (m + 1) as f64, 20.0 / (m + 1) as f64);
    let w = |a: f64| (1.0 + 0.1 * a.cos()).powi(3);
    let n = m * m;
    let mut h = vec![Vec::new(); n];
    for (j, col) in h.iter_mut().enumerate() {
        let (i, k) = (j / m, j % m);
        let a = (i + 1) as f64 * ha;
        let (west, east, side) = (w((i as f64 + 0.5) * ha) * hb / ha, w((i as f64 + 1.5) * ha) * hb / ha, w(a) * ha / hb);
        col.push((j, west + east + 2.0 * side));
        if i > 0 { col.push((j - m, -west)) }
        if i + 1 < m { col.push((j + m, -east)) }
        if k > 0 { col.push((j - 1, -side)) }
        if k + 1 < m { col.push((j + 1, -side)) }
    }
    let g = (0..n).map(|j| 0.1 * ((j / m + 1) as f64 * ha).sin() * ha * hb).collect();
    Data { h, g, l: vec![0.0; n], u: vec![INF; n] }
}
