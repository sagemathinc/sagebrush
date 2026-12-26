use taylor_diff::*;
use taylor_diff_check::{moments_within, weights_within};

fn no() -> bool {
    false
}
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// Fornberg 1988, Tables 1 to 3 (some rows), as fractions
#[test]
fn published_tables() {
    let centred = [0.0, 1.0, -1.0, 2.0, -2.0, 3.0, -3.0, 4.0, -4.0];
    let w = fd_weights(0.0, &centred, 4, &no).unwrap();
    let check = |k: usize, at: f64, p: f64, q: f64| {
        let j = centred.iter().position(|x| *x == at).unwrap();
        assert_eq!(w.row(k)[j], p / q, "derivative {k} at {at}");
    };
    for (at, p, q) in [(4.0, -1.0, 280.0), (3.0, 4.0, 105.0), (2.0, -1.0, 5.0), (1.0, 4.0, 5.0), (0.0, 0.0, 1.0), (-1.0, -4.0, 5.0), (-4.0, 1.0, 280.0)] {
        check(1, at, p, q);
    }
    for (at, p, q) in [(4.0, -1.0, 560.0), (3.0, 8.0, 315.0), (2.0, -1.0, 5.0), (1.0, 8.0, 5.0), (0.0, -205.0, 72.0)] {
        check(2, at, p, q);
    }
    for (at, p, q) in [(4.0, 7.0, 240.0), (3.0, -3.0, 10.0), (2.0, 169.0, 120.0), (1.0, -61.0, 30.0), (0.0, 0.0, 1.0)] {
        check(3, at, p, q);
    }
    for (at, p, q) in [(4.0, 7.0, 240.0), (3.0, -2.0, 5.0), (2.0, 169.0, 60.0), (1.0, -122.0, 15.0), (0.0, 91.0, 8.0)] {
        check(4, at, p, q);
    }
    let half = [-3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5];
    let w = fd_weights(0.0, &half, 1, &no).unwrap();
    assert_eq!(w.row(1), [5.0 / 7168.0, -49.0 / 5120.0, 245.0 / 3072.0, -1225.0 / 1024.0, 1225.0 / 1024.0, -245.0 / 3072.0, 49.0 / 5120.0, -5.0 / 7168.0]);
    assert_eq!(w.row(0)[3], 1225.0 / 2048.0);
}

#[test]
fn random_grids_exactly() {
    let mut r = Rng(1);
    let mut count = 0;
    let mut tight = 0;
    for round in 0..400 {
        let n = 1 + (r.next() % 8) as usize;
        let spread = 2f64.powi((r.next() % 60) as i32 - 30);
        let centre = [0.0, 1.0, -3.7e5, 1e-9][(r.next() % 4) as usize];
        let mut x: Vec<f64> = (0..n).map(|_| centre + spread * (r.unit() - 0.5)).collect();
        if round % 5 == 0 {
            x = (0..n).map(|_| (r.unit() - 0.5) * 2f64.powi((r.next() % 40) as i32 - 20)).collect(); // very uneven
        }
        x.dedup();
        let n = x.len();
        let z = match round % 3 { 0 => x[0], 1 => centre, _ => centre + 2.0 * spread * r.unit() };
        let w = match fd_weights(z, &x, n - 1, &no) {
            Ok(w) => w,
            Err(Error::Duplicate(i, j)) => { assert_eq!(x[i], x[j]); continue }
            Err(e) => panic!("{e:?} {z} {x:?}"),
        };
        for k in 0..n {
            weights_within(z, &x, k, w.row(k), w.bound(k)).unwrap_or_else(|e| panic!("{e}: z={z:?} x={x:?}"));
            for (a, b) in w.row(k).iter().zip(w.bound(k)) {
                count += 1;
                tight += (*b <= 0.51 * f64::EPSILON * a.abs() + f64::MIN_POSITIVE || *a == 0.0) as usize;
            }
        }
    }
    assert!(count > 4000 && tight as f64 > 0.99 * count as f64, "{tight} of {count} bounds are half an ulp");
}

