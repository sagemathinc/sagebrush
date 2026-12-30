//! Zeros of polynomials whose large coefficients cancel: found, or an error. Only zeros so close together that half a unit in the
//! last place of the coefficients, or the rounding of their place, decides about them can come out as one, or one as none.

use splines::{Error, PPoly};

fn solve(c: &[f64], beyond: bool) -> Result<Vec<f64>, Error> {
    PPoly::new(c, &[0.0, 1.0], c.len() - 1, 1)?.roots(true, beyond, &mut || false).map(|r| r.concat())
}

fn near(got: &[f64], want: &[f64], tol: f64) {
    assert!(got.len() == want.len() && got.iter().zip(want).all(|(a, b)| (a - b).abs() <= tol), "{got:?} {want:?}");
}

/// The Taylor polynomial of sin(w u + phase) up to degree k, the highest power first.
fn shifted(w: f64, k: usize, phase: f64) -> Vec<f64> {
    let (sin, cos) = phase.sin_cos();
    let (mut term, mut c) = (1.0, vec![sin; k + 1]);
    for j in 1..=k {
        term *= w / j as f64;
        c[k - j] = [sin, cos, -sin, -cos][j % 4] * term;
    }
    c
}

fn sine(w: f64, k: usize) -> Vec<f64> {
    shifted(w, k, 0.0)
}

/// Of the polynomial with exactly the coefficients that `sine(40, 99)` has, by halving and Descartes' rule of signs in whole
/// numbers. (The last ones aren't multiples of pi/40: there the terms left out and the rounding of the coefficients count.)
const SINE_40: [f64; 14] = [
    0.0, 0.0785398163397435, 0.15707963267948877, 0.2356194490192376, 0.31415926535887984, 0.3926990817008029, 0.4712388980033868,
    0.5497787151323532, 0.6283185093745711, 0.7068589126574754, 0.7853855509347714, 0.8641824170339252, 0.9423280903446436, 0.9592118481217593,
];

#[test]
fn a_taylor_polynomial_of_a_sine() {
    near(&solve(&sine(40.0, 99), false).unwrap(), &SINE_40, 4e-15);
    // on the other side the same zeros; and the place of a zero in a long piece doesn't matter
    let both = solve(&sine(40.0, 99), true).unwrap();
    let at = both.iter().position(|&r| r == 0.0).unwrap();
    near(&both[at..at + 14], &SINE_40, 4e-15);
    let left: Vec<f64> = both[at - 13..=at].iter().rev().map(|r| -r).collect();
    near(&left, &SINE_40, 4e-15);
}

#[test]
fn a_zero_at_the_end_up_to_rounding() {
    // (u-1)(u-0.3): with these doubles the zero lies 8e-17 beyond 1
    near(&solve(&[1.0, -1.3, 0.3], false).unwrap(), &[0.3, 1.0], 1e-15);
}

#[test]
fn another_unit_changes_nothing() {
    // times 2^968 the coefficients are so large that sums of them would overflow
    let c = sine(40.0, 99);
    let large: Vec<f64> = c.iter().map(|v| v * 2f64.powi(968)).collect();
    let on = |c: &[f64], y| PPoly::new(c, &[0.0, 1.0], 99, 1).unwrap().solve(y, true, false, &mut || false).unwrap().concat();
    assert_eq!(on(&large, 0.5 * 2f64.powi(968)), on(&c, 0.5));
    let first = 0.5f64.asin() / 40.0;
    near(&on(&c, 0.5)[..3], &[first, std::f64::consts::PI / 40.0 - first, std::f64::consts::PI / 20.0 + first], 1e-14);
}

#[test]
fn zeros_of_a_derivative_can_be_uncertain() {
    // no value at an extremum is lost in rounding here, but the place of one of a derivative
    let want: Vec<f64> = (1..10).map(|k| (f64::from(k) * std::f64::consts::PI - 1.0) / 30.0).collect();
    near(&solve(&shifted(30.0, 128, 1.0), false).unwrap(), &want, 2e-4);
}

#[test]
fn a_double_zero_among_others() {
    // the product of (u - r), multiplied out in doubles: with these rounded coefficients the double zero 0.9 is two, 1e-4 apart
    let c = [
        1.0, -7.429000000000001, 24.922039, -49.831132718999996, 65.979915185808, -60.74120114526809, 39.67091282399154, -18.380859315804447,
        5.920830723146313, -1.2627872579459523, 0.16049144265736479, -0.009208278917533596,
    ];
    near(&solve(&c, false).unwrap(), &[0.43, 0.476, 0.5, 0.553, 0.595, 0.65, 0.708, 0.8, 0.9, 0.917], 1e-6);
}

