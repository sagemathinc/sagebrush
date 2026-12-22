//! Timings of nmod_mat's invariant factors (the minimal polynomial is the
//! last of them: the same call) and its characteristic polynomial over
//! GF(p), natively, on random matrices and on derogatory ones (diag(B, B)
//! of a random B of half the size, conjugated by a random L U), at n = 40
//! to 640, and at n = 160 and 640 on a scalar matrix, nilpotent Jordan
//! blocks of sizes 1, 2, 3, ... and 20 equal random blocks (both
//! conjugated): min of three runs (one at n >= 320).
//!
//! cargo run --release -p sagebrush-arith --example frobenius_bench

use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_mat::Mat;
use std::time::Instant;

// (SplitMix64: an xorshift's low bit is linear over GF(2), and its "random"
// GF(2) matrices have rank at most 64)
fn rng(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

fn random(n: usize, m: Modulus, s: &mut u64) -> Mat {
    Mat { rows: n, cols: n, m, d: (0..n * n).map(|_| m.reduce(rng(s))).collect() }
}

fn derogatory(n: usize, m: Modulus, s: &mut u64) -> Mat {
    let h = n / 2;
    let b = random(h, m, s);
    let mut d = Mat::zero(n, n, m);
    for i in 0..h {
        for j in 0..h {
            d.set(i, j, b.get(i, j));
            d.set(h + i, h + j, b.get(i, j));
        }
    }
    conjugate(&d, s)
}

/// k equal blocks: diag(B, ..., B) of a random B of size n / k
fn blocks(n: usize, k: usize, m: Modulus, s: &mut u64) -> Mat {
    let h = n / k;
    let b = random(h, m, s);
    let mut d = Mat::zero(n, n, m);
    for t in 0..k {
        for i in 0..h {
            for j in 0..h {
                d.set(t * h + i, t * h + j, b.get(i, j));
            }
        }
    }
    conjugate(&d, s)
}

/// Nilpotent Jordan blocks of sizes 1, 2, 3, ... (the last cut to fit)
fn nilpotent(n: usize, m: Modulus, s: &mut u64) -> Mat {
    let mut d = Mat::zero(n, n, m);
    let (mut i, mut size) = (0, 1);
    while i < n {
        let e = (i + size).min(n);
        for k in i + 1..e {
            d.set(k - 1, k, 1);
        }
        i = e;
        size += 1;
    }
    conjugate(&d, s)
}

fn conjugate(d: &Mat, s: &mut u64) -> Mat {
    let (n, m) = (d.rows, d.m);
    let mut l = Mat::identity(n, m);
    let mut u = Mat::identity(n, m);
    for i in 0..n {
        for j in 0..i {
            l.set(i, j, m.reduce(rng(s)));
            u.set(j, i, m.reduce(rng(s)));
        }
    }
    let p = l.mul(&u);
    p.mul(d).mul(&p.inverse().unwrap())
}

fn time<T>(reps: usize, mut f: impl FnMut() -> T) -> f64 {
    (0..reps)
        .map(|_| {
            let t = Instant::now();
            std::hint::black_box(f());
            t.elapsed().as_secs_f64()
        })
        .fold(f64::INFINITY, f64::min)
}

fn main() {
    let primes = [2u64, 7, 65537, 2305843009213693951];
    println!("| p | n | family | invariant factors (s) | charpoly (s) | factors | deg minpoly |");
    println!("|---|---|---|---|---|---|---|");
    for &p in &primes {
        let m = Modulus::new(p);
        for &n in &[40usize, 80, 160, 320, 640] {
            let mut s = 0x1234_5678 ^ (n as u64) ^ p;
            let fams: &[&str] = if n == 160 || n == 640 { &["random", "derogatory", "scalar", "nilpotent", "20 blocks"] } else { &["random", "derogatory"] };
            for &fam in fams {
                let a = match fam {
                    "random" => random(n, m, &mut s),
                    "derogatory" => derogatory(n, m, &mut s),
                    "scalar" => {
                        let mut a = Mat::identity(n, m);
                        a.d.iter_mut().for_each(|x| *x = m.mul(*x, 3 % p));
                        a
                    }
                    "nilpotent" => nilpotent(n, m, &mut s),
                    _ => blocks(n, 20, m, &mut s),
                };
                let reps = if n >= 320 { 1 } else { 3 };
                let f = a.invariant_factors().unwrap();
                let ti = time(reps, || a.invariant_factors());
                let tc = time(reps, || a.charpoly());
                println!("| {} | {} | {} | {:.4} | {:.4} | {} | {} |", p, n, fam, ti, tc, f.len(), f.last().unwrap().len() - 1);
            }
        }
    }
}
