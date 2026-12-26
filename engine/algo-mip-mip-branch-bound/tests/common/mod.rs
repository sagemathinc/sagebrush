#![allow(dead_code)]
mod judge;
pub use judge::*;
use mip_bb::*;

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
        m: a.len(), n: c.len(), colptr: vec![0], c: c.to_vec(), rl: rl.to_vec(), ru: ru.to_vec(), l: l.to_vec(), u: u.to_vec(),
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

/// Gap 0 and the tree.
pub fn exact() -> Options {
    Options { gap_rel: 0.0, tree: true, ..Options::default() }
}

/// Solves and checks everything that is claimed.
pub fn run_with(p: &Problem, integer: &[bool], o: &Options) -> Solution {
    let s = solve(p, integer, o, &mut || false).unwrap();
    if let Err(e) = judge(p, integer, &s, o) {
        panic!("{e}: {:?} {:?} obj {} bound {} for {p:?} {integer:?}", s.status, s.x, s.objective, s.bound);
    }
    s
}

pub fn run(p: &Problem, integer: &[bool]) -> Solution {
    run_with(p, integer, &exact())
}