#[test]
fn a_length_that_is_too_short_for_two_close_zeros() {
    // 128 bits can't tell the first two zeros apart. (These and those of the next test: mpmath, 120 digits, from exactly these doubles)
    let c = [
        394.3691577898056, -1098.8458572234554, 1148.1584437484894, -533.1928336839533, 92.85344043644639, -5.3737467996640794e-12, 7.774928510644949e-26,
    ];
    let got = solve(&c, false).unwrap();
    near(&got[..2], &[2.8934231336733365e-14, 2.8939195586456238e-14], 1e-28);
    // at the last place there is a minimum of 7.1e-14, and half a unit in the last place of each coefficient changes it by up to 8.0e-14: a double zero
    near(&got[2..], &[0.6960504529430644, 0.6963111741958457, 0.6969875505489413], 1e-10);
}

#[test]
fn close_to_zero_between_unclear_neighbours() {
    // near 2.9992 it comes close to 0 without a zero, beside the zero 3.0016
    let c = [
        1.8816764231589208e-06, -4.798274879055248e-05, 0.0005461565818218767, -0.0036592490982065747, 0.016021688766956258, -0.04811364883401922,
        0.10116745541838136, -0.14929147119341565, 0.1524972488888889, -0.10436102074074076, 0.044986635555555564, -0.010829300000000002, 0.00108108,
    ];
    let got = PPoly::new(&c, &[0.0, 3.0], 12, 1).unwrap().roots(true, true, &mut || false).unwrap().concat();
    let want = [0.3, 0.6, 0.9, 1.2000000000027189, 1.499999999981673, 2.100000000347054, 2.699999977071069, 3.0015679014340899, 3.299999973578018, 3.9000000004215041];
    near(&got, &want, 1e-7);
}

#[test]
fn chebyshev_polynomials() {
    // T_n(2x - 1): zeros at (1 + cos((2k-1) pi / 2n)) / 2, whole coefficients, which doubles hold up to n = 22
    let (mut a, mut b) = (vec![1i64], vec![-1i64, 2]);
    for n in 2..=22 {
        let mut c = vec![0i64; n + 1];
        for (i, x) in b.iter().enumerate() {
            c[i + 1] += 4 * x;
            c[i] -= 2 * x;
        }
        for (i, x) in a.iter().enumerate() {
            c[i] -= x;
        }
        (a, b) = (b, c);
        let c: Vec<f64> = b.iter().rev().map(|&x| x as f64).collect();
        let want: Vec<f64> = (1..=n).rev().map(|k| 0.5 + 0.5 * ((2 * k - 1) as f64 * std::f64::consts::PI / (2 * n) as f64).cos()).collect();
        for beyond in [false, true] {
            near(&solve(&c, beyond).unwrap(), &want, 1e-5);
        }
    }
}

#[test]
fn derivatives_that_would_overflow() {
    // sin(25u) to degree 120, and u^800, whose derivatives reach 800!
    let mut c = vec![0.0; 801];
    c[0] = 1.0;
    c[680..].copy_from_slice(&sine(25.0, 120));
    let r = solve(&c, false).unwrap();
    near(&r[..8], &(0..8).map(|i| f64::from(i) * std::f64::consts::PI / 25.0).collect::<Vec<_>>(), 1e-8);
    // between 7 pi/25 and 1 the power comes up from 0 to 1: sin(25u) = -u^800
    assert!(r.len() == 9 && ((25.0 * r[8]).sin() + r[8].powi(800)).abs() < 1e-6 && r[8] > 0.99, "{r:?}");
}

#[test]
fn a_long_search_asks_whether_to_stop() {
    // (of degree 511 with 512^3 * 32 = 2^37 operations, a multiple of what 32 bits hold: how often it asks can't depend on such a product)
    for (degree, most) in [(100, usize::MAX), (511, 20)] {
        let p = PPoly::new(&sine(40.0, degree), &[0.0, 1.0], degree, 1).unwrap();
        let ask = |after: usize| {
            let mut n = 0;
            let r = p.roots(true, false, &mut || {
                n += 1;
                n > after
            });
            (r.map(|r| r[0].len()), n)
        };
        let (r, n) = ask(most);
        assert!(if most == usize::MAX { r == Ok(14) && n > 500 } else { (r, n) == (Err(Error::Cancelled), most + 1) }, "{n}");
        for after in [0, 1, 7] {
            assert_eq!(ask(after), (Err(Error::Cancelled), after + 1));
        }
    }
}

/// The product of (a x - b)^m with whole numbers, the highest power first; all coefficients are doubles.
fn product(factors: &[(i128, i128, usize)]) -> Vec<f64> {
    let mut c = vec![1i128];
    for &(a, b, m) in factors {
        for _ in 0..m {
            c.push(0);
            for i in (0..c.len()).rev() {
                c[i] = a * c[i] - if i > 0 { b * c[i - 1] } else { 0 };
            }
        }
    }
    let doubles: Vec<f64> = c.iter().map(|&v| v as f64).collect();
    assert!(doubles.iter().zip(&c).all(|(&d, &v)| d as i128 == v), "not exact");
    doubles
}

