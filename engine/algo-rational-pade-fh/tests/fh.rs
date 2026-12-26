use pade_fh::*;
type Real = FloaterHormann<f64>;
fn no() -> bool {
    false
}
fn o(d: usize) -> FhOptions {
    FhOptions { d, ..Default::default() }
}
fn one(x: &[f64], y: &[f64], d: usize) -> Real {
    Real::new(x, y, 1, &o(d), &no).unwrap()
}
fn at(f: &Real, z: f64) -> f64 {
    f.eval(&[z], &no).unwrap()[0]
}
fn grid(n: usize, a: f64, b: f64) -> Vec<f64> {
    (0..=n).map(|k| a + (b - a) * k as f64 / n as f64).collect()
}

#[test]
fn uniform_weights_of_the_paper() {
    let want: [&[f64]; 5] = [&[1.0, 1.0, 1.0, 1.0], &[1.0, 2.0, 2.0, 2.0], &[1.0, 3.0, 4.0, 4.0], &[1.0, 4.0, 7.0, 8.0], &[1.0, 5.0, 11.0, 15.0]];
    let fact = [1.0, 1.0, 2.0, 6.0, 24.0];
    for d in 0..5 {
        let f = one(&grid(12, 0.0, 12.0), &[0.0; 13], d);
        let s = 2f64.powi(f.weights_exponent() as i32) * fact[d];
        for k in 0..=12 {
            let w = f.weights()[k] * s;
            let v = want[d][k.min(12 - k).min(3)];
            let v = if d == 4 && (4..=8).contains(&k) { 16.0 } else { v };
            assert!((w.abs() - v).abs() < 1e-13 && (w > 0.0) == ((k + d) % 2 == 0), "d {d} k {k}: {w} {v}");
        }
    }
}
#[test]
fn runge_errors_of_the_paper() {
    // Table 1: d = 3 on [-5, 5]
    for (n, want) in [(10, 6.9e-2), (20, 2.8e-3), (40, 4.3e-6), (80, 5.1e-8), (160, 3.0e-9), (320, 1.8e-10)] {
        let x = grid(n, -5.0, 5.0);
        let g = |x: f64| 1.0 / (1.0 + x * x);
        let f = one(&x, &x.iter().map(|x| g(*x)).collect::<Vec<_>>(), 3);
        let z = grid(10007, -5.0, 5.0);
        let e = f.eval(&z, &no).unwrap().iter().zip(&z).fold(0.0, |s, (v, z)| f64::max(s, (v - g(*z)).abs()));
        assert!((e / want - 1.0).abs() < 0.03, "{n}: {e:e} {want:e}");
    }
}
#[test]
fn polynomials_are_reproduced() {
    // (nodes for which the values are exact doubles: far away the rounding of the data would grow with |z|^d)
    let x = [-1.0, -0.75, 0.125, 0.375, 0.5, 1.25, 2.0];
    let g = |x: f64, d: usize| (0..=d).fold(0.0, |s, k| s * x + (k as f64 - 1.5));
    for d in 0..7 {
        let f = one(&x, &x.map(|x| g(x, d)), d);
        for z in [-30.0, -1.01, -0.9, 0.4000001, 1.0, 1.9, 2.5, 1e4] {
            let (v, w) = (at(&f, z), g(z, d));
            assert!((v - w).abs() < 1e-12 * w.abs().max(1.0), "d {d} z {z}: {v} {w}");
        }
        // d'(x) of the last one
        if d == 1 {
            let e = f.derivative(&[0.0, 0.1, 5.0, 1e3], 1, &no).unwrap();
            assert!(e.iter().all(|v| (v + 1.5).abs() < 1e-12), "{e:?}");
        }
        if d == 6 {
            let e = f.derivative(&[0.0, 0.1, 5.0, 40.0], 6, &no).unwrap();
            assert!(e.iter().all(|v| (v + 1.5 * 720.0).abs() < 1e-7), "{e:?}");
        }
    }
}
#[test]
fn nodes_and_their_neighbours() {
    let x = grid(20, 0.0, 1.0);
    let y: Vec<f64> = x.iter().map(|x| (7.0 * x).sin()).collect();
    for d in [0, 1, 3, 20] {
        let f = one(&x, &y, d);
        assert_eq!(f.eval(&x, &no).unwrap(), y);
        for k in 0..=20 {
            for z in [f64::from_bits(x[k].to_bits() + 1), if k > 0 { f64::from_bits(x[k].to_bits() - 1) } else { -5e-324 }] {
                assert!((at(&f, z) - y[k]).abs() < 1e-13 * if d == 20 { 1e3 } else { 1.0 }, "{d} {k} {z}");
            }
        }
    }
    // the derivative is continuous there
    let f = one(&x, &y, 4);
    for k in [0, 7, 20] {
        for order in 1..4 {
            let v = f.derivative(&[x[k], x[k] + 1e-15, x[k] - 1e-15, x[k] + 1e-9], order, &no).unwrap();
            let size = v[0].abs() + 7f64.powi(order as i32);
            assert!(v.iter().all(|w| (w - v[0]).abs() < 1e-6 * size), "{k} {order} {v:?}");
        }
        assert!((f.derivative(&[x[k]], 1, &no).unwrap()[0] - 7.0 * (7.0 * x[k]).cos()).abs() < 5e-2);
}
}
#[test]
fn derivatives_against_the_nodes_formula() {
    let x = [0.0, 0.3, 1.0, 1.7, 2.0];
    let y = [1.0, -2.0, 0.5, 3.0, -1.0];
    for d in 0..5 {
        let f = one(&x, &y, d);
        let w = f.weights();
        for i in 0..5 {
            let want: f64 = (0..5).filter(|j| *j != i).map(|j| w[j] / w[i] * (y[j] - y[i]) / (x[i] - x[j])).sum();
            assert!((f.derivative(&[x[i]], 1, &no).unwrap()[0] - want).abs() < 1e-12 * (1.0 + want.abs()));
        }
    }
    // constants: exactly 0
    assert_eq!(one(&x, &[0.1; 5], 2).derivative(&[0.0, 0.2, 5.0], 3, &no).unwrap(), [0.0; 3]);
}
#[test]
fn order_of_the_input() {
    let (x, y) = ([3.0, 0.0, 2.0, 1.0], [30.0, 5.0, 20.0, 10.0]);
    let f = one(&x, &y, 2);
    assert_eq!(f.nodes(), [0.0, 1.0, 2.0, 3.0]);
    assert_eq!(f, one(&[0.0, 1.0, 2.0, 3.0], &[5.0, 10.0, 20.0, 30.0], 2));
    assert_eq!(at(&f, 2.0), 20.0);
}
#[test]
fn repeated_nodes_and_bad_values() {
    let x = [1.0, 0.0, 1.0, 2.0, -0.0];
    let y = [7.0, 1.0, 8.0, 3.0, 9.0];
    assert_eq!(Real::new(&x, &y, 1, &o(1), &no), Err(Error::RepeatedNode(2)));
    let f = Real::new(&x, &y, 1, &FhOptions::scipy(1), &no).unwrap();
    assert_eq!((f.nodes(), at(&f, 1.0), at(&f, 0.0)), (vec![0.0, 1.0, 2.0], 7.0, 1.0));
    let y = [1.0, f64::NAN, 2.0, 3.0, 4.0, f64::INFINITY]; // 3 x 2
    let x = [0.0, 1.0, 2.0];
    assert_eq!(Real::new(&x, &y, 2, &o(0), &no), Err(Error::NonFinite(1)));
    let f = Real::new(&x, &y, 2, &FhOptions::scipy(0), &no).unwrap();
    assert_eq!((f.nodes(), f.eval(&[9.0], &no).unwrap()), (vec![1.0], vec![2.0, 3.0]));
    assert_eq!(Real::new(&x, &y, 2, &FhOptions::scipy(2), &no), Err(Error::BadDegree { d: 2, nodes: 1 }));
    assert_eq!(Real::new(&[0.0], &[f64::NAN], 1, &FhOptions::scipy(0), &no), Err(Error::Empty));
    assert_eq!(Real::new(&[], &[], 1, &o(0), &no), Err(Error::Empty));
    assert_eq!(Real::new(&[f64::NAN], &[1.0], 1, &FhOptions::scipy(0), &no), Err(Error::NonFinite(0)));
    assert_eq!(Real::new(&[0.0], &[1.0], 1, &o(1), &no), Err(Error::BadDegree { d: 1, nodes: 1 }));
    assert_eq!(Real::new(&[0.0], &[1.0], 2, &o(0), &no), Err(Error::Shape));
    assert_eq!(Real::new(&[0.0], &[], usize::MAX, &o(0), &no), Err(Error::Shape));
}
#[test]
fn one_node_no_columns_no_points() {
    let f = one(&[2.0], &[5.0], 0);
    assert_eq!(f.eval(&[2.0, 0.0, 1e300, f64::INFINITY], &no).unwrap(), [5.0; 4]);
    assert_eq!(f.derivative(&[2.0, 0.0], 1, &no).unwrap(), [0.0, 0.0]);
    assert_eq!(f.eval(&[], &no).unwrap(), []);
    let f = Real::new(&[0.0, 1.0], &[], 0, &o(1), &no).unwrap();
    assert_eq!((f.eval(&[0.5], &no).unwrap(), f.derivative(&[0.5], 1, &no).unwrap()), (vec![], vec![]));
}
#[test]
fn several_columns_and_complex_values() {
    let x = grid(9, 0.0, 3.0);
    let u: Vec<f64> = x.iter().map(|x| x.sin()).collect();
    let v: Vec<f64> = x.iter().map(|x| x.exp()).collect();
    let both: Vec<f64> = u.iter().zip(&v).flat_map(|(a, b)| [*a, *b]).collect();
    let f = Real::new(&x, &both, 2, &o(3), &no).unwrap();
    let z = [0.1, 1.0, 2.9, 4.0, 100.0, -7.0];
    let (a, b) = (one(&x, &u, 3), one(&x, &v, 3));
    let near = |x: f64, y: f64| (x - y).abs() <= 1e-14 * y.abs().max(1.0);
    for k in 0..3 {
        let (w, a, b) = (f.derivative(&z, k, &no).unwrap(), a.derivative(&z, k, &no).unwrap(), b.derivative(&z, k, &no).unwrap());
        for i in 0..z.len() {
            assert!(near(w[2 * i], a[i]) && near(w[2 * i + 1], b[i]));
        }
    }
    let c: Vec<C64> = u.iter().zip(&v).map(|(a, b)| C64::new(*a, *b)).collect();
    let g = Real::new_complex_values(&x, &c, 1, &o(3), &no).unwrap();
    assert_eq!((g.cols(), g.d()), (2, 3));
    assert_eq!(g, f);
    // complex points: z^3 is reproduced, and its derivative
    let w = one(&x, &x.iter().map(|x| x * x * x).collect::<Vec<_>>(), 3).to_complex();
    let p = C64::new(0.5, 0.2);
    for (v, t) in [(w.eval(&[p], &no).unwrap()[0], p * p * p), (w.derivative(&[p], 1, &no).unwrap()[0], C64::new(3.0, 0.0) * p * p)] {
        let r = v - t;
        assert!(r.re.abs() + r.im.abs() < 1e-13, "{v:?} {t:?}");
    }
}
#[test]
fn complex_nodes() {
    // d = N - 1 is the interpolating polynomial, whatever the nodes: z^2 is reproduced (SciPy's |x_k - x_j| gives something else)
    let sq = |z: C64| z * z;
    let x = [C64::new(0.0, 0.0), C64::new(1.0, 0.0), C64::new(0.0, 1.0), C64::new(1.0, 1.5)];
    let y = x.map(sq);
    let z = C64::new(0.3, 0.4);
    for order in [NodeOrder::Given, NodeOrder::Lexicographic] {
        for d in 2..4 {
            let f = FloaterHormann::<C64>::new(&x, &y, 1, &FhOptions { d, order, ..Default::default() }, &no).unwrap();
            let e = f.eval(&[z, x[2]], &no).unwrap();
            let r = e[0] - sq(z);
            assert!(r.re.abs() + r.im.abs() < 1e-15 * 8.0 && e[1] == y[2]);
            let r = f.derivative(&[z], 1, &no).unwrap()[0] - (z + z);
            assert!(r.re.abs() + r.im.abs() < 1e-14);
        }
    }
    let f = FloaterHormann::<C64>::new(&x, &y, 1, &FhOptions::scipy(1), &no).unwrap();
    assert_eq!(f.nodes(), [x[0], x[2], x[1], x[3]]);
    assert_eq!(FloaterHormann::<C64>::new(&[x[0], x[1], x[0]], &y[..3], 1, &o(1), &no), Err(Error::RepeatedNode(2)));
}
#[test]
fn no_overflow() {
    // many nodes, d = n: weights over 2^1000 apart
    for n in [1200, 3000] {
        let x = grid(n, 0.0, 1.0);
        let f = one(&x, &vec![2.0; n + 1], n);
        assert!(f.weights().iter().all(|w| w.is_finite()) && f.weights().iter().any(|w| w.abs() >= 1.0));
        for z in [0.5 + 1e-5, 1e-5, 0.0, 1.0] {
            assert!((at(&f, z) - 2.0).abs() < 1e-12);
        }
    }
    // extreme sizes of nodes and values
    for s in [1e-310, 1e-160, 1e160, 1e307] {
        let x = [0.0, 1.0, 2.0, 3.0, 4.0].map(|x| x * s);
        for t in [1e-310, 1.0, 1e300] {
            let f = one(&x, &[0.0, 1.0, 2.0, 3.0, 4.0].map(|x| x * t), 3);
            let v = at(&f, 1.5 * s);
            assert!((v / t - 1.5).abs() < 1e-13, "{s} {t} {v}");
            if t == 1.0 && s != 1e-310 {
                let v = f.derivative(&[1.5 * s, s], 1, &no).unwrap();
                assert!(v.iter().all(|v| (v * s - 1.0).abs() < 1e-13), "{s} {v:?}");
            }
        }
    }
    // values as given at the nodes, however far apart in size
    let y = [1e300, 1e-300, 5e-324];
    assert_eq!(one(&[0.0, 1.0, 2.0], &y, 1).eval(&[0.0, 1.0, 2.0], &no).unwrap(), y);
    // nodes that can't be scaled together exactly
    assert_eq!(Real::new(&[1e-310, 1e300], &[1.0, 2.0], 1, &o(1), &no), Err(Error::Range));
    // a point closer to a node than 1/f64::MAX
    let f = one(&[0.0, 1.0, 2.0, 3.5], &[0.0, 1.0, 2.0, 3.5], 1);
    assert!((at(&f, 1e-310) / 1e-310 - 1.0).abs() < 1e-12);
}
#[test]
fn points_at_infinity_and_nan() {
    let f = one(&[0.0, 1.0, 2.0], &[1.0, 5.0, 2.0], 0);
    assert_eq!(f.eval(&[f64::INFINITY, f64::NEG_INFINITY], &no).unwrap(), [-2.0, -2.0]);
    assert!(f.eval(&[f64::NAN], &no).unwrap()[0].is_nan());
    let f = one(&[0.0, 1.0, 2.0], &[1.0, 5.0, 2.0], 1);
    assert!(f.eval(&[f64::INFINITY], &no).unwrap()[0].is_nan() && f.derivative(&[f64::INFINITY], 1, &no).unwrap()[0].is_nan());
    assert_eq!(f.eval_with_bound(&[f64::INFINITY], &no).unwrap().1, [f64::INFINITY]);
}
#[test]
fn far_away() {
    // f = x^2 has the interpolant x^2 for d >= 2, however far out (the plain formula has no correct digit at 1e7)
    let x = grid(16, 0.0, 1.0);
    let f = one(&x, &x.iter().map(|x| x * x).collect::<Vec<_>>(), 3);
    for z in [-1e7, 1e3, 1e7, 1e30] {
        assert!((at(&f, z) / (z * z) - 1.0).abs() < 1e-14, "{z} {}", at(&f, z));
        let v = f.derivative(&[z], 1, &no).unwrap()[0];
        assert!((v / (2.0 * z) - 1.0).abs() < 1e-14, "{z} {v}");
    }
}
#[test]
fn limits() {
    let f = one(&[0.0, 1.0], &[1.0, 2.0], 1);
    assert!(f.derivative(&[0.3], 32, &no).is_ok());
    assert_eq!(f.eval(&[0.5], &|| true), Err(Error::Cancelled));
    assert_eq!(Real::new(&[0.0, 1.0], &[1.0, 2.0], 1, &o(1), &|| true), Err(Error::Cancelled));
}
#[test]
fn two_nodes_at_the_same_rounded_distance() {
    // z - 0 and z - 1e-20 are the same double: their terms cancel to 1e-20, and the third node's value is left
    let (x, y) = ([0.0, 1e-20, 1.0], [1.0, 1.0, 1f64.cos()]);
    for (x, y, z) in [(x, y, 0.05), (x, y, 0.01), ([-1.0, -1e-20, 0.0], [1f64.cos(), 1.0, 1.0], -0.05)] {
        let f = one(&x, &y, 0);
        let (v, e) = f.eval_with_bound(&[z], &no).unwrap();
        assert!((v[0] - 1f64.cos()).abs() <= e[0] && e[0] < 1e-13, "{v:?} {e:?}");
        assert!((at(&f, z) - 1f64.cos()).abs() < 1e-15);
        assert!(f.derivative(&[z], 1, &no).unwrap()[0].abs() < 1e-13);
    }
}
#[test]
fn ties_inside_and_outside() {
    // two of nodes at the same rounded distance: (nodes, values, d, z, the interpolant, its derivative or NaN)
    let nan = f64::NAN;
    let cases: [(&[f64], &[f64], usize, f64, f64, f64); 7] = [
        (&[0.0, 1e-9, 1e8, 1.05e8], &[1.0, 2.0, 3.0, 4.0], 0, 5e7, 4.0, -4.4e-7),
        (&[0.0, 1e-17, 1.0, 1.05], &[0.0, 1.0, 0.0, 0.0], 0, 0.5, 11.0, -64.0),
        (&[0.0, 1.0], &[0.0, 1.0], 0, 18014398509481984.0, 18014398509481984.0, nan),
        (&[0.0, 1.0], &[1.0, 0.0], 0, -18014398509481984.0, 18014398509481985.0, nan),
        (&[0.0, 1.0, 2.0, 3.0], &[1.0, 2.0, 0.0, 5.0], 0, 1e17, 3e17, nan),
        (&[0.0, 1.0, 2.0], &[1.0, 2.0, 0.0], 1, 1e17, -1.5e34, nan),
        (&[2.5, 2.5 + 1e-9], &[0.0, 1.0], 0, 1e8, 9.999998922596379e16, nan),
    ];
    for (x, y, d, z, r, r1) in cases {
        let f = one(x, y, d);
        let (v, e) = f.eval_with_bound(&[z], &no).unwrap();
        assert!((v[0] / r - 1.0).abs() < 1e-6 && (v[0] - r).abs() <= e[0] + 1e-15 * r.abs(), "{x:?} {z}: {v:?} {e:?} {r}");
        assert!((at(&f, z) / r - 1.0).abs() < 1e-6, "{x:?} {z}");
        let g = f.derivative(&[z], 1, &no).unwrap()[0];
        assert!(r1.is_nan() || (g / r1 - 1.0).abs() < 1e-2, "{x:?} {z}: {g} {r1}");
    }
}
#[test]
fn no_bound_without_a_proof() {
    // nodes above 2^500 are scaled, and so is z: it can fall onto a node, or lose digits
    let f = one(&[0.0, 1e300, 2e300], &[1.0, 2.0, 5.0], 1);
    let (_, e) = f.eval_with_bound(&[5e-324, 0.0, 1e300, 1.5e300, f64::NAN, f64::INFINITY], &no).unwrap();
    assert!(e[0] == f64::INFINITY && e[1] == 0.0 && e[2] == 0.0 && e[3] < 1e-13 && e[4] == f64::INFINITY && e[5] == f64::INFINITY, "{e:?}");
}
#[test]
fn far_from_a_tight_cluster() {
    // the 23rd divided differences are above 1e308, the value is not
    let x: Vec<f64> = (0..25).map(|k| 1.0 + k as f64 * f64::EPSILON).collect();
    let y: Vec<f64> = (0..25).map(|k| [1.0, -0.5, 0.25][k % 3]).collect();
    assert!(at(&one(&x, &y, 23), 1.0 + 5e-10).is_finite());
}
#[test]
fn every_long_call_can_be_stopped() {
    let x: Vec<f64> = (0..200_000).map(|k| k as f64).collect();
    let yes = || true;
    assert_eq!(Real::new(&x, &x, 1, &o(0), &yes).unwrap_err(), Error::Cancelled);
    let f = one(&x[..20_000], &x[..20_000], 50);
    for z in [-1e6, 0.5] {
        let looks = std::cell::Cell::new(0);
        let count = || { looks.set(looks.get() + 1); false };
        f.derivative(&[z], 32, &count).unwrap();
        assert!(looks.get() > 1, "{z}");
    }
}
#[test]
fn outside_nodes_over_many_decades() {
    // the products of the far form don't fit a double, those of 3.5 do
    let x = [-1e-60, 0.0, 1e-50, 1e100];
    let f = one(&x, &[1.0, 2.0, 3.0, 4.0], 1);
    for (z, r) in [(3e100, 2.0e160), (-3e100, -4.0e160)] {
        assert!((at(&f, z) / r - 1.0).abs() < 1e-8, "{z} {}", at(&f, z));
        assert!((f.derivative(&[z], 1, &no).unwrap()[0] / 1e60 - 1.0).abs() < 1e-8);
    }
    let x: Vec<f64> = (-10..=10).map(|k| 10f64.powi(10 * k)).collect();
    let y: Vec<f64> = x.iter().map(|x| x.log10()).collect();
    let f = one(&x, &y, 1);
    let z = [2e100, 1e101, -1e100, -1e103];
    let (v, e) = f.eval_with_bound(&z, &no).unwrap();
    for (i, z) in z.iter().enumerate() {
        let w = at(&f, *z);
        assert!(w.is_nan() || (w - v[i]).abs() <= 1e3 * e[i], "{z} {w} {} {}", v[i], e[i]);
    }
    // a constant is that constant everywhere
    let f = one(&x, &[7.0; 21], 3);
    assert_eq!(f.eval(&[1e308, -1e200, 3.0, f64::INFINITY], &no).unwrap(), [7.0; 4]);
    assert_eq!(f.derivative(&[1e200, 3.0], 2, &no).unwrap(), [0.0; 2]);
}
#[test]
fn between_nodes_over_many_decades() {
    // (exact values: tools/far.py) f at the nearest node is much larger than the result: once no digit was left
    let f = one(&[-0.006934108593427064, -0.0009526594184466497, 1.5284365865697262e+48], &[-2.384314497602374e-09, -3.777250575532947e-21, -306113568877.4425], 2);
    let z = 1.1578723980418117e+48;
    let (v, e) = f.eval_with_bound(&[z], &no).unwrap();
    assert!((at(&f, z) / 1.1190096851634565e+41 - 1.0).abs() < 1e-12 && (v[0] - 1.1190096851634565e+41).abs() <= e[0] && e[0] < 1e30, "{v:?} {e:?}");
    // the denominator is tiny next to the weights: a quotient underflowed, and the bound was wrong
    let x = [-4.4053838363638857e+70, 4.0347142416184767e-78, 1.3404371423059148e-34, 0.5012533158067345, 741366.3975812474, 3.9163176343549963e+61];
    let y = [-11186658612.184786, 5.124264980216413e-10, -2.2957734462171247e-05, -5.175691853983653e+17, 2.4887418163723223e+19, -9.376932095269158e+16];
    let f = one(&x, &y, 4);
    let (v, e) = f.eval_with_bound(&[-2.3213677680759124e+70], &no).unwrap();
    assert!((v[0] - 1.6166548674483776e+243).abs() <= e[0] && e[0] < 1e231, "{v:?} {e:?}");
    // about 3e318: no double, so no finite bound
    let f = one(&[-9.160419702529908e-15, 9.864122066646814e-11], &[3.796703815460205e299, 1.1875300668179989e299], 1);
    assert!(f.eval_with_bound(&[-1071201451.1227608], &no).unwrap().1[0] == f64::INFINITY);
}
#[test]
fn next_to_a_node_with_wild_values() {
    // the other node's term is all there is: r = z f_1 + ..., not f_0
    let f = one(&[0.0, 2.0], &[1e-280, 1e290], 1);
    let z = 1.5e-323;
    assert!((at(&f, z) / (z * 0.5e290) - 1.0).abs() < 1e-14, "{}", at(&f, z));
}
#[test]
fn a_derivative_where_the_nearest_value_is_the_largest() {
    // (exact value: tools/exact.py) 24 nodes over 6 decades, d = 8: f_i is 1e5 times the values that count
    let x: Vec<f64> = (0..24).map(|i| 10f64.powf(-3.0 + 6.0 * i as f64 / 23.0)).collect();
    let y: Vec<f64> = x.iter().map(|x| (3.0 * x).sin() + x * x).collect();
    let r = one(&x, &y, 8).derivative(&[481.4862664332886], 1, &no).unwrap()[0];
    // it is 1.6e15; rounding the data moves it by its own size, so no digit is certain (once it was 4e22)
    assert!(r.is_nan() || r.abs() < 1e16, "{r}");
    // where there are digits they stay: near the lower end, r' = 3 cos 3x + 2x
    let r = one(&x, &y, 8).derivative(&[2e-3], 1, &no).unwrap()[0];
    assert!((r - (3.0 * 6e-3f64.cos() + 4e-3)).abs() < 1e-4, "{r}");
}
#[test]
fn complex_points_far_away_and_nodes_over_300_decades() {
    let x: Vec<f64> = (0..20).map(|i| -1.0 + 2.0 * i as f64 / 19.0).collect();
    let y: Vec<f64> = x.iter().map(|x| x.exp()).collect();
    let f = one(&x, &y, 3);
    let g = f.to_complex();
    let v = g.eval(&[C64::new(0.3, 0.5), C64::new(7.0, 0.0), C64::new(20001.0, 0.0), C64::new(1e8, 1e8)], &no).unwrap();
    assert!((v[1].re / at(&f, 7.0) - 1.0).abs() < 1e-8 && v[0].re.is_finite());
    // no digit left: said so, as for real points
    assert!(v[2].re.is_nan() && v[3].re.is_nan(), "{v:?}");
    let o = FhOptions { d: 1, ..Default::default() };
    for x in [[1e-160, 1.0, 1e151], [1e-100, 1.0, 1e300]] {
        assert_eq!(FloaterHormann::<f64>::new(&x, &[1.0, 2.0, 3.0], 1, &o, &no).err(), Some(Error::Range));
    }
}
#[test]
fn derivatives_without_a_digit_are_nan() {
    // graded nodes, f(x) = x, r' = 1. At nodes whose weight is tiny next to the others' the sum cancels by up to 1e25
    let x: Vec<f64> = (0..14).map(|i| 16f64.powi(-i)).collect();
    let f = one(&x, &x, 3);
    let z: Vec<C64> = x.iter().map(|x| C64::new(*x, 0.0)).collect();
    let (a, b) = (f.derivative(&x, 1, &no).unwrap(), f.to_complex().derivative(&z, 1, &no).unwrap());
    // (errors up to the scale of SPEC.md 3.4, |f|/gap, are allowed)
    for (i, (a, b)) in a.iter().zip(&b).enumerate() {
        assert!(a.is_nan() || (a - 1.0).abs() < 3.0, "{i} {a}");
        assert!(b.re.is_nan() || (b.re - 1.0).abs() < 3.0, "{i} {b:?}");
    }
    assert!(a[0].is_nan() && b[0].re.is_nan() && (a[13] - 1.0).abs() < 1e-6 && (b[13].re - 1.0).abs() < 1e-6, "{a:?} {b:?}");
}
#[test]
fn complex_nodes_whose_weight_is_rounding() {
    // on a circle, in NumPy's order, d = 2: a weight nearly vanishes, and the computed one is a rounding error.
    // Beside such a node, and in the derivative at it, no digit is right: NaN. (Before, some finite number.)
    let x: Vec<C64> = (0..6).map(|k| C64::new((k as f64).cos(), (k as f64).sin())).collect();
    let y: Vec<C64> = (0..6).map(|k| C64::new(1.0 + k as f64, 0.5 - k as f64)).collect();
    let r = FloaterHormann::<C64>::new(&x, &y, 1, &FhOptions::scipy(2), &no).unwrap();
    let (x, w) = (r.nodes(), r.weights());
    let small: Vec<usize> = (0..6).filter(|k| w[*k].re.abs() + w[*k].im.abs() < 1e-14).collect();
    assert!(!small.is_empty(), "{w:?}");
    for k in small {
        assert!(r.eval(&[x[k]], &no).unwrap()[0].re >= 1.0); // (at the node: the value given)
        assert!(r.derivative(&[x[k]], 1, &no).unwrap()[0].re.is_nan());
        assert!(r.eval(&[C64::new(x[k].re, x[k].im + 2e-16)], &no).unwrap()[0].re.is_nan());
    }
    // away from them nothing is lost
    assert!(r.eval(&[C64::new(0.1, 0.2), C64::new(0.9, 0.1)], &no).unwrap().iter().all(|v| v.re.is_finite()));
}
#[test]
fn high_derivatives_just_outside_plain_nodes_are_given() {
    // nine nodes 1/2 apart, d = 8: r is the polynomial through x^8, so orders 9 and up are 0; and x^8 itself just outside
    let x: Vec<f64> = (0..9).map(|i| i as f64 / 2.0).collect();
    let y: Vec<f64> = x.iter().map(|x| x.powi(8)).collect();
    let r = one(&x, &y, 8);
    for z in [4.4, 4.3439, -0.3] {
        let gap = if z > 0.0 { z - 3.5 } else { 0.5 - z };
        for k in [1usize, 8, 20, 32] {
            let v = r.derivative(&[z], k, &no).unwrap()[0];
            let exact = if k > 8 { 0.0 } else { (0..k).fold(z.powi(8 - k as i32), |s, j| s * (8 - j) as f64) };
            let scale = (1..=k).fold(65536.0, |s, j| s * j as f64 / gap);
            assert!((v - exact).abs() < 1e-9 * scale, "{z} {k} {v} {exact}");
        }
    }
}

