//! Small and medium big-integer costs, and two workloads made of them, in Sagebrush's own engine (no reference
//! library here: design/beat-sota-reuse.md keeps comparisons with other libraries off the repository).  The inputs
//! are the off-repository comparison harness's, seed for seed, so its ratios and these times line up:
//!   - add, multiply and square (`&a * &a`) of eight seeded inputs at 1 to 300 64-bit words;
//!   - the sum of 256 rational products (signed 100-bit numerators over eight recurring 100-bit denominators),
//!     `acc += a * b` on the facade's BigRational (num-rational's operators), and by the facade's rational module
//!     (Knuth's products and sums of reduced fractions, rational::add_mul_assign_q);
//!   - the determinant of one seeded 50x50 matrix of signed 100-bit entries by the engine's det_bareiss.
//!   - That matrix's square by the engine's matrix product (ZMat::mul), checked against the schoolbook sums.
//! Each workload's result is checked against the value the comparison harness recorded (where it agreed with the
//! reference library), and each grid operation against another way to compute it, before anything is timed.  Times
//! are the median of five trials, in nanoseconds per operation, as a Markdown table on stdout.
//!
//!     cargo run --release -p sagebrush-arith --example medium_bench [-- --quick] [-- --check]
//!
//! (and under wasm32-wasip1 with node's WASI:
//!     cargo build --release -p sagebrush-arith --example medium_bench --target wasm32-wasip1
//!     node bench/core/drivers/wasi_run.mjs engine/target/wasm32-wasip1/release/examples/medium_bench.wasm --quick)
//! --quick: shorter trials (CI's report); --check: the checks only.

use num_integer::Integer;
use num_traits::{One, Zero};
use sagebrush_arith::zmat::{det_bareiss, ZMat};
use sagebrush_bigint::{from_limbs, rational, BigInt, BigRational};
use std::hint::black_box;
use std::time::Instant;

const SEED: u64 = 0x57aa_e129_bc54_456f;
const SIZES: [usize; 9] = [1, 2, 4, 8, 16, 32, 64, 128, 300];
const DIM: usize = 50;
// (the comparison harness's recorded results for the two workloads)
const RAT_SUM: &str = include_str!("medium_bench_rat_sum.txt");
const DET: &str = include_str!("medium_bench_det.txt");

// (splitmix64, as the comparison harness draws its inputs)
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut x = self.0;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        x ^ (x >> 31)
    }
    fn words(&mut self, n: usize) -> Vec<u64> {
        let mut a: Vec<_> = (0..n).map(|_| self.next()).collect();
        a[n - 1] |= 1 << 63;
        a
    }
}

struct Sample {
    a: BigInt,
    b: BigInt,
}

// (the harness's eight samples per size, drawn in its order: a, b, a 2n-word numerator, a 4-word exponent, then
// odd n-word moduli until one is prime to a; only a and b are used here, the rest kept so every size's inputs match)
fn samples(n: usize, rng: &mut Rng) -> Vec<Sample> {
    (0..8)
        .map(|_| {
            let a = from_limbs(false, &rng.words(n));
            let b = from_limbs(false, &rng.words(n));
            let _numerator = rng.words(2 * n);
            let _exp = rng.words(4);
            loop {
                let mut w = rng.words(n);
                w[0] |= 1;
                if a.gcd(&from_limbs(false, &w)).is_one() {
                    break;
                }
            }
            assert_eq!(a.bits(), 64 * n as u64);
            Sample { a, b }
        })
        .collect()
}

fn rational_input(rng: &mut Rng) -> Vec<(BigRational, BigRational)> {
    let w = |rng: &mut Rng| (rng.next() & ((1 << 35) - 1)) | (1 << 35);
    let denoms: Vec<BigInt> = (0..8).map(|_| from_limbs(false, &[rng.next() | 1, w(rng)])).collect();
    let next_rat = |rng: &mut Rng| {
        let (lo, hi, neg) = (rng.next(), w(rng), rng.next() % 2 == 0);
        let d = &denoms[rng.next() as usize % denoms.len()];
        BigRational::new(from_limbs(neg, &[lo, hi]), d.clone())
    };
    (0..256).map(|_| (next_rat(rng), next_rat(rng))).collect()
}

fn matrix_input(rng: &mut Rng) -> ZMat {
    let rows = (0..DIM)
        .map(|_| {
            (0..DIM)
                .map(|_| {
                    let words = [rng.next(), (rng.next() & ((1 << 35) - 1)) | (1 << 35)];
                    from_limbs(rng.next() % 2 == 0, &words)
                })
                .collect()
        })
        .collect();
    ZMat::from_rows(rows)
}

