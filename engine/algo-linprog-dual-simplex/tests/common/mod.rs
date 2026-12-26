#![allow(dead_code)]
mod judge;
pub use judge::judge;
use lp_dual::*;

pub const INF: f64 = f64::INFINITY;

/// xor64 of G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003), issue 14, Section 3.
pub struct Rng(pub u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    pub fn below(&mut self, n: i64) -> i64 {
        ((self.next() >> 8) % n as u64) as i64
    }
    pub fn int(&mut self, a: i64, b: i64) -> f64 {
        (a + self.below(b - a + 1)) as f64
    }
}

/// A problem from dense rows.
pub fn dense(a: &[Vec<f64>], c: &[f64], rl: &[f64], ru: &[f64], l: &[f64], u: &[f64]) -> Problem {
    let mut p = Problem {
        m: a.len(),
        n: c.len(),
        colptr: vec![0],
        c: c.to_vec(),
        rl: rl.to_vec(),
        ru: ru.to_vec(),
        l: l.to_vec(),
        u: u.to_vec(),
        ..Problem::default()
    };
    for j in 0..c.len() {
        for (i, r) in a.iter().enumerate() {
            if r[j] != 0.0 {
                p.rowind.push(i);
                p.values.push(r[j]);
            }
        }
        p.colptr.push(p.rowind.len());
    }
    p
}

/// Checks every number of the answer with lp-check; panics when something does not hold.
pub fn check_with(p: &Problem, s: &Solution, o: &Options) {
    if let Err(e) = judge(p, s, o) {
        panic!("{e}: {s:?} for {p:?}");
    }
}

/// The same for the default tolerances.
pub fn check(p: &Problem, s: &Solution) {
    check_with(p, s, &Options::default());
}

pub fn run(p: &Problem) -> Solution {
    let s = solve(p, &Options::default(), None, &mut || false).unwrap();
    check(p, &s);
    s
}