/// A column's values don't depend on what the others hold. (Once a difference below 1e-290 in one column took the far form away from all.)
#[test]
fn columns_do_not_influence_each_other() {
    let x: Vec<f64> = (0..161).map(|k| -40.0 + 0.5 * k as f64).collect();
    let a: Vec<f64> = x.iter().map(|t| 100.0 + t / 3.0).collect();
    let others: [&dyn Fn(f64) -> f64; 7] = [
        &|t| (-t * t / 2.0).exp(),
        &|t| if t == -40.0 { 1e300 } else { 1e-3 },
        &|t| if t == 40.0 { 1.0 } else { 0.0 },
        &|t| if t < 0.0 { 1e-300 } else { 1e300 },
        &|t| (t * 5.0).sin() * 1e150,
        &|_| 7.0,
        &|t| (17.0 * t).cos(),
    ];
    let z = [-1e9, -8040.0, -200.0, -40.7, -40.1, 3.3, 40.2, 40.6, 43.0, 80.0, 120.0, 200.0, 8040.0, 1e12];
    for d in 0..=8 {
        let mut before: Vec<Option<Vec<u64>>> = vec![None; 3];
        for b in others {
            // A second of three; the third column is B in the other direction
            let y: Vec<f64> = x.iter().zip(&a).flat_map(|(t, a)| [b(*t), *a, b(-t)]).collect();
            let f = Real::new(&x, &y, 3, &o(d), &no).unwrap();
            for (k, before) in before.iter_mut().enumerate() {
                let v = f.derivative(&z, k, &no).unwrap();
                let v: Vec<u64> = v.chunks(3).map(|r| r[1].to_bits()).collect();
                let old = before.get_or_insert_with(|| v.clone());
                assert_eq!(*old, v, "d = {d}, derivative {k}");
            }
        }
    }
    // the exact interpolant (rational arithmetic)
    let y: Vec<f64> = x.iter().zip(&a).flat_map(|(t, a)| [*a, (-t * t / 2.0).exp()]).collect();
    let v = Real::new(&x, &y, 2, &o(8), &no).unwrap().eval(&[80.0, 120.0], &no).unwrap();
    assert!((v[0] - 126.66888).abs() < 1e-5 && (v[2] - 140.275165738408).abs() < 1e-9, "{v:?}");
}

