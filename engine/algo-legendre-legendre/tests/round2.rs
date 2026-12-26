//! Arrays against single values, ties, sizes, calls off the branch.
mod calls;
use calls::*;
const A: Branch = Branch::Auto;
const N: Norm = Norm::None;

#[test]
fn arrays_next_to_zeros_near_the_pole() {
    // true values by two methods
    for (n, t, want) in [
        (880usize, 0.002731204348041773f64, -2.2264336603706678e-17f64),
        (38067, 6.317266848694103e-05, -6.2074477462334968e-15),
        (51553, 4.664718317200717e-05, 1.3634131223545757e-15),
    ] {
        let v = sph_legendre_p_all(n as i64, 0, t).unwrap().get(n, 0).unwrap()[0];
        assert!((v / want - 1.0).abs() < 1e-12, "{n}: {v:e} {want:e}");
    }
}

#[test]
fn arrays_equal_single_values_at_high_degree() {
    // next to zeros the two ways may differ by their errors, so against the size of the neighbours: 2^-90 of it
    for (n, m) in [(3000i64, 2i64), (250, 250), (40000, 0)] {
        for t in [1e-3, 6.317266848694103e-05, 0.3, 1.2, 3.14159] {
            let a = sph_legendre_p_all(n, m, t).unwrap();
            for (j, k) in [(n, 0), (n, m), (n, -m), (n - 1, m / 2), (n / 2, 1.min(m))] {
                let (v, w) = (a.get(j as usize, k).unwrap(), sph_legendre_p(j, k, t).unwrap());
                for i in 0..3 {
                    assert!((v[i] - w[i]).abs() <= 1e-12 * w[i].abs(), "{j} {k} {t} {i}: {} {}", v[i], w[i]);
                }
            }
        }
        for x in [1.0 - 1e-10, 1.0 + 1e-10, 0.4999999, 0.5, 1.9999999, 2.0000001] {
            let (a, b) = (p_all(A, n, m, x, Norm::Full).unwrap(), q_all(A, m, n, x).unwrap());
            for (j, k) in [(n, 0), (n, m), (n / 2, 1.min(m))] {
                let (v, w) = (a.get(j as usize, k).unwrap(), p(A, j, k, x, Norm::Full).unwrap());
                let (c, d) = (b[(k * (n + 1) + j) as usize], q(A, j, k, x).unwrap());
                for i in 0..3 {
                    assert!(v[i] == w[i] || (v[i] - w[i]).abs() <= 1e-12 * w[i].abs(), "{j} {k} {x} {i}: {} {}", v[i], w[i]);
                    assert!(c[i] == d[i] || (c[i] - d[i]).abs() <= 1e-12 * d[i].abs(), "{j} {k} {x} {i}: {} {}", c[i], d[i]);
                }
            }
        }
    }
}

#[test]
fn arrays_and_single_values_next_to_zeros() {
    // tools/make_arrays.py; next to a zero |f| is about 2^-53 S, so that 2^-88 S shows
    let bits = |s: &str| f64::from_bits(u64::from_str_radix(s, 16).unwrap());
    for l in include_str!("arrays.txt").lines() {
        let (a, b) = l.split_once(" = ").unwrap();
        let a: Vec<&str> = a.split(' ').collect();
        let w: Vec<f64> = b.split(' ').map(bits).collect();
        let (n, m, x) = (a[1].parse::<i64>().unwrap(), a[2].parse::<i64>().unwrap(), bits(a[3]));
        let (one, all) = match a[0] {
            "p" => (p(A, n, m, x, N), *p_all(A, n, m, x, N).unwrap().get(n as usize, m).unwrap()),
            "l" => (sph_legendre_p(n, m, x), *sph_legendre_p_all(n, m, x).unwrap().get(n as usize, m).unwrap()),
            _ => (q(A, n, m, x), *q_all(A, m, n, x).unwrap().last().unwrap()),
        };
        for (what, v) in [("single", one.unwrap()), ("array", all)] {
            for i in 0..3 {
                let ulp = f64::from_bits(w[i].abs().to_bits() + 1) - w[i].abs();
                assert!(v[i] == w[i] || (v[i] - w[i]).abs() <= ulp + 2f64.powi(-88) * w[3 + i], "{what} {l} {i}: {:e} {:e}", v[i], w[i]);
            }
        }
    }
}

#[test]
fn q_near_one_at_ties() {
    // values so near the middle of two doubles that an error of 2^-80 S shows
    assert_eq!(q(A, 96077, 0, f64::from_bits(0x3ff00000001ec29b)).unwrap()[0].to_bits(), 0x3fa4912bbf353ea8);
    assert_eq!(q(A, 76783, 4, f64::from_bits(0x3feffffffffffff8)).unwrap()[2], 1.1569957284517769e62);
}

#[test]
fn arrays_off_the_branch() {
    // as SciPy: order 0 has no branch, 0 for |m| > n, else NaN
    for norm in [false, true] {
        let t = assoc_legendre_p_all(3, 2, 1.5, false, norm).unwrap();
        for n in 0..=3i64 {
            for m in -2..=2i64 {
                let (v, w) = (*t.get(n as usize, m).unwrap(), assoc_legendre_p(n, m, 1.5, false, norm).unwrap());
                assert!(v.iter().zip(&w).all(|(v, w)| v == w || v.is_nan() && w.is_nan()), "{n} {m}");
                assert_eq!(v[0].is_nan(), m != 0 && m.abs() <= n);
            }
        }
    }
    assert_eq!(assoc_legendre_p_all(2, 1, 1.5, false, false).unwrap().get(2, 0), Some(&[2.875, 4.5, 3.0]));
    assert_eq!(assoc_legendre_p_all(2, 1, 0.5, true, false).unwrap().get(2, 0), Some(&[-0.125, 1.5, 3.0]));
}

#[test]
fn order_zero_has_no_branch() {
    // SciPy 1.18.1: assoc_legendre_p(2, 0, 1.5) = 2.875, 4.5, 3 with branch_cut 2 and 3; 0 for |m| > n
    assert_eq!(assoc_legendre_p(2, 0, 1.5, false, false).unwrap(), [2.875, 4.5, 3.0]);
    assert_eq!(assoc_legendre_p(2, 0, 0.5, true, false).unwrap(), [-0.125, 1.5, 3.0]);
    assert_eq!(assoc_legendre_p(2, 5, 1.5, false, false).unwrap(), [0.0; 3]);
    assert!(assoc_legendre_p(2, 1, 1.5, false, false).unwrap()[0].is_nan());
    assert!(assoc_legendre_p(2, 1, 0.5, true, false).unwrap()[0].is_nan());
}

#[test]
fn arrays_have_no_limit_of_their_own() {
    // (an earlier version refused more than 2^24 doubles: these have a little more)
    let t = p_all(A, 1672, 1672, 1.0, N).unwrap();
    assert_eq!((t.as_slice().len(), t.get(1672, 0).unwrap()[0]), (1673 * 3345, 1.0));
    let v = q_all(A, 2364, 2364, 1.0).unwrap();
    assert_eq!((v.len(), v[0][0]), (2365 * 2365, f64::INFINITY));
}