/// T_n(2x - 1), the highest power first; all coefficients are doubles.
fn chebyshev(n: usize) -> Vec<f64> {
    let (mut a, mut b) = (vec![1i128], vec![2i128, -1]);
    for _ in 1..n {
        let mut c: Vec<i128> = b.iter().map(|v| 4 * v).chain([0]).collect();
        b.iter().enumerate().for_each(|(i, v)| c[i + 1] -= 2 * v);
        a.iter().enumerate().for_each(|(i, v)| c[i + 2] -= v);
        (a, b) = (b, c);
    }
    assert!(b.iter().all(|&v| v as f64 as i128 == v), "not exact");
    b.iter().map(|&v| v as f64).collect()
}

#[test]
fn double_zeros_of_large_coefficients() {
    // T_28(2x-1) is -1 at (1 + cos((2k-1) pi/28))/2 and 1 at (1 + cos(2k pi/28))/2, each but 0 and 1 a double zero of the difference.
    // At most extrema and their neighbours the difference is below what the last places of the coefficients can change
    let c = chebyshev(28);
    let at = |k: usize| 0.5 + 0.5 * (k as f64 * std::f64::consts::PI / 28.0).cos();
    for (y, first) in [(-1.0, 1), (1.0, 0)] {
        let want: Vec<f64> = (first..29).step_by(2).rev().map(at).collect();
        for beyond in [false, true] {
            let got = PPoly::new(&c, &[0.0, 1.0], 28, 1).unwrap().solve(y, true, beyond, &mut || false).unwrap().concat();
            near(&got, &want, 1e-14);
        }
    }
}

#[test]
fn a_fourfold_zero_beside_a_tenfold_one() {
    near(&solve(&product(&[(1, 0, 2), (5, 2, 10), (10, 7, 4)]), false).unwrap(), &[0.0, 0.4, 0.7], 1e-14);
    near(&solve(&product(&[(10, 3, 2), (5, 2, 10), (5, 4, 4)]), true).unwrap(), &[0.3, 0.4, 0.8], 1e-14);
}

#[test]
fn a_zero_at_the_right_end_as_far_as_doubles_can_tell() {
    // 3/10 is 1.1e-17 above the double 0.3: by the coefficients alone these have no zero in the piece, or none at its end
    let on = |c: &[f64], beyond| PPoly::new(c, &[0.0, 0.3], c.len() - 1, 1).unwrap().roots(true, beyond, &mut || false).unwrap().concat();
    near(&on(&product(&[(8, 3, 2), (10, 3, 2), (4, 1, 4), (2, 1, 2)]), false), &[0.25, 0.3], 1e-14);
    // once, not a second time beside it or from the other side
    near(&on(&product(&[(10, 3, 5)]), true), &[0.3], 1e-14);
    near(&on(&product(&[(10, 3, 4), (5, 1, 6)]), true), &[0.2, 0.3], 1e-14);
    near(&on(&product(&[(10, 3, 6), (2, 1, 1), (5, 1, 2)]), false), &[0.2, 0.3], 1e-14);
}

#[test]
fn a_zero_one_length_to_the_left() {
    // the same at -0.3, where the search to the left is divided
    let on = |c: &[f64]| PPoly::new(c, &[0.0, 0.3], c.len() - 1, 1).unwrap().roots(true, true, &mut || false).unwrap().concat();
    near(&on(&product(&[(8, -3, 2), (10, -3, 2), (4, -1, 4), (2, -1, 2)])), &[-0.5, -0.375, -0.3, -0.25], 1e-8);
    near(&on(&product(&[(10, -3, 5)])), &[-0.3], 1e-14);
    near(&on(&product(&[(10, -3, 4), (5, -1, 6)])), &[-0.3, -0.2], 1e-14);
}

#[test]
fn the_place_of_a_small_zero() {
    // u (5u - 2)^10 = 1e-24 at 1e-24/1024: with 128 bits the errors are larger than what the last places of the coefficients
    // change there, and the place would be wrong from the 5th digit on
    let got = PPoly::new(&product(&[(1, 0, 1), (5, 2, 10)]), &[0.0, 1.0], 11, 1).unwrap().solve(1e-24, true, false, &mut || false).unwrap().concat();
    assert!(got.len() == 3 && (got[0] / (1e-24 / 1024.0) - 1.0).abs() < 1e-15, "{got:?}");
}

#[test]
fn a_zero_at_the_right_end_with_rounded_coefficients() {
    // (u - 1)^3 (u - 0.6)^3 from 0.6 on, in u - 0.6: with these doubles the value at the end is only rounding, and that counts as a zero, once
    let (h, x) = (1.0 - 0.6, [0.0, 0.6, 1.0]);
    let right = [1.0, -3.0 * h, 3.0 * h * h, -h * h * h, 0.0, 0.0, 0.0];
    let left = [1.0, -4.8, 9.48, -9.856, 5.688, -1.728, 0.216];
    let c: Vec<f64> = left.iter().zip(&right).flat_map(|(&l, &r)| [l, r]).collect();
    for beyond in [false, true] {
        let got = PPoly::new(&c, &x, 6, 1).unwrap().roots(true, beyond, &mut || false).unwrap().concat();
        assert!(got.iter().filter(|r| (*r - 1.0).abs() < 1e-3).count() == 1, "{got:?}");
    }
}