/// Many columns: their tables don't fit together, and are made a few at a time. That changes no bit, whatever the last group's size (once
/// it could be one column, which is summed in another order), and each column keeps its own scale, given values and constant.
#[test]
fn columns_beyond_the_size_of_one_table() {
    let n = 40_000;
    let x: Vec<f64> = (0..n).map(|i| i as f64 * 0.5 - 40.0).collect();
    let val = |i: usize, c: usize| -> f64 {
        let t = i as f64 / n as f64;
        match c % 7 {
            0 => 100.0 + x[i] / 3.0,
            1 => 1e300 * (1.0 + t / 7.0),
            2 => 0.1,
            3 => 1e-300 * (2.0 + (9.0 * t).sin()),
            4 => (-x[i] * x[i] / 2.0).exp(),
            5 => if i == 3 { 1e300 } else { 1.0 + t },
            _ => (i * 7919 % 1013) as f64 / 7.0,
        }
    };
    let z = [x[3], 0.2, 777.3, -40.1, -200.0, 1e7];
    let pairs: Vec<Real> = (0..7).map(|q| Real::new(&x, &(0..n).flat_map(|i| [val(i, q), (i % 5) as f64]).collect::<Vec<_>>(), 2, &o(7), &no).unwrap()).collect();
    // (46 columns' tables have 2^24 numbers: groups of 46 and 2, and of 46 and 47; each more would be a column alone)
    for (cols, k) in [(48, 1), (93, 0)] {
        let y: Vec<f64> = (0..n).flat_map(|i| (0..cols).map(move |c| (i, c))).map(|(i, c)| val(i, c)).collect();
        let v = Real::new(&x, &y, cols, &o(7), &no).unwrap().derivative(&z, k, &no).unwrap();
        for (q, pair) in pairs.iter().enumerate() {
            let w = pair.derivative(&z, k, &no).unwrap();
            for c in (q..cols).step_by(7) {
                for i in 0..z.len() {
                    let (a, b) = (v[i * cols + c], w[2 * i]);
                    assert!(a.to_bits() == b.to_bits() || a.is_nan() && b.is_nan(), "{cols} columns, column {c}, derivative {k}, z = {}: {a:e} {b:e}", z[i]);
                }
            }
        }
    }
}

