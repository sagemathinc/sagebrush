#![allow(dead_code)]
use goldfarb_idnani::*;
pub use qp_check::Qp;

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        // SplitMix64 (Steele, Lea, Flood, OOPSLA 2014)
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    pub fn int(&mut self, k: i64) -> f64 {
        ((self.next() % (2 * k as u64 + 1)) as i64 - k) as f64
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn normal(&mut self) -> f64 {
        (0..12).map(|_| self.unit()).sum::<f64>() - 6.0
    }
}

/// Column-major sparse copy without the zeros.
pub fn sparse(q: &Qp) -> (Vec<usize>, Vec<usize>, Vec<f64>) {
    let (mut ptr, mut row, mut val) = (vec![0], Vec::new(), Vec::new());
    for i in 0..q.m() {
        for j in (0..q.n).rev() {
            if q.c[i * q.n + j] != 0.0 {
                row.push(j);
                val.push(q.c[i * q.n + j]);
            }
        }
        ptr.push(row.len());
    }
    (ptr, row, val)
}

pub fn problem(q: &Qp) -> Problem<'_> {
    Problem { a: &q.a, c: Columns::Dense(&q.c), b: &q.b, me: q.me }
}

pub fn run(q: &Qp) -> Result<Solution, Error> {
    solve(q.n, Hessian::Matrix(&q.g), &problem(q), &Options::default())
}

/// Solves and passes the answer through check/, whatever the status says.
pub fn checked(q: &Qp, tol: f64) -> Solution {
    let s = run(q).unwrap_or_else(|e| panic!("{e}: {q:?}"));
    verify(q, &s, tol);
    same_stationarity(q, &s);
    if let (Status::Optimal | Status::Tolerable, Ok(r)) = (s.status, q.check_optimal(&s.x, &s.u, 1.0001e-10, 1.0)) {
        // check/ gives a lower bound, sharp unless G is nearly singular
        let (r, t) = (r.gap_ratio, s.gap_ratio);
        assert!(r <= 1.001 * t + 1e-26 && t <= 4.0 * r + 1e-12, "gap ratio {r:e} {t:e}\n{q:?}");
    }
    s
}

/// Whatever the status: `stationarity` belongs to the returned x and u. Not for a problem given by L, whose terms are those of L (L'x).
pub fn same_stationarity(q: &Qp, s: &Solution) {
    let off = q.worst_stationarity(&s.x, &s.u);
    assert!((off - s.stationarity).abs() <= 1e-12 * off + 1e-28, "stationarity {off:e} {:e}\n{q:?}\n{s:?}", s.stationarity);
}

pub fn verify(q: &Qp, s: &Solution, tol: f64) {
    let bad = |e: String| -> ! { panic!("{e}\n{s:?}\n{}", if q.n * q.m() < 400 { format!("{q:?}") } else { String::new() }) };
    match s.status {
        Status::Optimal => match q.check_optimal(&s.x, &s.u, tol, 1.000001e-10) {
            // positive definite up to the rounding of its entries: SPEC.md, `NotPositiveDefinite`
            Err(e) if e.starts_with("G is not") => {}
            Err(e) => bad(e),
            Ok(r) => {
                let terms = s.objective.abs() + s.u.iter().zip(&q.b).map(|(u, b)| (u * b).abs()).sum::<f64>();
                if (r.objective - s.objective).abs() > 1e-15 * r.objective.abs() || r.slackness > s.gap + 1e-12 * s.gap.abs() + 1e-28 * terms + 1e-300 {
                    bad(format!("objective or gap: {r:?}"));
                }
            }
        },
        Status::Infeasible => {
            let c = s.certificate.as_ref().unwrap();
            if let Err(e) = q.check_infeasible(&c.w, c.radius) {
                bad(e)
            }
            // the numbers beside the vector belong to the vector that is returned
            if (q.margin(&c.w) - c.margin).abs() > 1e-15 * c.margin {
                bad(format!("margin {:e}", q.margin(&c.w)));
            }
        }
        Status::Tolerable => match q.check_optimal(&s.x, &s.u, 1.0001e-10, 1.000001e-6) {
            Err(e) if e.starts_with("G is not") => {}
            Err(e) => bad(e),
            Ok(_) => {}
        },
        _ => {}
    }
    let least = if s.status == Status::Infeasible { 0.0 } else { q.least_sensitivity(&s.x, &s.u) };
    let limit = match s.status {
        Status::Optimal => 1e-6,
        Status::Tolerable => 1e-3,
        _ => f64::INFINITY,
    };
    if s.sensitivity > limit || least > 1.001 * limit {
        bad(format!("sensitivity at least {least:e}"));
    }
    if s.certificate.is_some() != (s.status == Status::Infeasible) {
        bad("certificate".into());
    }
    let mut seen = vec![false; q.m()];
    for &i in &s.active {
        if std::mem::replace(&mut seen[i], true) || s.dependent.contains(&i) {
            bad(format!("constraint {i} twice"));
        }
    }
    if matches!(s.status, Status::Optimal | Status::Tolerable) {
        if let Some(i) = (0..q.me).find(|&i| !seen[i] && !s.dependent.contains(&i)) {
            bad(format!("equation {i} is neither in the working set nor in `dependent`"));
        }
    }
    if s.added != s.dropped + s.active.len() {
        bad("counts".into());
    }
    if s.status != Status::Limit {
        for (i, &u) in s.u.iter().enumerate() {
            if u != 0.0 && !seen[i] {
                bad(format!("multiplier {i} outside the working set"));
            }
        }
    }
}

/// B'B + shift I for a p x n matrix B
pub fn gram(b: &[f64], p: usize, n: usize, shift: f64) -> Vec<f64> {
    let mut g = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..n {
            g[i * n + j] = (0..p).map(|k| b[i * p + k] * b[j * p + k]).sum::<f64>() + if i == j { shift } else { 0.0 };
        }
    }
    g
}

pub fn identity(n: usize) -> Vec<f64> {
    gram(&[], 0, n, 1.0)
}

/// A random problem with a known feasible point unless `loose` is negative.
pub fn random(rng: &mut Rng, n: usize, m: usize, me: usize, loose: f64) -> Qp {
    let b: Vec<f64> = (0..n * n).map(|_| rng.normal()).collect();
    let g = gram(&b, n, n, 1e-3);
    let c: Vec<f64> = (0..n * m).map(|_| rng.normal()).collect();
    let x: Vec<f64> = (0..n).map(|_| rng.normal()).collect();
    let rhs = (0..m)
        .map(|i| {
            let v: f64 = c[i * n..].iter().zip(&x).map(|(c, x)| c * x).sum();
            if i < me { v } else { v - loose * rng.unit() }
        })
        .collect();
    Qp { n, g, a: (0..n).map(|_| 10.0 * rng.normal()).collect(), c, b: rhs, me }
}
