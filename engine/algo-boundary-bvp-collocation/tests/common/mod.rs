#![allow(dead_code)]
use bvp_check::{certify, Claim};
use bvp_collocation::{IntervalNorm, Options, Solution, Weight};

pub fn linspace(a: f64, b: f64, m: usize) -> Vec<f64> {
    (0..m).map(|i| if i + 1 == m { b } else { a + (b - a) * i as f64 / (m - 1) as f64 }).collect()
}

/// The independent certificate for a solution that claims convergence. `f` is the full right-hand side at p.
pub fn certified(s: &Solution, o: &Options, g: &[f64], slack: f64, f: impl FnMut(f64, &[f64], usize, &mut [f64])) -> f64 {
    assert!(s.converged(), "{:?} max residual {:e} bc {:e} nodes {}", s.status, s.max_residual(), s.max_bc, s.x().len());
    assert!(s.max_residual() <= s.rtol_used && s.newton_converged);
    let floor: Vec<f64> = (0..s.n()).map(|j| o.atol[if o.atol.len() == 1 { 0 } else { j }] / s.rtol_used).collect();
    let matlab = o.weight == Weight::Max;
    assert_eq!(matlab, o.norm == IntervalNorm::L2);
    let c = Claim { x: s.x(), y: s.y(), yp: s.yp(), n: s.n(), g, k: s.p().len(), rtol: s.rtol_used, bc_tol: o.bc_tol.unwrap_or(s.rtol_used), floor: matlab.then_some(&floor[..]) };
    certify(&c, slack, f).unwrap_or_else(|e| panic!("refused: {e:?}, claimed {:e}, tolerance {:e}", s.max_residual(), s.rtol_used))
}

/// SplitMix64.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    /// Uniform in [a, b).
    pub fn real(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}