/// One table has more than half of the room, so only one column's fits: still two or three are made together, for a column alone is summed
/// in another order. And every column's table is made once.
#[test]
fn two_columns_at_least_are_taken_together() {
    let (n, d) = (280_000, 28); // n (d + 2) > 2^23
    let x: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let val = |i: usize, c: usize| ((i * (7919 + 2 * c) + c) % 1013) as f64 / 7.0;
    let z: Vec<f64> = (0..50).map(|i| (i * 5599) as f64 + 1e-5 * (i % 7 + 1) as f64).chain([-20.0]).collect();
    let make = |cols: usize| {
        let y: Vec<f64> = (0..n).flat_map(|i| (0..cols).map(move |c| val(i, c))).collect();
        let f = Real::new(&x, &y, cols, &o(d), &no).unwrap();
        let looks = std::cell::Cell::new(0);
        let v = f.eval(&z, &|| { looks.set(looks.get() + 1); false }).unwrap();
        (v, looks.get())
    };
    let (all, looks) = make(5); // groups of 2 and 3
    let (two, once) = make(2);
    for (a, b) in all.chunks(5).zip(two.chunks(2)) {
        assert_eq!((a[0].to_bits(), a[1].to_bits()), (b[0].to_bits(), b[1].to_bits()));
    }
    // (a table takes d + 1 looks at `cancel`; the points' are counted by `once`)
    assert!(looks < 2 * once + 3 * (d + 1), "{looks} {once}");
}