fn rat_sum(xs: &[(BigRational, BigRational)]) -> BigRational {
    let mut acc = BigRational::zero();
    for (a, b) in xs {
        acc += a * b;
    }
    acc
}

fn rat_sum_knuth(xs: &[(BigRational, BigRational)]) -> BigRational {
    let mut acc = BigRational::zero();
    for (a, b) in xs {
        rational::add_mul_assign_q(&mut acc, a, b);
    }
    acc
}

struct Timing {
    quick: bool,
    rows: Vec<(String, String, f64)>,
}

impl Timing {
    // (ns per operation over the inputs, the median of five trials of at least ~15 ms (~3 ms with --quick) each)
    fn run<T, R>(&mut self, op: &str, size: &str, xs: &[T], mut f: impl FnMut(&T) -> R) {
        let batch = |f: &mut dyn FnMut(&T) -> R, iterations: usize| {
            let start = Instant::now();
            for _ in 0..iterations / xs.len() {
                for x in xs {
                    black_box(f(black_box(x)));
                }
            }
            start.elapsed().as_nanos() as f64
        };
        let target = if self.quick { 3e6 } else { 15e6 };
        let mut iterations = xs.len();
        let iterations = loop {
            let t = batch(&mut f, iterations);
            if t >= target / 8.0 {
                break xs.len() * ((target / (t / iterations as f64) / xs.len() as f64).ceil() as usize).max(1);
            }
            iterations *= 2;
        };
        let mut trials: Vec<f64> = (0..5).map(|_| batch(&mut f, iterations) / iterations as f64).collect();
        trials.sort_by(f64::total_cmp);
        self.rows.push((op.to_string(), size.to_string(), trials[2]));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (quick, check_only) = (args.iter().any(|a| a == "--quick"), args.iter().any(|a| a == "--check"));
    let mut rng = Rng(SEED);
    let inputs: Vec<(usize, Vec<Sample>)> = SIZES.iter().map(|&n| (n, samples(n, &mut rng))).collect();
    // (each grid operation against another way to compute it)
    for (n, xs) in &inputs {
        for x in xs {
            let (sum, product, square) = (&x.a + &x.b, &x.a * &x.b, &x.a * &x.a);
            assert_eq!(&sum - &x.b, x.a, "add at {n} words");
            assert_eq!(product.div_rem(&x.b), (x.a.clone(), BigInt::zero()), "mul at {n} words");
            assert_eq!(square, x.a.pow(2u32), "square at {n} words");
        }
    }
    let mut rng = Rng(SEED ^ 2);
    let rats = rational_input(&mut rng);
    let m = matrix_input(&mut rng);
    let s = rat_sum(&rats);
    assert_eq!(format!("{}/{}", s.numer(), s.denom()), RAT_SUM.trim(), "the sum of 256 rational products");
    let k = rat_sum_knuth(&rats);
    assert_eq!(format!("{}/{}", k.numer(), k.denom()), RAT_SUM.trim(), "the sum of 256 rational products (rational::)");
    assert_eq!(det_bareiss(&m).to_string(), DET.trim(), "the 50x50 Bareiss determinant");
    let p = m.mul(&m);
    for i in 0..DIM {
        for j in 0..DIM {
            let s = (0..DIM).fold(BigInt::zero(), |s, l| s + m.get(i, l) * m.get(l, j));
            assert_eq!(*p.get(i, j), s, "the 50x50 matrix product at ({i}, {j})");
        }
    }
    println!("checks: the grid's {} inputs and the workloads' results agree", inputs.len() * 8);
    if check_only {
        return;
    }
    let mut t = Timing { quick, rows: Vec::new() };
    for (n, xs) in &inputs {
        let size = n.to_string();
        t.run("add", &size, xs, |x| &x.a + &x.b);
        t.run("mul", &size, xs, |x| &x.a * &x.b);
        t.run("sqr", &size, xs, |x| &x.a * &x.a);
    }
    t.run("rat-sum-256", "workload", std::slice::from_ref(&rats), |x| rat_sum(x));
    t.run("rat-sum-256-knuth", "workload", std::slice::from_ref(&rats), |x| rat_sum_knuth(x));
    t.run("det-bareiss-50", "workload", std::slice::from_ref(&m), det_bareiss);
    t.run("zmat-mul-50", "workload", std::slice::from_ref(&m), |m| m.mul(m));
    println!();
    println!("| operation | words | ns/op |");
    println!("|---|---:|---:|");
    for (op, size, ns) in &t.rows {
        println!("| {op} | {size} | {ns:.1} |");
    }
}
