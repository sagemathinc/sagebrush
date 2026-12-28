#![allow(dead_code)]
use nnls_bvls::*;
use nnls_check as chk;

pub const INF: f64 = f64::INFINITY;

/// xorshift64*
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.next() >> 11) % n as u64) as usize
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn normal(&mut self) -> f64 {
        (-2.0 * (1.0 - self.unit()).ln()).sqrt() * (std::f64::consts::TAU * self.unit()).cos()
    }
}

#[derive(Debug)]
pub struct P {
    pub m: usize,
    pub n: usize,
    pub a: Vec<f64>,
    pub b: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
}

impl P {
    pub fn nn(m: usize, n: usize, a: Vec<f64>, b: Vec<f64>) -> P {
        P { m, n, a, b, l: vec![0.0; n], u: vec![INF; n] }
    }
    pub fn matrix(&self) -> Matrix<'_> {
        Matrix::Dense { rows: self.m, cols: self.n, values: &self.a }
    }
    pub fn data(&self) -> chk::Data<'_> {
        chk::Data { m: self.m, n: self.n, a: &self.a, b: &self.b, l: &self.l, u: &self.u }
    }
    pub fn solve(&self) -> Solution {
        let s = bvls(&self.matrix(), &self.b, &self.l, &self.u, &Options::default()).unwrap();
        assert!(!s.normal_equations);
        self.verify(&s);
        s
    }
    pub fn solve_gram(&self) -> Solution {
        let p = Prepared::new(&self.matrix()).unwrap();
        let s = p.gram(None).unwrap().solve(&self.b, &self.l, &self.u, &Options::default()).unwrap();
        assert!(s.normal_equations);
        self.verify(&s);
        s
    }
    /// Everything the solution claims, against the independent check.
    pub fn verify(&self, s: &Solution) {
        if let Err(e) = self.judge(s) {
            panic!("{e}\n{s:?}{}", if self.m * self.n < 100 { format!("\na = {:?}\nb = {:?}\nl = {:?}\nu = {:?}", self.a, self.b, self.l, self.u) } else { String::new() });
        }
    }

    pub fn judge(&self, s: &Solution) -> Result<(), String> {
        let d = self.data();
        let r = chk::examine(&d, &s.x).map_err(|e| format!("{e:?}"))?;
        let near = |a: f64, b: f64, rel: f64| (a - b).abs() <= rel * a.abs().max(b.abs()) + 1e-300;
        let must = |ok: bool, what: &str| if ok { Ok(()) } else { Err(what.to_string()) };
        let size = |j: usize| self.a[j * self.m..(j + 1) * self.m].iter().map(|v| v.abs()).fold(0.0, f64::max);
        // Double-double rounding is relative to the terms that cancel.
        let terms = self.b.iter().map(|v| v.abs()).fold(0.0, f64::max) + (0..self.n).map(|j| size(j) * s.x[j].abs()).sum::<f64>();
        must((s.residual_norm - r.norm).abs() <= 1e-14 * r.norm + 1e-30 * terms * (self.m as f64) + 1e-300, "residual_norm")?;
        for (a, b) in s.residual.iter().zip(&r.residual) {
            must((a - b).abs() <= 1e-15 * b.abs() + 1e-30 * terms + 1e-300, "residual")?;
        }
        for j in 0..self.n {
            let scale = size(j) * (self.m as f64) * (s.residual_norm + 1e-15 * terms);
            must((s.gradient[j] - r.gradient[j]).abs() <= 1e-14 * scale + 1e-300, "gradient")?;
            let st = if self.l[j] == self.u[j] {
                State::Fixed
            } else if s.x[j] == self.l[j] {
                State::AtLower
            } else if s.x[j] == self.u[j] {
                State::AtUpper
            } else {
                State::Free
            };
            must(s.state[j] == st, "state")?;
        }
        // The ratios contain a bound of their own rounding error, which is relative to ||b|| + sum ||a_j|| |x_j|: never below the exact ones.
        let above = |a: f64, b: f64, rounding: f64| a >= b * (1.0 - 1e-9) && (a <= b * (1.0 + 1e-6) + rounding || a == b || rounding.is_nan());
        let whole = chk_length(&self.b);
        let sum = whole + (0..self.n).map(|j| chk_length(&self.a[j * self.m..(j + 1) * self.m]) * s.x[j].abs()).sum::<f64>();
        must(above(s.kkt_ratio, r.ratio, 1e-12 * sum / whole), "kkt_ratio")?;
        must(above(s.kkt_ratio_backward, r.ratio_backward, 1e-12), "kkt_ratio_backward")?;
        let c = chk::certificate(&d, &s.x, &r, &s.dual, &s.dual_low).map_err(|e| format!("{e:?}"))?;
        let (dual, why) = (c.ratio, c.refusal);
        // (the solver adds a bound of its rounding, at most 2^-90)
        must(s.change >= c.change * (1.0 - 1e-9) && s.change <= c.change * (1.0 + 1e-6) + 2f64.powi(-90), "change")?;
        must(near(s.dual_ratio, dual, 1e-6) || (dual <= 1.0 && s.dual_ratio <= 1.0) || (s.dual_ratio > dual && s.dual_ratio < 2.0 * dual + 1.0), "dual_ratio")?;
        self.claims(s)?;
        let least = if r.ratio <= 1.0 && why.is_none() && c.change <= 2f64.powi(-80) { 0 } else if r.ratio_backward <= 1.0 && why.is_none() { 1 } else { 2 };
        match s.status {
            Status::Optimal => (),
            Status::OptimalBackward => must(least >= 1 || s.kkt_ratio > 1.0 || s.change > 2f64.powi(-80), "optimal, called backward")?,
            // (the solver's own error bounds may be just above 1)
            _ => must(least == 2 || s.dual_ratio > 1.0 || s.kkt_ratio_backward > 1.0, "optimal, called something else")?,
        }
        must(!s.unique_shown || least < 2, "unique")?;
        must(s.uncertainty.len() == self.n && s.uncertainty.iter().all(|v| if s.unique_shown { v.is_finite() } else { *v == INF }), "uncertainty")?;
        must(s.lower_bound >= 0.0 && s.lower_bound <= r.half * (1.0 + 1e-14), "lower bound")?;
        must((s.gap - (r.half - s.lower_bound)).abs() <= 1e-12 * r.half + 1e-300, "gap")?;
        let list = match &s.bound_scope {
            Scope::Global => vec![],
            Scope::Within(v) => v.clone(),
        };
        must(list.iter().all(|&(j, v)| near(v, chk::radius(&d, &r, &s.x, j), 1e-12)), "radius")?;
        // Each variable freed is free now, or was dropped, or (rarely) lost its place in a new factorisation.
        let free = s.state.iter().filter(|s| **s == State::Free).count();
        must(s.iterations > 1 || self.starts_inside() || s.diagonal_ratio == 1.0 || s.status == Status::Stalled, "diagonal_ratio")?;
        must(s.dropped <= s.iterations && s.diagonal_ratio >= 1.0 && (free <= s.iterations - s.dropped || self.starts_inside()), "counts")
    }

    /// What the caller relies on, for data of any size: nothing here is computed in plain doubles.
    pub fn claims(&self, s: &Solution) -> Result<(), String> {
        let d = self.data();
        if matches!(s.status, Status::Optimal | Status::OptimalBackward) {
            chk::accept(&d, &s.x, &s.dual, &s.dual_low, s.status == Status::OptimalBackward).map_err(|e| format!("{:?}: {e:?}", s.status))?;
        } else {
            chk::examine(&d, &s.x).map_err(|e| format!("{e:?}"))?;
        }
        // One minimiser, no farther away than `uncertainty`: in exact arithmetic, where that is cheap.
        if s.unique_shown && self.n <= 5 && self.m <= 100 {
            chk::accept_unique(&d, &s.x, &s.uncertainty).map_err(|e| format!("unique: {e:?}"))?;
        }
        let list = match &s.bound_scope {
            Scope::Global => vec![],
            Scope::Within(v) => v.clone(),
        };
        chk::accept_bound(&d, &s.dual, &s.dual_low, &list, s.lower_bound).map_err(|e| format!("lower bound: {e:?}"))
    }

    fn starts_inside(&self) -> bool {
        self.l.iter().zip(&self.u).any(|(l, u)| *l < 0.0 && *u > 0.0)
    }
}

fn chk_length(v: &[f64]) -> f64 {
    let top = v.iter().fold(0.0f64, |t, x| t.max(x.abs()));
    if top == 0.0 { 0.0 } else { top * v.iter().map(|x| (x / top).powi(2)).sum::<f64>().sqrt() }
}