/// No table is too large: right of 600,000 nodes, of which one column's table has 1.1 * 2^24 numbers, a polynomial comes back.
#[test]
fn a_large_table_is_made() {
    let n = 600_000;
    let x: Vec<f64> = (0..n).map(|i| i as f64 / 1024.0).collect();
    let f = one(&x, &x.iter().map(|t| 3.0 - 2.0 * t).collect::<Vec<_>>(), 28);
    let z = -1000.0;
    assert!((at(&f, z) - 2003.0).abs() < 1e-9, "{}", at(&f, z));
}

/// Derivatives of any order: Taylor coefficients of the exact interpolant (rational arithmetic), at a node with poles nearer than the
/// other nodes. (Where the poles are farther away, the coefficients are small next to M_k and lose their digits: SPEC.md 3.4.)
#[test]
fn high_derivatives() {
    let f = one(&grid(7, 0.0, 7.0), &[1.0, -2.0, 0.5, 3.0, 0.0, 1.0, 2.0, -1.0], 0);
    for (k, want) in [(8, -1.1618682484567902), (33, 0.028287446862824767), (40, -0.003993390922204754), (64, -0.00020764923018777443)] {
        let factorial = (1..=k).fold(1.0, |p, j| p * j as f64);
        let c = f.derivative(&[3.0], k, &no).unwrap()[0] / factorial;
        assert!((c / want - 1.0).abs() < 1e-10, "order {k}: {c:e} {want:e}");
    }
}