/// s zeros and s ones, z = 3/8: the weight of f(0) is sum_{i<s} C(s-1+i, i) z^i (1-z)^s, all terms positive
#[test]
fn many_repeats() {
    for s in [5usize, 30, 60, 100, 150, 256] {
        let x: Vec<f64> = (0..2 * s).map(|i| (i % 2) as f64).collect();
        let z = 0.375f64;
        let w = hermite_weights(z, &x, 2, &no).unwrap();
        let (mut t, mut sum) = ((1.0 - z).powi(s as i32), 0.0);
        for i in 0..s {
            sum += t;
            t *= z * (s + i) as f64 / (i + 1) as f64;
        }
        assert!((w.row(0)[0] - sum).abs() <= 1e-12 * sum && w.bound(0)[0] <= 2e-16, "{s}: {} +- {:e}, {sum}", w.row(0)[0], w.bound(0)[0]);
        assert!((w.row(0)[1] - (1.0 - sum)).abs() <= 1e-12);
        for k in 0..=2 {
            assert!(w.row(k).iter().zip(w.bound(k)).all(|(w, b)| *b <= 1e-9 * w.abs() + 1e-290), "{s} {k}");
        }
    }
}

#[test]
fn hermite_grids_exactly() {
    let mut r = Rng(2);
    for _ in 0..300 {
        let groups = 1 + (r.next() % 4) as usize;
        let mut x = Vec::new();
        for _ in 0..groups {
            let v = (r.unit() - 0.5) * 4.0;
            for _ in 0..1 + r.next() % 3 {
                x.push(v);
            }
        }
        for i in (1..x.len()).rev() {
            x.swap(i, (r.next() % (i as u64 + 1)) as usize);
        }
        x.truncate(8);
        let z = if r.next() % 2 == 0 { x[0] } else { r.unit() };
        let w = hermite_weights(z, &x, x.len() - 1, &no).unwrap();
        for k in 0..x.len() {
            weights_within(z, &x, k, w.row(k), w.bound(k)).unwrap_or_else(|e| panic!("{e}: z={z:?} x={x:?}"));
        }
    }
    // all at one point: Taylor's series
    let w = hermite_weights(1.5, &[0.5; 5], 4, &no).unwrap();
    assert_eq!(w.row(0), [1.0, 1.0, 0.5, 1.0 / 6.0, 1.0 / 24.0]);
    assert_eq!(w.row(4), [0.0, 0.0, 0.0, 0.0, 1.0]);
    // -0 and 0 are the same node
    assert_eq!(fd_weights(1.0, &[0.0, -0.0], 1, &no), Err(Error::Duplicate(0, 1)));
    assert_eq!(hermite_weights(1.0, &[0.0, -0.0], 1, &no).unwrap().row(1), [0.0, 1.0]);
}

