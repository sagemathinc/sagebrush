#![allow(dead_code)]
use qp_check::{Cols, Data, Refused};
use qp_ipm::{Certificate, Csc, Problem, Solution, Status};
pub const INF: f64 = f64::INFINITY;

/// Linear congruential generator (Knuth's MMIX constants), upper bits.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 31
    }
    pub fn unit(&mut self) -> f64 {
        self.next() as f64 / (1u64 << 33) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.unit() * n as f64) as usize
    }
    pub fn int(&mut self, k: i64) -> f64 {
        (self.below(2 * k as usize + 1) as i64 - k) as f64
    }
}

pub fn zeros(nrows: usize, ncols: usize) -> Csc {
    Csc { nrows, ncols, colptr: vec![0; ncols + 1], rowind: vec![], values: vec![] }
}
/// From dense rows; zeros are left out.
pub fn csc(m: usize, n: usize, f: impl Fn(usize, usize) -> f64) -> Csc {
    let mut c = Csc { nrows: m, ncols: n, colptr: vec![0], rowind: vec![], values: vec![] };
    for j in 0..n {
        for i in 0..m {
            let v = f(i, j);
            if v != 0.0 {
                c.rowind.push(i);
                c.values.push(v);
            }
        }
        c.colptr.push(c.rowind.len());
    }
    c
}

/// Dense P and A.
pub fn dense(p: &[&[f64]], q: &[f64], a: &[&[f64]], rl: &[f64], ru: &[f64], l: &[f64], u: &[f64]) -> Problem {
    let n = q.len();
    Problem {
        p: csc(n, n, |i, j| if p.is_empty() { 0.0 } else { p[i][j] }),
        q: q.to_vec(),
        a: csc(rl.len(), n, |i, j| a[i][j]),
        rl: rl.to_vec(),
        ru: ru.to_vec(),
        l: l.to_vec(),
        u: u.to_vec(),
    }
}

fn cols(c: &Csc) -> Cols<'_> {
    Cols { ptr: &c.colptr, ind: &c.rowind, val: &c.values }
}

pub fn data(pr: &Problem) -> Data<'_> {
    Data { p: cols(&pr.p), q: &pr.q, a: cols(&pr.a), rl: &pr.rl, ru: &pr.ru, l: &pr.l, u: &pr.u }
}

/// Lets the checker judge whatever the answer claims, and compare every number that it states.
pub fn judge(pr: &Problem, s: &Solution, tol: f64) -> Result<(), Refused> {
    let d = data(pr);
    let own = match (s.status, &s.certificate) {
        (Status::Optimal, Certificate::None) => Some(d.optimal(&s.x, &s.y, &s.z, tol)?),
        (Status::PrimalInfeasible, Certificate::Farkas { y, z, margin, radius }) if *radius == INF => d.infeasible(y, z, *margin, *radius).map(|_| None)?,
        (Status::InfeasibleWithin, Certificate::Farkas { y, z, margin, radius }) if (1e8..INF).contains(radius) => d.infeasible(y, z, *margin, *radius).map(|_| None)?,
        (Status::DualInfeasible, Certificate::Ray { d: v, defect }) if *defect == 0.0 => d.unbounded(&s.x, v, *defect, tol).map(|_| None)?,
        (Status::NearUnbounded, Certificate::Ray { d: v, defect }) if *defect > 0.0 && *defect <= 1e-8 => d.unbounded(&s.x, v, *defect, tol).map(|_| None)?,
        (Status::NotConvex, Certificate::Negative { v, value }) => d.indefinite(v, *value).map(|_| None)?,
        (Status::Numerical | Status::IterationLimit | Status::Cancelled, Certificate::None) => None,
        _ => return Err(Refused::Malformed("status and certificate disagree")),
    };
    let numbers = [s.objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual];
    if s.status == Status::Cancelled && numbers.iter().all(|v| v.is_nan()) {
        return Ok(());
    }
    // for every other status too
    let own = match own {
        Some(own) => own,
        None => d.numbers(&s.x, &s.y, &s.z)?,
    };
    own.agree(s.objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual)?;
    if s.factor_nonzeros == 0 && s.iterations == 0 {
        return Ok(());
    }
    // L holds at least the entries of one triangle of the matrix that is factored, and at most a full triangle
    let entry = |c: &Csc, k: usize| c.values[k] != 0.0;
    let mut alone: Vec<bool> = (0..d.q.len()).map(|j| !(pr.a.colptr[j]..pr.a.colptr[j + 1]).any(|k| entry(&pr.a, k))).collect();
    for j in 0..d.q.len() {
        for k in (pr.p.colptr[j]..pr.p.colptr[j + 1]).filter(|&k| entry(&pr.p, k)) {
            (alone[j], alone[pr.p.rowind[k]]) = (false, false);
        }
    }
    let kept: Vec<bool> = (0..d.q.len()).map(|j| d.l[j] < d.u[j] && !alone[j]).collect();
    let (mut rows, mut least) = (vec![false; d.rl.len()], 0);
    for j in (0..kept.len()).filter(|&j| kept[j]) {
        for k in (pr.a.colptr[j]..pr.a.colptr[j + 1]).filter(|&k| entry(&pr.a, k)) {
            let i = pr.a.rowind[k];
            if d.rl[i] > -INF || d.ru[i] < INF {
                rows[i] = true;
                least += 1;
            }
        }
        least += (pr.p.colptr[j]..pr.p.colptr[j + 1]).filter(|&k| entry(&pr.p, k) && pr.p.rowind[k] < j && kept[pr.p.rowind[k]]).count();
    }
    let size = rows.iter().chain(&kept).filter(|k| **k).count();
    // columns without entries that have no finite best value stay in the matrix
    let free = (0..kept.len()).filter(|&j| alone[j] && d.l[j] < d.u[j]).count();
    let most = (size + free) * (size + free + 1) / 2;
    if !(least + size <= s.factor_nonzeros && s.factor_nonzeros <= most) {
        return Err(Refused::Stated("factor_nonzeros", s.factor_nonzeros as f64, (least + size) as f64));
    }
    Ok(())
}
