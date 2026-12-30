//! The certificate of the isotonic fit against all partitions into blocks, in integers.
use calibration_check::*;

/// The best monotone fit among all partitions of the points into blocks at their means, by exact comparison: means as fractions, and since the sum of w y^2 is the
/// same for all, the largest sum of S^2/W, over the common denominator of all weight sums.
fn brute(y: &[i128], w: &[i128]) -> Vec<f64> {
    let n = y.len();
    let common: i128 = 27720; // Divisible by 1..=12.
    let (mut best, mut fit) = (i128::MIN, vec![]);
    for cuts in 0..1u32 << (n - 1) {
        let (mut from, mut value, mut blocks) = (0, 0, Vec::<(i128, i128, usize)>::new());
        for i in 0..n {
            if i + 1 == n || cuts >> i & 1 == 1 {
                let s: i128 = (from..=i).map(|j| w[j] * y[j]).sum();
                let t: i128 = w[from..=i].iter().sum();
                value += s * s * (common / t);
                blocks.push((s, t, i + 1 - from));
                from = i + 1;
            }
        }
        if value > best && blocks.windows(2).all(|b| b[0].0 * b[1].1 < b[1].0 * b[0].1) {
            best = value;
            fit = blocks.iter().flat_map(|b| vec![b.0 as f64 / b.1 as f64; b.2]).collect();
        }
    }
    fit
}

#[test]
fn every_short_sequence() {
    // All sequences of values 0..3 up to length 6, with two sets of weights of sum up to 12.
    for n in 1..=6 {
        for code in 0..4usize.pow(n as u32) {
            let y: Vec<i128> = (0..n).map(|i| (code / 4usize.pow(i as u32) % 4) as i128).collect();
            for w in [vec![1; n], (0..n).map(|i| 1 + (i * i + code) as i128 % 2).collect()] {
                let fit = brute(&y, &w);
                let (a, b): (Vec<f64>, Vec<f64>) = (y.iter().map(|&v| v as f64).collect(), w.iter().map(|&v| v as f64).collect());
                check_regression(&a, Some(&b), true, &fit).unwrap();
                let minus: Vec<f64> = a.iter().map(|v| -v).collect();
                check_regression(&minus, Some(&b), false, &fit.iter().map(|v| -v).collect::<Vec<_>>()).unwrap();
                // Any other value at any place is refused.
                for i in 0..n {
                    for off in [-1e-12, 1e-12, 0.5] {
                        let mut bad = fit.clone();
                        bad[i] += off;
                        assert!(check_regression(&a, Some(&b), true, &bad).is_err(), "{y:?} {w:?} {bad:?}");
                    }
                }
            }
        }
    }
}

#[test]
fn twelve_points() {
    let mut s = 1u64;
    for _ in 0..60 {
        let y: Vec<i128> = (0..12)
            .map(|i| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (s >> 60) as i128 + i
            })
            .collect();
        let fit = brute(&y, &[1; 12]);
        check_regression(&y.iter().map(|&v| v as f64).collect::<Vec<_>>(), None, true, &fit).unwrap();
    }
}

#[test]
fn exact_sums() {
    // 1 + 2^-1074 * 2^-1074 - 1 is positive, and nothing is left when it is taken away.
    let t = 5e-324;
    let mut s = Exact::default();
    s.add(1.0, 1.0);
    s.add(t, t);
    s.add(f64::MAX, f64::MAX);
    s.add(-1.0, 1.0);
    s.add(f64::MAX, -f64::MAX);
    assert!(!s.negative() && s != Exact::default());
    s.add(-t, t);
    assert_eq!(s, Exact::default());
    s.add(t, -t);
    assert!(s.negative());
    s.add(-t, -t);
    assert_eq!(s, Exact::default());
}