/// (in two parts, which run side by side)
#[test]
fn chebyshev_grid_inside() {
    larger_grid(&cheb(), 0.25, 4);
}
#[test]
fn chebyshev_grid_at_the_end() {
    larger_grid(&cheb(), 1.0, 3);
}
fn cheb() -> Vec<f64> {
    (0..200).map(|i| (std::f64::consts::PI * i as f64 / 199.0).cos()).collect()
}
fn larger_grid(x: &[f64], z: f64, m: usize) {
    let w = fd_weights(z, x, m, &no).unwrap();
    for k in [0, 1, m] {
        moments_within(z, x, k, w.row(k), w.bound(k)).unwrap();
        for (a, b) in w.row(k).iter().zip(w.bound(k)) {
            assert!(*b <= a.abs() * 1e-12 + 1e-290, "{a} {b}");
        }
    }
}
#[test]
fn larger_grids() {
    let equal: Vec<f64> = (0..60).map(|i| i as f64 / 8.0).collect();
    larger_grid(&equal, 3.0, 10);
    larger_grid(&equal, 0.0, 30);
    // growth: sum |w| for the k-th derivative at the middle of 2^-10-spaced points rises like h^-k
    let x: Vec<f64> = (-10..=10).map(|i| i as f64 / 1024.0).collect();
    let w = fd_weights(0.0, &x, 12, &no).unwrap();
    for k in 1..12 {
        let g = w.amplification(k + 1) / w.amplification(k);
        assert!(g > 200.0 && g < 8000.0, "{k}: {g}");
    }
    let w = fd_weights(0.1, &(0..2000).map(|i| (std::f64::consts::PI * (i as f64 + 0.5) / 2000.0).cos()).collect::<Vec<_>>(), 2, &no).unwrap();
    assert!((w.row(0).iter().sum::<f64>() - 1.0).abs() < 1e-12);
}

#[test]
fn ends_of_the_range() {
    // tiny and huge spacing
    for s in [2f64.powi(-300), 2f64.powi(300), 1e-300, 1e300] {
        let x = [-s, 0.0, s];
        let w = fd_weights(0.0, &x, 1, &no).unwrap();
        weights_within(0.0, &x, 1, w.row(1), w.bound(1)).unwrap();
        assert!((w.row(1)[2] * s - 0.5).abs() < 1e-15);
        assert_eq!(fd_weights(0.0, &x, 2, &no).is_err(), s < 1e-200, "{s}"); // 1/s^2 overflows
    }
    for x in [vec![5e-324, 1e-323], vec![0.0, 5e-324], vec![f64::MAX, -f64::MAX], vec![1e300, 1e-300, 0.0], vec![1.0, 1.0 + f64::EPSILON, 1.0 - f64::EPSILON / 2.0]] {
        for m in 0..x.len() {
            if let Ok(w) = fd_weights(x[0], &x, m, &no) {
                weights_within(x[0], &x, m, w.row(m), w.bound(m)).unwrap_or_else(|e| panic!("{e} {x:?}"));
            }
        }
    }
    let w = fd_weights(0.0, &[f64::MAX, -f64::MAX], 0, &no).unwrap();
    assert_eq!(w.row(0), [0.5, 0.5]);
}

#[test]
fn refusals_and_small_ones() {
    assert_eq!(fd_weights(0.0, &[], 0, &no), Err(Error::Empty));
    assert_eq!(fd_weights(0.0, &[1.0], 1, &no), Err(Error::TooFewPoints));
    assert_eq!(fd_weights(0.0, &[1.0, 2.0, 1.0], 1, &no), Err(Error::Duplicate(0, 2)));
    assert_eq!(fd_weights(f64::NAN, &[1.0], 0, &no), Err(Error::NotFinite));
    assert_eq!(fd_weights(0.0, &[1.0, f64::INFINITY], 0, &no), Err(Error::NotFinite));
    assert_eq!(fd_weights(0.0, &[1.0, 2.0], 1, &|| true), Err(Error::Cancelled));
    let w = fd_weights(5.0, &[1.0], 0, &no).unwrap();
    assert_eq!((w.row(0), w.len(), w.order()), (&[1.0][..], 1, 0));
    assert!(w.bound(0)[0] < 1e-29);
    assert!(w.row(1).is_empty() && w.amplification(1).is_nan() && w.apply(0, &[1.0, 2.0]).is_nan());
    let w = fd_weights(0.0, &[-1.0, 0.0, 1.0], 2, &no).unwrap();
    assert_eq!(w.apply(1, &[1.0, f64::NAN, 4.0]), 1.5); // the middle doesn't count
    assert_eq!(w.apply(2, &[1.0, 2.0, 4.0]), 1.0);
    assert!(w.apply(2, &[1.0, f64::INFINITY, 4.0]).is_infinite());
}
