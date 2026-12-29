//! The fault found by the review of round 2 (hash 7e2cbcda2026911e): well-conditioned CAREs were refused, because the
//! second guess of the size of X was dropped when it was within 32 powers of 2 of the first.
mod common;
use common::*;
use mateq::*;

/// The solutions are from check/round3_values.py (mpmath, 200 digits), rounded to 17 or more digits.
#[test]
fn unstable_a_with_a_small_cost() {
    type Case = ([f64; 4], [f64; 2], f64, [f64; 3]);
    let cases: [Case; 5] = [
        ([-2.5, 1.1, -1.3, 0.8], [-1.1, 2.7], 1e-16, [0.017411219523797984927, 0.044111826424659895941, 0.11175858347312761314]),
        ([2.1, 2.4, 1.1, 2.9], [-1.4, 1.5], 1e-12, [1663.6507509945402132, 1473.687877613078664, 1306.1038284558374161]),
        ([1100.0, 1300.0, 300.0, -700.0], [-2.3, 2.6], 1e-12, [710.86513268650229351, 106.87316739596040085, 16.067568071709207593]),
        ([-5000.0, -20000.0, 12000.0, 30000.0], [-0.3, -0.2], 1e-4, [44135802.469141326082, -59259259.259267075421, 79722222.222233288955]),
        ([3e8, 2e8, 1e8, -4e8], [1.0, 2.0], 1.0, [402964093.49198984052, 55390883.694889452837, 7613953.8138818309066]),
    ];
    for (a, b, q, x) in cases {
        // (B times 2^e and Q times 2^-2e: X times 2^-2e)
        for (balance, e) in [(true, 0), (false, 0), (true, 60), (false, 60), (true, -90), (false, -90)] {
            let (up, down) = (2f64.powi(e), 2f64.powi(-2 * e));
            let (b, q) = (b.map(|v| v * up), q * down);
            let p = RiccatiInput { n: 2, m: 1, a: &a, b: &b, q: &[q, 0.0, 0.0, q], r: &[1.0], e: None, s: None, balance };
            let s = care(&p, &never).unwrap_or_else(|e| panic!("{a:?} {b:?} {q:e} balance {balance}: {e:?}"));
            let size = x[0].abs() + x[2].abs();
            for (p, y) in [(0, x[0]), (1, x[1]), (2, x[1]), (3, x[2])] {
                assert!((s.x[p] / down - y).abs() <= 1e-15 * size, "{a:?} {:e} {y:e}", s.x[p]);
            }
        }
    }
}

/// A with entries of size 10^0 to 10^8, Q = 10^0 to 10^-16 times I, R = I: controllable, nothing near the boundary.
/// (The version of round 2 refused about a sixth of such equations.)
#[test]
fn few_refusals_for_a_large_and_q_small() {
    let mut g = Rng(1701);
    let (mut all, mut refused) = (0, 0);
    for n in [1usize, 2, 3, 5] {
        for ea in 0..9 {
            for eq in [0, 4, 8, 12, 16] {
                let m = if n < 3 { 1 } else { 2 };
                let a: Vec<f64> = (0..n * n).map(|_| (99.0 * g.sym()).round() / 10.0 * 10f64.powi(ea)).collect();
                let b: Vec<f64> = (0..n * m).map(|_| 0.5 + (30.0 * g.unit()).round() / 10.0).collect();
                let q = eye::<f64>(n, 10f64.powi(-eq));
                let p = RiccatiInput { n, m, a: &a, b: &b, q: &q, r: &eye::<f64>(m, 1.0), e: None, s: None, balance: eq % 8 == 0 };
                all += 1;
                refused += usize::from(riccati(false, &p, 1e-12, 1e-6).is_err());
            }
        }
    }
    assert!(all == 180 && refused <= 3, "{refused} of {all}");
}

/// Remark of the same review: `error_bound` was below the error by up to 3e-5 of it where X is subnormal, because it was
/// divided by the norm X had before it lost digits. x = q / 2 with q = k 2^-1074, k odd: the error is half a unit.
#[test]
fn the_bound_of_a_subnormal_x() {
    for k in (1003u64..20001).step_by(2) {
        let s = care(&RiccatiInput { n: 1, m: 1, a: &[-1.0], b: &[0.0], q: &[f64::from_bits(k)], r: &[1.0], e: None, s: None, balance: true }, &never).unwrap();
        let units = s.x[0].to_bits() as f64;
        assert_eq!((units - 0.5 * k as f64).abs(), 0.5);
        assert!(s.error_bound >= 0.5 / units && s.error_bound <= 0.51 / units, "{k}: {:e}", s.error_bound);
    }
}
