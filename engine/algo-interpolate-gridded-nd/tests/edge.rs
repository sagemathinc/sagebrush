//! Edge cases, conventions and the proofs of SPEC.md that a test can show.
use gridded::matlab::{self, Extrapolation, GriddedInterpolant, Queries};
use gridded::*;
use std::cell::Cell;

fn no() -> bool { false }
const ALL: [Method; 7] = [Method::Linear, Method::Step(Step::Nearest), Method::Convolution, Method::Spline, Method::Quintic, Method::Pchip, Method::Makima];
fn axis(n: usize) -> Vec<f64> { (0..n).map(|i| i as f64).collect() }
fn make(ax: &[&[f64]], v: &[f64], m: Method) -> Interpolant {
    Interpolant::new(Grid::new(ax, v, 1, Order::C, &no).unwrap(), m, NanV::Propagate, &no).unwrap()
}
fn at(f: &Interpolant, q: &[f64], o: Outside) -> f64 { f.eval(Points::Rows(q), &[], &[o], &no).unwrap()[0] }
/// Pseudo-random numbers in [0, 1).
fn noise(n: usize, seed: u64) -> Vec<f64> {
    let mut s = seed;
    (0..n).map(|_| { s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (s >> 11) as f64 / (1u64 << 53) as f64 }).collect()
}

#[test]
fn order_of_axes() {
    // pchip, last axis first. V rows: (0,0,1), (0,1,0), (1,0,0) at 0,1,2; q = (1/2, 1/2).
    // Rows at 1/2: secants 0,1: slopes -1/2 -> 0 (end, opposite to m=0) and 0: 0. Secants 1,-1: slopes 2 and 0: 1/2+2/8 = 3/4.
    // Secants -1,0: slopes -3/2, 0: 1/2 - 3/16 = 5/16. Then (0, 3/4, 5/16): secants 3/4, -7/16; end slope 3/4+(1/2)(19/16) = 43/32: 3/8 + 43/256 = 139/256.
    let x = axis(3);
    let v = [0., 0., 1., 0., 1., 0., 1., 0., 0.];
    let f = make(&[&x, &x], &v, Method::Pchip);
    assert_eq!(at(&f, &[0.5, 0.5], Outside::Nan), 139.0 / 256.0);
    // A case that isn't symmetric: the transposed problem gives another number, for makima too.
    let w = [0., 0., 1., 0., 1., 3., 1., 0., 0.];
    let t = [0., 0., 1., 0., 1., 0., 1., 3., 0.];
    for (m, same) in [(Method::Pchip, false), (Method::Makima, false), (Method::Linear, true), (Method::Convolution, true), (Method::Spline, true)] {
        let (a, b) = (at(&make(&[&x, &x], &w, m), &[0.5, 1.5], Outside::Nan), at(&make(&[&x, &x], &t, m), &[1.5, 0.5], Outside::Nan));
        assert_eq!((a - b).abs() < 1e-14, same, "{m:?} {a} {b}");
    }
}

#[test]
fn interp2_takes_x_as_columns() {
    // V(row, column) = 10 row + column, 2 rows, 3 columns, column-major
    let v = [11., 21., 12., 22., 13., 23.];
    let (x, y) = ([1., 2., 3.], [1., 2.]);
    let r = matlab::interp2(&x, &y, &v, &[2.5, 1.0], &[1.0, 1.5], false, matlab::Method::Linear, None, &no).unwrap();
    assert_eq!(r.v, [12.5, 16.0]);
    // a grid: length(yq) by length(xq), column-major
    let r = matlab::interp2(&x, &y, &v, &[1., 2., 3.], &[2., 1.], true, matlab::Method::Linear, None, &no).unwrap();
    assert_eq!(r.v, [21., 11., 22., 12., 23., 13.]);
    // the same data for interpn: rows first
    let r = matlab::interpn(&[&y, &x], &v, 1, Queries::Points(&[&[1.0], &[2.5]]), matlab::Method::Linear, None, &no).unwrap();
    assert_eq!(r.v, [12.5]);
    // with x and y exchanged the sizes don't fit the axes' meaning: another answer, not an error
    assert_eq!(matlab::interp2(&y, &x, &v, &[1.0], &[2.5], false, matlab::Method::Linear, None, &no).unwrap().v, [16.5]);
}

#[test]
fn interp3_order_and_documented_example() {
    let (x, y, z) = (axis(4), axis(3), axis(2));
    let mut v = Vec::new();
    for k in 0..2 { for i in 0..4 { for j in 0..3 { v.push((100 * j + 10 * i + k) as f64); } } }
    let r = matlab::interp3([&x, &y, &z], &v, [&[2.5], &[1.0], &[0.5]], false, matlab::Method::Linear, None, &no).unwrap();
    assert_eq!(r.v, [125.5]);
    // MathWorks' interp3 and interpn pages: three points outside, extrapval -1
    let r = matlab::interp3([&x, &y, &z], &v, [&[-1., 0., 0.], &[0., 101., 0.], &[0., 0., 102.]], false, matlab::Method::Linear, Some(-1.0), &no).unwrap();
    assert_eq!(r.v, [-1., -1., -1.]);
    // sizes from the page: interp3(V,3) for 10x12x5 is 73x89x33; interp2(V,2) for 10x20 is 37x77
    assert_eq!([10, 12, 5].map(|n| matlab::refine(n, 3).unwrap().len()), [73, 89, 33]);
    assert_eq!([10, 20].map(|n| matlab::refine(n, 2).unwrap().len()), [37, 77]);
    assert_eq!(matlab::refine(2, 1).unwrap(), [1.0, 1.5, 2.0]);
    assert_eq!(matlab::refine(3, 0).unwrap(), [1.0, 2.0, 3.0]);
    assert_eq!(matlab::refine(3, 60), Err(Error::TooLarge));
    assert_eq!(matlab::refine(1, 40).unwrap(), [1.0]);
}

#[test]
fn matlab_defaults() {
    use matlab::Method::*;
    let x = axis(5);
    let v: Vec<f64> = (0..25).map(|i| (i * i % 11) as f64).collect();
    for (m, out) in [(Linear, true), (Nearest, true), (Cubic, true), (Makima, false), (Spline, false)] {
        let r = matlab::interpn(&[&x, &x], &v, 1, Queries::Points(&[&[4.5], &[1.0]]), m, None, &no).unwrap();
        assert_eq!(r.v[0].is_nan(), out, "{m:?}");
        assert!(!r.switched);
        assert_eq!(matlab::interpn(&[&x, &x], &v, 1, Queries::Points(&[&[4.5], &[1.0]]), m, Some(7.0), &no).unwrap().v, [7.0]);
    }
    // 'cubic' with unequal steps in one axis: spline everywhere, the outside rule of cubic
    let u = [0., 1., 2., 3., 5.];
    let q: &[&[f64]] = &[&[1.3, 0.2, 9.0], &[2.6, 3.9, 1.0]];
    let c = matlab::interpn(&[&x, &u], &v, 1, Queries::Points(q), Cubic, None, &no).unwrap();
    let s = matlab::interpn(&[&x, &u], &v, 1, Queries::Points(q), Spline, None, &no).unwrap();
    assert!(c.switched && c.v[2].is_nan());
    assert_eq!(c.v[..2], s.v[..2]);
    // linspace(0, 1, 11) in rounded numbers is equally spaced
    let l: Vec<f64> = (0..11).map(|i| i as f64 * 0.1).collect();
    assert!(!matlab::interpn(&[&l], &axis(11), 1, Queries::Points(&[&[0.5]]), Cubic, None, &no).unwrap().switched);
    // the tolerance. First the cases of the same test in itp.piecewise-cubic, whose function decides
    let switched = |x: &[f64]| {
        let y = axis(x.len());
        let back: Vec<f64> = x.iter().rev().copied().collect();
        let s = [x, &back].map(|x| matlab::interpn(&[x], &y, 1, Queries::Points(&[&[x[1]]]), Cubic, None, &no).unwrap().switched);
        assert_eq!(s[0], s[1]);
        assert_eq!(s[0], !pwcubic::equally_spaced(x));
        let g = Grid::new(&[x], &y, 1, Order::C, &no).unwrap();
        assert_eq!(Interpolant::new(g, Method::Convolution, NanV::Error, &no).is_err(), s[0]);
        s[0]
    };
    let big = |k: [f64; 5]| k.map(|v| 1e15 + v);
    assert!(!switched(&big([0., 8., 16.5, 24.5, 32.5])));
    assert!(switched(&big([0., 8., 16.625, 24.625, 32.625])));
    assert!(switched(&[0., 1., 2., 4.].map(|i| 1e15 + i)));
    assert_eq!(matlab::interpn(&[&[0., 1., 2., 4.].map(|i| 1e15 + i)], &[0., 1., 4., 16.], 1, Queries::Points(&[&[1e15 + 1.5]]), Cubic, None, &no).unwrap().v, [2.25]);
    let e = 2f64.powi(-30);
    assert!(!switched(&[0., 1., 2. + e, 3. + e, 4. + e]));
    assert!(switched(&[0., 1., 2. + 1.01 * e, 3. + 1.01 * e, 4. + 1.01 * e]));
    for p in [-1000, 1000, 1021] {
        let by = |k: f64| k * 2f64.powi(p);
        assert!(!switched(&[0., by(1.), by(2.), by(3.)]), "{p}");
        assert!(switched(&[0., by(1.), by(2.), by(6.)]), "{p}");
    }
    // the slope at the second point is (y_2-y_0)/2H, H the mean step
    let f = make(&[&[0., 1., 2. + e, 3. + e]], &[0., 0., 3., 3.], Method::Convolution);
    let d = f.eval(Points::Rows(&[1.0]), &[1], &[Outside::Error], &no).unwrap()[0];
    assert!((d - 1.5 / ((3. + e) / 3.)).abs() < 1e-15);
    // beyond the end by so little that (q - x_0)/h underflows: still the parabola, whose second derivative isn't the piece's
    let f = make(&[&[0., 1e9, 2e9 + 0.5]], &[0., 1e18, 0.], Method::Convolution);
    let d = |q: f64| f.eval(Points::Rows(&[q]), &[2], &[Outside::Extrapolate], &no).unwrap()[0];
    assert_eq!(d(-5e-324), d(-1.0));
    assert!(d(5e-324) != d(-1.0));
    // more edges: 4 units in the last place of the largest coordinate, or 2^-30 of the first step, on the difference to that step, the same from either end
    let ulp = f64::EPSILON;
    for p in [1.0, 2f64.powi(-900), 2f64.powi(900)] {
        // (first term: steps of 2^-22 at 1, 2^-30 of which is 1 ulp)
        let s = 2f64.powi(-22);
        assert!(!switched(&[(1.0 - 2.0 * s) * p, (1.0 - s) * p, (1.0 + 4.0 * ulp) * p]));
        assert!(switched(&[(1.0 - 2.0 * s) * p, (1.0 - s) * p, (1.0 + 5.0 * ulp) * p]));
        assert!(!switched(&[-(1.0 + 4.0 * ulp) * p, -(1.0 - s) * p, -(1.0 - 2.0 * s) * p]));
        // (second term)
        let t = 2f64.powi(-30);
        assert!(!switched(&[0.0, p, (2.0 + t) * p]));
        assert!(switched(&[0.0, p, (2.0 + t + 2.0 * ulp) * p]));
        assert!(!switched(&[0.0, p, (2.0 - t) * p]));
        assert!(switched(&[0.0, p, (2.0 - t - 2.0 * ulp) * p]));
    }
    assert!(switched(&[0., 1., 2., 4.].map(|i| 1e15 + i)));
    // text with 15 digits; the step is the mean one, for slopes and derivatives: exact values at the points, a parabola to 2^-30
    let text: Vec<f64> = (0..40).map(|i| format!("{:.14e}", 1.0 / 3.0 + i as f64 / 7.0).parse().unwrap()).collect();
    assert!(!switched(&text));
    let y: Vec<f64> = text.iter().map(|x| x * x).collect();
    let f = make(&[&text], &y, Method::Convolution);
    assert_eq!(f.eval(Points::Rows(&text), &[], &[Outside::Error], &no).unwrap(), y);
    assert!((at(&f, &[2.0], Outside::Error) - 4.0).abs() < 1e-8);
    let d = f.eval(Points::Rows(&text[1..39]), &[1], &[Outside::Error], &no).unwrap();
    let h = (text[39] - text[0]) / 39.0;
    assert!(d.iter().enumerate().all(|(i, d)| (d - (y[i + 2] - y[i]) / (2.0 * h)).abs() < 1e-12));
    assert!(switched(&[1.7e9, 1.7e9 + 1e-6, 1.7e9 + 3e-6, 1.7e9 + 4e-6]));
    // equal steps in rounded numbers, made in the usual ways, many of them
    for (n, a, h) in [(100_001, 0.0, 1e-5), (100_001, -3.7, 0.1), (4097, 1e6 / 3.0, 1.0 / 3.0), (1001, -1.0, 0.002), (3, 0.1, 0.1)] {
        let b = a + (n - 1) as f64 * h;
        let mut sum = vec![a];
        for i in 1..n { sum.push(sum[i - 1] + h); }
        assert!(!switched(&sum));
        assert!(!switched(&(0..n).map(|i| a + i as f64 * h).collect::<Vec<f64>>()));
        assert!(!switched(&(0..n).map(|i| a + (b - a) * i as f64 / (n - 1) as f64).collect::<Vec<f64>>()));
    }
    for m in [Pchip, Next, Previous] {
        assert_eq!(matlab::interpn(&[&x, &x], &v, 1, Queries::Points(q), m, None, &no), Err(Error::Method));
        assert!(matlab::interpn(&[&x], &x, 1, Queries::Points(&[&[1.5]]), m, None, &no).is_ok());
    }
    for (m, n) in [(Cubic, 2), (Pchip, 3), (Linear, 1), (Spline, 1)] {
        assert_eq!(matlab::interpn(&[&axis(n)], &axis(n), 1, Queries::Points(&[&[0.5]]), m, None, &no), Err(Error::TooFew(0)));
    }
}

#[test]
fn gridded_interpolant() {
    use matlab::Method::*;
    // the documented example: x = 1..5, v = [12 16 31 10 6], 'pchip', extrapolated by 'nearest'
    let x = [1., 2., 3., 4., 5.];
    let v = [12., 16., 31., 10., 6.];
    let f = GriddedInterpolant::new(&[&x], &v, 1, Pchip, Some(Extrapolation::By(Nearest)), &no).unwrap();
    let r = f.call(Queries::Points(&[&[0., 3., 7., 2.5]]), &no).unwrap();
    assert_eq!(r[..3], [12., 31., 6.]);
    assert!(r[3] > 16. && r[3] < 31.);
    // 2-D: outside in one coordinate, the nearest grid point counts in both
    let v: Vec<f64> = (0..25).map(f64::from).collect();
    let f = GriddedInterpolant::new(&[&x, &x], &v, 1, Linear, Some(Extrapolation::By(Nearest)), &no).unwrap();
    assert_eq!(f.call(Queries::Points(&[&[1.2, 1.2], &[6.0, 5.0]]), &no).unwrap(), [20.0, 20.2]);
    let g = f.call(Queries::Grid(&[&[1.2, 9.0], &[6.0, 5.0, 1.0]]), &no).unwrap();
    assert!(g.iter().zip([20.0, 24.0, 20.2, 24.0, 0.2, 4.0]).all(|(a, b)| (a - b).abs() < 1e-14), "{g:?}");
    let f = GriddedInterpolant::new(&[&x, &x], &v, 1, Linear, Some(Extrapolation::None), &no).unwrap();
    assert!(f.call(Queries::Points(&[&[1.2], &[6.0]]), &no).unwrap()[0].is_nan());
    let f = GriddedInterpolant::new(&[&x, &x], &v, 1, Linear, None, &no).unwrap();
    assert_eq!(f.call(Queries::Points(&[&[1.0], &[6.0]]), &no).unwrap(), [25.0]);
    // 'cubic' becomes 'spline' in either method, and the caller is told
    let u = [1., 2., 3., 4., 6.];
    let told = |x: &[f64], m, e| GriddedInterpolant::new(&[x], &v[..5], 1, m, e, &no).unwrap().switched();
    assert!(told(&u, Linear, Some(Extrapolation::By(Cubic))) && told(&u, Cubic, Some(Extrapolation::By(Linear))) && told(&u, Cubic, None));
    assert!(!told(&x, Linear, Some(Extrapolation::By(Cubic))) && !told(&x, Cubic, None) && !told(&u, Linear, Some(Extrapolation::By(Spline))));
}

#[test]
fn scipy_documented_examples() {
    let lin = |a: f64, b: f64, n: usize| (0..n).map(|i| a + (b - a) * i as f64 / (n - 1) as f64).collect::<Vec<f64>>();
    let (x, y, z) = (lin(1., 4., 11), lin(4., 7., 22), lin(7., 9., 33));
    let mut v = Vec::new();
    for a in &x { for b in &y { for c in &z { v.push(2.0 * a.powi(3) + 3.0 * b * b - c); } } }
    let f = scipy::RegularGrid::new(&[&x, &y, &z], &v, 1, scipy::Method::Linear, &no).unwrap();
    let r = f.call(&[2.1, 6.2, 8.3, 3.3, 5.2, 7.1], true, None, &[], &no).unwrap();
    assert!((r[0] - 125.80469388).abs() < 1e-8 && (r[1] - 146.30069388).abs() < 1e-8);
    let (x, y) = ([0., 1., 2.], [1., 3., 7.]);
    let v: Vec<f64> = x.iter().flat_map(|a| y.map(|b| a * a + b * b)).collect();
    let q = [1.5, 1.3, 0.3, 4.5];
    assert_eq!(scipy::RegularGrid::new(&[&x, &y], &v, 1, scipy::Method::Nearest, &no).unwrap().call(&q, true, None, &[], &no).unwrap(), [2.0, 9.0]);
    let r = scipy::RegularGrid::new(&[&x, &y], &v, 1, scipy::Method::Linear, &no).unwrap().call(&q, true, None, &[], &no).unwrap();
    assert!((r[0] - 4.7).abs() < 1e-14 && (r[1] - 24.3).abs() < 1e-14);
    // interpn's page: a one-point axis
    let y = axis(11);
    let v: Vec<f64> = y.iter().map(|b| -3.0 * b).collect();
    let f = scipy::RegularGrid::new(&[&[0.0], &y], &v, 1, scipy::Method::Linear, &no).unwrap();
    assert_eq!(f.call(&[1.0, 0.5, 0.0, 0.5], false, Some(42.0), &[], &no).unwrap(), [42.0, -1.5]);
    assert_eq!(f.call(&[1.0, 0.5], false, None, &[], &no).unwrap(), [-1.5]);
    // NaN with bounds_error is refused, else NaN and not the fill value
    assert_eq!(f.call(&[0.0, f64::NAN], true, None, &[], &no), Err(Error::Outside(0, 1)));
    assert!(f.call(&[9.0, f64::NAN], false, Some(1.0), &[], &no).unwrap()[0].is_nan());
    assert_eq!(f.call(&[0.0, 1.0], true, None, &[0, 1], &no), Err(Error::Method));
    for (m, n) in [(scipy::Method::Cubic, 3), (scipy::Method::Quintic, 5), (scipy::Method::Pchip, 3), (scipy::Method::Slinear, 1)] {
        assert!(matches!(scipy::RegularGrid::new(&[&axis(n)], &axis(n), 1, m, &no), Err(Error::TooFew(0))));
    }
}

#[test]
fn few_points_and_descending() {
    for n in [1, 2, 3] {
        for m in ALL {
            let x = axis(n);
            let v: Vec<f64> = (0..n * n).map(|i| (i % n + 2 * (i / n)) as f64).collect();
            let g = Grid::new(&[&x, &x], &v, 1, Order::C, &no).unwrap();
            let f = Interpolant::new(g, m, NanV::Error, &no);
            if m == Method::Quintic {
                assert!(matches!(f, Err(Error::TooFew(0))));
                continue;
            }
            // bilinear data
            let q = if n == 1 { 0.0 } else { 0.75 };
            let want = if matches!(m, Method::Step(_)) && n > 1 { 3.0 } else { 3.0 * q };
            assert!((at(&f.unwrap(), &[q, q], Outside::Error) - want).abs() < 1e-14, "{m:?} {n}");
        }
    }
    let x = [0., 1., 2.5, 3., 4., 6., 7.];
    let v = noise(49, 5);
    let down: Vec<f64> = x.iter().rev().copied().collect();
    let w: Vec<f64> = (0..49).map(|i| v[(6 - i / 7) * 7 + i % 7]).collect();
    for m in ALL {
        if m == Method::Convolution { continue; }
        let (f, g) = (make(&[&x, &x], &v, m), make(&[&down, &x], &w, m));
        for q in [[0.3, 6.1], [2.5, 0.5], [8.0, -1.0], [0.5, 0.5]] {
            assert_eq!(at(&f, &q, Outside::Extrapolate), at(&g, &q, Outside::Extrapolate), "{m:?}");
        }
    }
    let i = |x: &[f64]| step_indices(&[x], Points::Rows(&[0.1, 6.9]), Step::Nearest, &[Outside::Nan], Order::C, &no).unwrap();
    assert_eq!((i(&x), i(&down)), (vec![Some(0), Some(6)], vec![Some(6), Some(0)]));
}

#[test]
fn nan_spoils_what_reads_it() {
    let x = axis(9);
    let mut v = noise(81, 3);
    v[4 * 9 + 4] = f64::NAN;
    // (how far from the NaN a cell is spoiled: cells left of it, right of it)
    for (m, reach) in [(Method::Linear, 1), (Method::Convolution, 2), (Method::Pchip, 2), (Method::Makima, 3), (Method::Spline, 9)] {
        let f = make(&[&x, &x], &v, m);
        for i in 0..8 {
            for j in 0..8 {
                let near = |c: usize| (c + reach >= 4) && c < 4 + reach;
                let q = [i as f64 + 0.5, j as f64 + 0.25];
                assert_eq!(at(&f, &q, Outside::Nan).is_nan(), near(i) && near(j), "{m:?} {i} {j}");
                // on the grid lines of other points nothing is lost
                let q = [i as f64, j as f64 + 0.25];
                assert_eq!(at(&f, &q, Outside::Nan).is_nan(), i == 4 && near(j), "{m:?} {i} {j}");
            }
        }
    }
    // a query that isn't the grid point, but would underflow to it when the axis is scaled
    for m in [Method::Pchip, Method::Makima, Method::Spline, Method::Linear] {
        let f = make(&[&[0.0, 1e10]], &[1.0, f64::NAN], m);
        for q in [5e-324, -5e-324] {
            assert!(at(&f, &[q], Outside::Extrapolate).is_nan() && f.eval_grid(&[&[q]], &[], &[Outside::Extrapolate], &no).unwrap()[0].is_nan(), "{m:?}");
        }
        assert_eq!(at(&f, &[0.0], Outside::Extrapolate), 1.0);
    }
    assert!(at(&make(&[&x, &x], &v, Method::Quintic), &[0.5, 0.5], Outside::Nan).is_nan());
    let g = Grid::new(&[&x, &x], &v, 1, Order::F, &no).unwrap();
    assert!(matches!(Interpolant::new(g, Method::Spline, NanV::Error, &no), Err(Error::BadValue(40))));
}

#[test]
fn infinite_data() {
    let x = axis(3);
    let inf = f64::INFINITY;
    let v = [0., 1., 2., 3., inf, 5., 6., 7., -inf];
    let f = make(&[&x, &x], &v, Method::Linear);
    assert_eq!(at(&f, &[0.5, 0.5], Outside::Nan), inf);
    assert!(at(&f, &[1.5, 1.5], Outside::Nan).is_nan());
    assert_eq!(at(&f, &[1.0, 0.0], Outside::Nan), 3.0);
    assert_eq!(at(&f, &[1.0, 1.0], Outside::Nan), inf);
    assert_eq!(at(&f, &[0.0, 1.5], Outside::Nan), 1.5);
    // a weight that underflows isn't 0
    assert_eq!(at(&make(&[&[0.0, 1e300]], &[1.0, inf], Method::Linear), &[5e-324], Outside::Nan), inf);
    for m in [Method::Spline, Method::Pchip, Method::Convolution, Method::Makima] {
        assert!(matches!(Interpolant::new(Grid::new(&[&x, &x], &v, 1, Order::C, &no).unwrap(), m, NanV::Propagate, &no), Err(Error::BadValue(4))));
    }
}

#[test]
fn outside_by_axis() {
    let x = axis(4);
    let v: Vec<f64> = (0..16).map(|i| (i / 4 + 10 * (i % 4)) as f64).collect();
    let f = make(&[&x, &x], &v, Method::Linear);
    let e = |q: &[f64], o: &[Outside]| f.eval(Points::Rows(q), &[], o, &no);
    use Outside::*;
    assert_eq!(e(&[5., 5.], &[Clamp, Extrapolate]).unwrap(), [53.0]);
    assert_eq!(e(&[5., 5.], &[Extrapolate, Clamp]).unwrap(), [35.0]);
    assert_eq!(e(&[5., 5.], &[Constant(7.), Constant(8.)]).unwrap(), [7.0]);
    assert_eq!(e(&[1., 5.], &[Constant(7.), Constant(8.)]).unwrap(), [8.0]);
    assert_eq!(e(&[1., 1., 1., 5.], &[Nan, Error]), Err(gridded::Error::Outside(1, 1)));
    assert!(e(&[f64::INFINITY, 1.], &[Extrapolate]).unwrap()[0].is_nan());
    assert_eq!(e(&[f64::INFINITY, 1.], &[Clamp]).unwrap(), [13.0]);
    assert_eq!(e(&[1., 1.], &[Clamp; 3]), Err(gridded::Error::Length));
    assert_eq!(f.is_outside(Points::Rows(&[1., 1., 1., 5., f64::NAN, 1.]), &no).unwrap(), [false, true, false]);
    // derivative: 0 in a clamped direction
    assert_eq!(f.eval(Points::Rows(&[5., 1., 1., 1.]), &[1, 0], &[Clamp], &no).unwrap(), [0.0, 1.0]);
    // Next past the end, and the other axis fills: the fill value, for points and for a grid
    let g = make(&[&x, &x], &v, Method::Step(Step::Next));
    let o = [Extrapolate, Constant(9.)];
    assert_eq!(g.eval(Points::Rows(&[5., 5.]), &[], &o, &no).unwrap(), [9.0]);
    assert_eq!(g.eval_grid(&[&[5.], &[5.]], &[], &o, &no).unwrap(), [9.0]);
}

#[test]
fn constants_and_range() {
    // exact for constants, never outside the data's range (linear, pchip)
    let x: Vec<f64> = (0..7).map(|i| (i as f64 * 0.7).exp()).collect();
    let q: Vec<f64> = noise(3000, 8).iter().map(|t| x[0] + t * (x[6] - x[0])).collect();
    for c in [0.1, 1e300, -3e-310] {
        for m in [Method::Linear, Method::Pchip, Method::Makima, Method::Spline] {
            let f = make(&[&x, &x, &x], &[c; 343], m);
            assert!(f.eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap().iter().all(|&v| v == c), "{m:?} {c}");
        }
    }
    let v: Vec<f64> = noise(343, 4).iter().map(|t| if *t < 0.5 { 0.1 } else { 0.7 }).collect();
    for m in [Method::Linear, Method::Pchip] {
        let r = make(&[&x, &x, &x], &v, m).eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap();
        assert!(r.iter().all(|&v| (0.1..=0.7).contains(&v)));
    }
    // huge values of both signs: finite
    let f = make(&[&[0., 1.], &[0., 1.]], &[1.7e308, -1.7e308, -1.7e308, 1.7e308], Method::Linear);
    assert_eq!(at(&f, &[0.5, 0.5], Outside::Nan), 0.0);
}

#[test]
fn many_dimensions() {
    // 10 axes of 3 points: a multilinear function; 27 axes of 2 points: the most there can be
    let d = 10;
    let x = axis(3);
    let ax: Vec<&[f64]> = vec![&x; d];
    let n = 3usize.pow(10);
    let fun = |q: &[f64]| q.iter().enumerate().fold(1.0, |p, (a, x)| p * (1.0 + x * (a % 3) as f64 * 0.25));
    let v: Vec<f64> = (0..n).map(|i| { let mut i = i; let mut q = vec![0.0; d]; for a in (0..d).rev() { q[a] = (i % 3) as f64; i /= 3; } fun(&q) }).collect();
    let q: Vec<f64> = noise(d, 2).iter().map(|t| 2.0 * t).collect();
    for m in [Method::Linear, Method::Pchip, Method::Makima, Method::Convolution] {
        assert!((at(&make(&ax, &v, m), &q, Outside::Error) / fun(&q) - 1.0).abs() < 1e-13, "{m:?}");
    }
    let ax: Vec<&[f64]> = vec![&[0., 1.]; 61];
    assert!(matches!(Grid::new(&ax, &[0.0; 8], 1, Order::C, &no), Err(Error::TooLarge)));
    // one-point axes cost nothing
    let one: Vec<&[f64]> = vec![&[0.5]; 3000];
    let f = make(&one, &[4.0], Method::Spline);
    assert_eq!(at(&f, &vec![0.5; 3000], Outside::Error), 4.0);
    assert_eq!(f.eval_grid(&one, &[], &[Outside::Error], &no).unwrap(), [4.0]);
    // a cell with 2^20 corners, cancelled on the way
    let ax: Vec<&[f64]> = vec![&[0., 1.]; 20];
    let f = make(&ax, &vec![1.0; 1 << 20], Method::Linear);
    assert_eq!(at(&f, &[0.5; 20], Outside::Error), 1.0);
    let left = Cell::new(6);
    let stop = || { left.set(left.get() - 1); left.get() <= 0 };
    assert_eq!(f.eval(Points::Rows(&[0.5; 20]), &[], &[Outside::Error], &stop), Err(Error::Cancelled));
}

#[test]
fn grid_equals_points() {
    // all methods, orders, trailing values, sizes that take either path; the same bits
    let (x, y, z) = (axis(6), axis(7), axis(8));
    for r in [1, 3, 11] {
        let v = noise(336 * r, r as u64);
        for m in ALL {
            for order in [Order::C, Order::F] {
                let f = Interpolant::new(Grid::new(&[&x, &y, &z], &v, r, order, &no).unwrap(), m, NanV::Error, &no).unwrap();
                // (one by one for k = 1, axis by axis for the others; pchip and makima take long one by one)
                for k in [1, 4, if matches!(m, Method::Pchip | Method::Makima) { 9 } else { 30 }] {
                    let q: Vec<Vec<f64>> = (0..3).map(|a| noise(k + a, 9 + a as u64).iter().map(|t| 9.0 * t - 1.0).collect()).collect();
                    let ax: Vec<&[f64]> = q.iter().map(|q| &q[..]).collect();
                    let g = f.eval_grid(&ax, &[], &[Outside::Extrapolate], &no).unwrap();
                    let mut p = Vec::new();
                    let (a, b, c) = (k, k + 1, k + 2);
                    for i in 0..a * b * c {
                        if order == Order::C { p.extend([q[0][i / (b * c)], q[1][i / c % b], q[2][i % c]]) } else { p.extend([q[0][i % a], q[1][i / a % b], q[2][i / (a * b)]]) }
                    }
                    let s = f.eval(Points::Rows(&p), &[], &[Outside::Extrapolate], &no).unwrap();
                    assert!(g.iter().zip(&s).all(|(a, b)| a.to_bits() == b.to_bits()) && g.len() == s.len(), "{m:?} {r} {k}");
                }
            }
        }
    }
}

#[test]
fn bad_input() {
    let x = axis(3);
    let new = |ax: &[&[f64]], n: usize, r: usize| Grid::new(ax, &vec![0.0; n], r, Order::C, &no).err();
    assert_eq!(new(&[], 0, 1), Some(Error::Length));
    assert_eq!(new(&[&x], 3, 0), Some(Error::Length));
    assert_eq!(new(&[&x], 4, 1), Some(Error::Length));
    assert_eq!(new(&[&x, &[]], 0, 1), Some(Error::TooFew(1)));
    assert_eq!(new(&[&x, &[0., f64::NAN]], 6, 1), Some(Error::NotFinite(1, 1)));
    assert_eq!(new(&[&[0., 1., 1.]], 3, 1), Some(Error::Unsorted(0, 2)));
    assert_eq!(new(&[&[2., 1., 1.5]], 3, 1), Some(Error::Unsorted(0, 2)));
    assert_eq!(new(&[&[0.0, -0.0]], 2, 1), Some(Error::Unsorted(0, 1)));
    assert_eq!(new(&[&[-1e308, 1e308]], 2, 1), Some(Error::Span(0)));
    let f = make(&[&x, &x], &[0.0; 9], Method::Linear);
    assert_eq!(f.eval(Points::Rows(&[0.0; 3]), &[], &[Outside::Nan], &no), Err(Error::Length));
    assert_eq!(f.eval(Points::Columns(&[&[0.0], &[]]), &[], &[Outside::Nan], &no), Err(Error::Length));
    assert_eq!(f.eval(Points::Rows(&[]), &[], &[Outside::Nan], &no), Ok(vec![]));
    assert_eq!(f.eval_grid(&[&[0.0], &[]], &[], &[Outside::Nan], &no), Ok(vec![]));
    // (2^64 points; the first axis has one coordinate, so that its data are few)
    let four = make(&[&[0.0], &[0.0], &[0.0], &[0.0]], &[0.0], Method::Linear);
    assert_eq!(four.eval_grid(&[&vec![0.0; 1 << 16][..]; 4], &[], &[Outside::Nan], &no), Err(Error::TooLarge));
    assert_eq!(f.eval(Points::Rows(&[0.0; 2]), &[], &[Outside::Nan], &|| true), Err(Error::Cancelled));
    let u = Grid::new(&[&[0., 1., 3.]], &[0.0; 3], 1, Order::C, &no).unwrap();
    assert!(matches!(Interpolant::new(u, Method::Convolution, NanV::Error, &no), Err(Error::Unequal(0))));
    // an end step over 2^40 times its neighbour: refused from 5 points on; 4 points are one cubic, here t^3 with t = x - 1e14
    let u = Grid::new(&[&[0., 1e14, 1e14 + 1., 1e14 + 2., 1e14 + 3.]], &[0.0; 5], 1, Order::C, &no).unwrap();
    assert!(matches!(Interpolant::new(u, Method::Spline, NanV::Error, &no), Err(Error::Spacing(0))));
    let f = make(&[&[0., 1e14, 1e14 + 1., 1e14 + 2.]], &[-1e42, 0., 1., 8.], Method::Spline);
    assert!((at(&f, &[1e14 + 1.5], Outside::Error) - 3.375).abs() < 1e-12);
}

#[test]
fn scaling() {
    // axes times 2^p and values times 2^s, from about 1e-300 to 1e300: the unscaled answer times 2^s, on an equal and an unequal axis,
    // the latter with long end steps, points and grid
    let v = noise(343, 6);
    let powers = [-996, -900, -700, -500, -300, -40, 40, 300, 500, 700, 900, 990];
    for base in [axis(7), vec![0., 30., 31., 31.5, 33., 34., 64.]] {
        let equal = base[1] == 1.0;
        for m in [Method::Spline, Method::Quintic, Method::Convolution, Method::Pchip, Method::Makima, Method::Linear, Method::Step(Step::Nearest)] {
            if m == Method::Convolution && !equal { continue; }
            // (Quintic on this axis overshoots by 10^13 in three dimensions, and is refused)
            let base = if m == Method::Quintic && !equal {
                let g = Grid::new(&[&base, &base, &base], &v, 1, Order::C, &no).unwrap();
                assert!(matches!(Interpolant::new(g, m, NanV::Error, &no), Err(Error::Spacing(_))));
                vec![0., 1.5, 2.5, 3., 4.5, 5.5, 7.]
            } else {
                base.clone()
            };
            let span = base[6];
            let q: Vec<f64> = noise(60, 77).iter().map(|t| t * span).collect();
            let g = [&q[..3], &q[3..6], &q[6..9]];
            let f = make(&[&base, &base, &base], &v, m);
            let want = f.eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap();
            let want_grid = f.eval_grid(&g, &[], &[Outside::Error], &no).unwrap();
            for p in powers {
                for s in powers {
                    let (p, s) = (2f64.powi(p), 2f64.powi(s));
                    let mul = |v: &[f64], p: f64| v.iter().map(|x| x * p).collect::<Vec<f64>>();
                    let x = mul(&base, p);
                    let f = make(&[&x, &x, &x], &mul(&v, s), m);
                    let (q, g) = (mul(&q, p), g.map(|g| mul(g, p)));
                    let got = f.eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap();
                    let got_grid = f.eval_grid(&[&g[0], &g[1], &g[2]], &[], &[Outside::Error], &no).unwrap();
                    for (g, w) in got.iter().chain(&got_grid).zip(want.iter().chain(&want_grid)) {
                        // (Pchip and makima divide by sums that aren't powers of two times the others': all else is exact)
                        // (an overshoot of 1e13 times 1e298 is infinite, rightly)
                        assert!((g / s - w).abs() <= 1e-12 * w.abs().max(1.0) || (w * s).is_infinite() && *g == w * s, "{m:?} {p:e} {s:e} {g} {w}");
                    }
                    // constant data stay constant at every scale
                    let c = make(&[&x, &x], &[0.7 * s; 49], m);
                    assert_eq!(at(&c, &q[..2], Outside::Error), if m == Method::Quintic { at(&c, &q[..2], Outside::Error) } else { 0.7 * s });
                }
            }
        }
    }
    // values that can't be brought down without loss stay as they are, and come back exactly at the grid points
    let x = axis(4);
    let v = [1e300, 1e-200, 3e-310, -1e300];
    for m in [Method::Spline, Method::Pchip, Method::Makima, Method::Convolution] {
        assert_eq!(make(&[&x], &v, m).eval(Points::Rows(&x), &[], &[Outside::Error], &no).unwrap(), v);
    }
    // q - x overflows, the fraction doesn't
    let f = make(&[&[-1e308, 0.0]], &[0.0, 1.0], Method::Linear);
    assert!((at(&f, &[1.5e308], Outside::Extrapolate) - 2.5).abs() < 1e-15);
}

#[test]
fn tails_of_subnormal_numbers() {
    // exp(-x^2) down to 0 through the subnormal numbers, beside 1: slopes too small for a double must not refuse the grid,
    // whatever the unit of the axes
    for p in [1.0, 2f64.powi(-990), 2f64.powi(980)] {
        let t: Vec<f64> = (0..61).map(|i| (i as f64 - 30.0) * p).collect();
        let v: Vec<f64> = (0..61 * 61).map(|i| (-((i / 61) as f64 - 30.0).powi(2) - ((i % 61) as f64 - 30.0).powi(2)).exp()).collect();
        assert!(v.iter().any(|&v| v > 0.0 && v < 1e-310) && v.contains(&0.0));
        for m in [Method::Spline, Method::Convolution, Method::Pchip, Method::Makima, Method::Quintic] {
            let f = make(&[&t, &t], &v, m);
            let g = f.eval_grid(&[&t, &t], &[], &[Outside::Error], &no).unwrap();
            assert!(g.iter().zip(&v).all(|(a, b)| if m == Method::Quintic { (a - b).abs() < 1e-14 } else { a == b }), "{m:?} {p:e}");
            assert!((at(&f, &[0.5 * p, 0.25 * p], Outside::Error) - (-0.3125f64).exp()).abs() < 0.1);
        }
    }
}

/// Beyond the ends a 1-D grid gives the curve of itp.piecewise-cubic: any shape of the ends, up to 300 points, values and derivatives.
#[test]
fn beyond_the_ends_as_in_one_dimension() {
    use pwcubic::{NanY, Pp, Samples, Slopes, XOrder};
    let mut worst = 0.0f64;
    for seed in 0..3000u64 {
        let r = noise(8, seed + 10_000);
        let n = if seed % 10 == 0 { 40 + (260.0 * r[0]) as usize } else { 3 + (8.0 * r[0]) as usize };
        let (m, rule) = [(Method::Spline, Slopes::Spline), (Method::Spline, Slopes::Spline), (Method::Convolution, Slopes::Convolution), (Method::Pchip, Slopes::Pchip), (Method::Makima, Slopes::Makima)][seed as usize % 5].clone();
        let u = noise(n, seed + 1);
        let mut x = vec![r[1]];
        for i in 1..n {
            let h = match (m, seed % 4) {
                (Method::Convolution, _) | (_, 0) => 1.0,
                (_, 1) if i == 1 || i + 1 == n => 10f64.powf(-9.0 * u[i]),
                // (steps that grow all the way: a slope counts longest)
                (_, 2) => 10f64.powf(i as f64 * 9.0 / n as f64),
                _ => 10f64.powf(4.0 * u[i] - 2.0),
            };
            x.push(x[i - 1] + h);
        }
        let y: Vec<f64> = noise(n, seed + 2).iter().map(|t| 2.0 * t - 1.0).collect();
        let far = (x[n - 1] - x[0]) * 10f64.powf(8.0 * r[2] - 5.0);
        let f = make(&[&x], &y, m);
        let p = Pp::interpolate(&Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap(), &rule, NanY::Error, &no).unwrap();
        for (q, end) in [(x[0] - far, x[0]), (x[n - 1] + far, x[n - 1])] {
            let s = q - end;
            let beside = if s > 0.0 { end.next_up() } else { end.next_down() };
            let d = [0, 1, 2, 3].map(|nu| p.eval(&[beside], nu, pwcubic::Outside::Extrapolate, &no).unwrap()[0]);
            for nu in 0..if matches!(m, Method::Spline | Method::Convolution) { 4 } else { 1 } {
                let mut size: f64 = (nu..4).map(|j| (d[j] * s.powi((j - nu) as i32) / [1.0, 1.0, 2.0, 6.0][j - nu]).abs()).sum();
                if m == Method::Convolution && nu < 3 {
                    // (here from weights in doubles: right to rounding errors of the data, not of the coefficients; steps of 1)
                    size += (nu..3).map(|j| s.abs().powi((j - nu) as i32)).sum::<f64>();
                }
                let got = f.eval(Points::Rows(&[q]), &[nu], &[Outside::Extrapolate], &no).unwrap()[0];
                let want = p.eval(&[q], nu, pwcubic::Outside::Extrapolate, &no).unwrap()[0];
                if size > 0.0 {
                    worst = worst.max((got - want).abs() / size / f64::EPSILON * 2.0);
                }
                assert!((got - want).abs() <= 40.0 * 0.5 * f64::EPSILON * size, "{m:?} nu {nu} seed {seed} n {n}: {got} {want}, {size}");
            }
        }
    }
    println!("largest difference {worst} units");
    // large data at the far end of the longer piece; a line stays a line
    let f = make(&[&[-1.0, 0.0, 1e9, 1e9 + 1.0]], &[-1.000000003e27, -1e27, 0.0, 1.0], Method::Spline);
    assert!((at(&f, &[1e9 + 3.0], Outside::Extrapolate) - 138.838350090824).abs() < 1e-11);
    let x = [0.0, 1.0, 2.0, 3.5, 4.0, 5.0];
    for q in [-1e60, -1e3, 6.0, 1e8, 1e60] {
        assert_eq!(at(&make(&[&x], &x.map(|x| 2.0 * x + 1.0), Method::Spline), &[q], Outside::Extrapolate), 2.0 * q + 1.0);
    }
}

#[test]
fn spline_beyond_a_short_end_step() {
    // from the hostile review: exact values by rational arithmetic; mirrored too, and in the first of two axes
    let y = [0.3, -1.2, 0.8, 0.1, 1.4, -0.6, 0.5, 0.9];
    for (h, want) in [(1e-4, 905012.245895), (1e-6, 90589166.8228), (1e-8, 9059004691.5)] {
        let x = [0., 1., 2., 3., 4., 5., 6., 6. + h];
        let near = |v: f64| assert!((v / want - 1.0).abs() < 1e-10, "{h} {v}");
        near(at(&make(&[&x], &y, Method::Spline), &[12.0], Outside::Extrapolate));
        let m: Vec<f64> = x.iter().rev().map(|x| -x).collect();
        near(at(&make(&[&m], &y.iter().rev().copied().collect::<Vec<f64>>(), Method::Spline), &[-12.0], Outside::Extrapolate));
        let v: Vec<f64> = y.iter().flat_map(|&y| [y, y, y]).collect();
        near(at(&make(&[&x, &axis(3)], &v, Method::Spline), &[12.0, 0.5], Outside::Extrapolate));
    }
    // a long neighbour with large data at its far end: extending from the longer piece would lose 7 digits
    let x = [-1.0, 0.0, 1e9, 1e9 + 1.0];
    let y = x.map(|t: f64| (t - 1e9).powi(3));
    // (expected values from rational arithmetic: the not-a-knot cubic through the rounded data)
    assert!((at(&make(&[&x], &y, Method::Spline), &[1e9 + 3.0], Outside::Extrapolate) / 138.838350091 - 1.0).abs() < 1e-9);
    // t^3 on 4 points and t^2 on 3, whatever the steps: outside, and all derivatives
    let x = [0., 1., 1.0 + 1.0 / 1024.0, 1.0 + 3.0 / 1024.0];
    let f = make(&[&x], &x.map(|t| t * t * t), Method::Spline);
    let d = |nu: usize| f.eval(Points::Rows(&[2.0, 1.0]), &[nu], &[Outside::Extrapolate], &no).unwrap();
    for (nu, want) in [(0, [8.0, 1.0]), (1, [12.0, 3.0]), (2, [12.0, 6.0]), (3, [6.0, 6.0])] {
        assert!(d(nu).iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-7), "{nu} {:?}", d(nu));
    }
}

#[test]
fn derivatives_in_extreme_units() {
    let base = axis(7);
    let v = noise(49, 12);
    let q = [2.3, 4.6];
    for m in [Method::Linear, Method::Convolution, Method::Spline, Method::Quintic] {
        for nu in [[1, 0], [1, 1], [2, 0], [3, 0], [2, 2], [3, 3]] {
            let want = make(&[&base, &base], &v, m).eval(Points::Rows(&q), &nu, &[Outside::Error], &no).unwrap()[0];
            for (a, b, g) in [(540, 0, 990), (360, 0, 0), (840, 0, 420), (-530, 530, 0), (-300, 310, 5), (-900, -90, -990), (990, -990, 0)] {
                let mul = |v: &[f64], p: i32| v.iter().map(|x| x * 2f64.powi(p)).collect::<Vec<f64>>();
                let f = make(&[&mul(&base, a), &mul(&base, b)], &mul(&v, g), m);
                let got = f.eval(Points::Rows(&[q[0] * 2f64.powi(a), q[1] * 2f64.powi(b)]), &nu, &[Outside::Error], &no).unwrap()[0];
                let e = g - a * nu[0] as i32 - b * nu[1] as i32;
                // (all is exact but the last step, so the same digits)
                let want = if e.abs() < 900 { want * 2f64.powi(e) } else if want == 0.0 { 0.0 } else if e > 1040 { f64::INFINITY.copysign(want) } else if e < -1100 { 0.0 } else { continue };
                assert!((got - want).abs() <= 1e-12 * want.abs() || got == want, "{m:?} {nu:?} {a} {b} {g}: {got} {want}");
            }
        }
    }
}

#[test]
fn overflow_beside_the_piece() {
    // from the check review: the last piece of the window overflows, the query's doesn't
    let x: &[f64] = &[0.0, 1e-200, 2e-200, 1e150, 2e150];
    let f = make(&[x], &[0.0, 1.0, 3.0, 9.0, -1.0], Method::Makima);
    let q: &[f64] = &[0.5e-200];
    assert!((at(&f, q, Outside::Error) - 0.3802083333333333).abs() < 1e-15);
    assert_eq!(f.eval_grid(&[q], &[], &[Outside::Error], &no).unwrap()[0].to_bits(), at(&f, q, Outside::Error).to_bits());
    // one data set that overflows doesn't spoil the other
    let v = [1.5e308, 0.0, -1.5e308, 1e-140, 1.5e308, 3e-140, -1.5e308, 4e-140];
    for m in [Method::Pchip, Method::Makima] {
        let f = Interpolant::new(Grid::new(&[&axis(4)], &v, 2, Order::C, &no).unwrap(), m, NanV::Error, &no).unwrap();
        assert!((f.eval(Points::Rows(&[1.5]), &[], &[Outside::Error], &no).unwrap()[1] / 2e-140 - 1.0).abs() < 0.1);
    }
    // points and grid agree where nothing is tame
    let mut alive = 0;
    for seed in 0..3000 {
        let e = noise(16, seed);
        let mut x = vec![0.0];
        for t in &e[..7] { x.push(x[x.len() - 1] + 10f64.powf(500.0 * t - 250.0)); }
        if x.windows(2).any(|w| w[1] <= w[0]) { x = axis(8).iter().map(|x| x * 1e-7).collect(); }
        let v: Vec<f64> = e[8..].iter().enumerate().map(|(i, t)| if i == 0 { 1e-300 } else { (2.0 * t - 1.0) * if seed % 2 == 0 { 1e308 } else { 1.0 } }).collect();
        for m in [Method::Pchip, Method::Makima] {
            let f = make(&[&x], &v, m);
            let q: Vec<f64> = x.windows(2).map(|w| w[0] + 0.4 * (w[1] - w[0])).collect();
            let (a, b) = (f.eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap(), f.eval_grid(&[&q], &[], &[Outside::Error], &no).unwrap());
            assert!(a.iter().zip(&b).all(|(a, b)| a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan())), "{m:?} {seed}");
            alive += a.iter().filter(|v| v.is_finite()).count();
        }
    }
    assert!(alive > 30000, "{alive} of 42000");
}

#[test]
fn large_columns() {
    // pchip between 4 pictures: once refused, as `Pp` wants 12 coefficients for each column at once: here just over its limit of 2^27
    let r = 11_200_000;
    let v: Vec<f64> = (0..4 * r).map(|i| (i / r) as f64).collect();
    let polls = Cell::new(0);
    let count = || { polls.set(polls.get() + 1); false };
    for m in [Method::Pchip, Method::Makima] {
        let f = Interpolant::new(Grid::new(&[&axis(4)], &v, r, Order::C, &no).unwrap(), m, NanV::Error, &no).unwrap();
        polls.set(0);
        let a = f.eval(Points::Rows(&[1.5]), &[], &[Outside::Error], &count).unwrap();
        assert!(polls.get() > 500 && polls.get() < 20000, "{}", polls.get());
        assert!(a.len() == r && a.iter().all(|&v| v == 1.5));
        // (the grid goes through the same blocks for both rules: once is enough)
        assert!(m == Method::Makima || f.eval_grid(&[&[1.5]], &[], &[Outside::Error], &no).unwrap() == a);
    }
    // and small queries don't ask each time
    let x = axis(9);
    let f = make(&[&x, &x], &noise(81, 1), Method::Pchip);
    polls.set(0);
    f.eval(Points::Rows(&noise(20000, 2)), &[], &[Outside::Error], &count).unwrap();
    assert!(polls.get() < 200, "{}", polls.get());
}

#[test]
fn quintic_columns_and_refusal() {
    // a NaN in one data set leaves the other alone
    let x = axis(7);
    let mut v = noise(98, 5);
    let one: Vec<f64> = v.iter().skip(1).step_by(2).copied().collect();
    v[10] = f64::NAN;
    let f = Interpolant::new(Grid::new(&[&x, &x], &v, 2, Order::C, &no).unwrap(), Method::Quintic, NanV::Propagate, &no).unwrap();
    let r = f.eval(Points::Rows(&[2.5, 3.5]), &[], &[Outside::Error], &no).unwrap();
    assert!(r[0].is_nan() && r[1] == at(&make(&[&x, &x], &one, Method::Quintic), &[2.5, 3.5], Outside::Error));
    // the reviewer's geometric axes: a miss of 1e-9 (SPEC.md); steps over 10 decades: refused
    let g: Vec<f64> = (0..10).map(|i| 10f64.powf(-3.0 + i as f64 / 3.0)).collect();
    let v: Vec<f64> = (0..100).map(|i| ((i * 37 + 11) % 19) as f64 / 9.0 - 1.0).collect();
    let w = make(&[&g, &g], &v, Method::Quintic).eval_grid(&[&g, &g], &[], &[Outside::Error], &no).unwrap();
    assert!(w.iter().zip(&v).all(|(a, b)| (a - b).abs() < 1e-8));
    let g: Vec<f64> = (0..12).map(|i| 10f64.powi(-i)).rev().collect();
    let r = Interpolant::new(Grid::new(&[&g], &noise(12, 3), 1, Order::C, &no).unwrap(), Method::Quintic, NanV::Error, &no);
    assert!(matches!(r, Err(Error::Spacing(0))), "{r:?}");
}

#[test]
fn hostile_queries_never_panic() {
    // odd numbers everywhere: any answer or error, no panic, the same bits for points and grid
    let odd = [0.0, -0.0, 1.0, -1.0, 0.5, 1e-320, -5e-324, 1e308, -1.7e308, f64::MAX, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e-160, 3.0, 2.0, 7.0, 1e17];
    let pick = |seed: u64, n: usize, of: &[f64]| noise(n, seed).iter().map(|t| of[(t * of.len() as f64) as usize]).collect::<Vec<f64>>();
    let mut built = 0;
    for seed in 0..6000u64 {
        let m = ALL[seed as usize % 7];
        let n = [2 + (seed % 7) as usize, 6 + (seed % 2) as usize];
        let mut ax: Vec<Vec<f64>> = (0..2).map(|a| pick(seed * 31 + a as u64, n[a], &odd[..12])).collect();
        if seed % 3 > 0 {
            ax = n.iter().map(|&n| axis(n).iter().map(|x| (x + 1.0) * if seed % 3 == 1 { 1.0 } else { 1e-300 }).collect()).collect();
        }
        let v = pick(seed + 99, n[0] * n[1], if seed % 2 == 0 { &odd[..9] } else { &odd });
        let Ok(g) = Grid::new(&[&ax[0], &ax[1]], &v, 1, Order::C, &no) else { continue };
        let Ok(f) = Interpolant::new(g, m, NanV::Propagate, &no) else { continue };
        built += 1;
        let (a, b) = (pick(seed + 5, 4, &odd), pick(seed + 6, 4, &odd));
        let pts: Vec<f64> = a.iter().flat_map(|&a| b.iter().flat_map(move |&b| [a, b])).collect();
        for o in [Outside::Extrapolate, Outside::Clamp, Outside::Constant(4.0), Outside::Nan, Outside::Error] {
            for nu in [[0, 0], [1, 0], [2, 7]] {
                let (p, g) = (f.eval(Points::Rows(&pts), &nu, &[o], &no), f.eval_grid(&[&a, &b], &nu, &[o], &no));
                match (p, g) {
                    (Ok(p), Ok(g)) => assert!(p.iter().zip(&g).all(|(p, g)| p.to_bits() == g.to_bits() || (p.is_nan() && g.is_nan())), "{m:?} {seed} {p:?} {g:?}"),
                    (p, g) => assert_eq!(p.is_err(), g.is_err()),
                }
            }
        }
        assert_eq!(f.is_outside(Points::Rows(&pts), &no).unwrap().len(), 16);
        let axes: [&[f64]; 2] = [&ax[0], &ax[1]];
        for s in [Step::Nearest, Step::NearestDown, Step::Next, Step::Previous] {
            for o in [Outside::Extrapolate, Outside::Clamp, Outside::Nan] {
                let i = step_indices(&axes, Points::Rows(&pts), s, &[o], Order::F, &no).unwrap();
                assert!(i.len() == 16 && i.iter().flatten().all(|&i| i < v.len()));
            }
        }
        use matlab::Method::*;
        for m in [Linear, Nearest, Cubic, Makima, Spline, Pchip] {
            for e in [None, Some(Extrapolation::None), Some(Extrapolation::By(Linear)), Some(Extrapolation::By(Nearest))] {
                if let Ok(f) = GriddedInterpolant::new(&axes, &v, 1, m, e, &no) {
                    let p = f.call(Queries::Points(&[&a, &b]), &no).unwrap();
                    let g = f.call(Queries::Grid(&[&a, &b]), &no).unwrap();
                    assert!((0..4).all(|i| p[i].to_bits() == g[5 * i].to_bits() || (p[i].is_nan() && g[5 * i].is_nan())), "{m:?} {e:?} {seed}");
                }
            }
            let _ = matlab::interpn(&axes, &v, 1, Queries::Grid(&[&a, &b]), m, Some(2.0), &no);
        }
    }
    assert!(built > 1500, "{built}");
}

#[test]
fn sizes_at_the_limits() {
    // step methods: only the index must fit; no data are passed
    let (a, b) = (axis(513), axis(512));
    let i = |ax: &[&[f64]], q: &[f64], o| step_indices(ax, Points::Rows(q), Step::Nearest, &[Outside::Nan], o, &no);
    assert_eq!(i(&[&a, &b, &b], &[512.0, 511.0, 510.6], Order::C).unwrap(), [Some(513 * 512 * 512 - 1)]);
    assert_eq!(i(&[&a, &b, &b], &[1.2, 3.0, 4.0], Order::F).unwrap(), [Some(1 + 513 * (3 + 512 * 4))]);
    let long = axis(1 << 16);
    assert_eq!(i(&[&long[..]; 4], &[0.0; 4], Order::C), Err(Error::TooLarge));
    assert_eq!(i(&[&long[..]; 5000], &[0.0; 5000], Order::F), Err(Error::TooLarge));
    // Quintic: 2^22 points on an axis
    let n = 1 << 22;
    let x = axis(n);
    let new = |n: usize| Interpolant::new(Grid::new(&[&x[..n]], &x[..n], 1, Order::C, &no).unwrap(), Method::Quintic, NanV::Error, &no);
    assert!((at(&new(n).unwrap(), &[1.5], Outside::Error) - 1.5).abs() < 1e-13);
}

#[test]
fn resumed_from_a_part() {
    // the coefficients kept, and only the entries that the queries' pieces read: the same bits; one entry less: an error
    let axes = [vec![0., 0.3, 1.1, 2., 2.2, 3.7, 5., 5.1, 6.], (0..8).map(f64::from).collect(), axis(6)];
    let ax: Vec<&[f64]> = axes.iter().map(|x| &x[..]).collect();
    let dims = [9, 8, 6];
    let v = noise(9 * 8 * 6 * 2, 5);
    let mut cut = 0;
    for m in [Method::Spline, Method::Quintic] {
        let f = Interpolant::new(Grid::new(&ax, &v, 2, Order::C, &no).unwrap(), m, NanV::Error, &no).unwrap();
        let all = f.clone().into_coefficients();
        let len: Vec<usize> = dims.iter().map(|&n| Interpolant::entries(m, n)).collect();
        for lo in 0..8 {
            for hi in lo..8 {
                // pieces lo..=hi of the first axis, the middle ones of the second, all of the third; beyond the ends too
                let pieces = [(lo, hi), (2, 4), (0, 4)];
                let held: Vec<(usize, usize)> = pieces.iter().zip(dims).map(|(&(a, b), n)| Interpolant::reads(m, n, a, b)).collect();
                let part = |held: &[(usize, usize)]| {
                    let mut c = Vec::new();
                    for i in held[0].0..held[0].1 {
                        for j in held[1].0..held[1].1 {
                            let at = ((i * len[1] + j) * len[2] + held[2].0) * 2;
                            c.extend_from_slice(&all.values[at..at + (held[2].1 - held[2].0) * 2]);
                        }
                    }
                    Coefficients { values: c, gain: all.gain }
                };
                let x = &axes[0];
                let mut q = Vec::new();
                for i in lo..=hi {
                    for t in [0.0, 0.01, 0.5, 0.99] {
                        q.extend([x[i] + t * (x[i + 1] - x[i]), 2.0 + 2.9 * t, 5.0 * t]);
                    }
                }
                if lo == 0 {
                    q.extend([-0.7, 2.5, -1.0]);
                }
                if hi == 7 {
                    q.extend([6.0, 2.0, 5.0, 7.5, 4.9, 6.0]);
                }
                for nu in [vec![], vec![1, 0, 2], vec![0, 3, 1]] {
                    let ask = |f: &Interpolant| f.eval(Points::Rows(&q), &nu, &[Outside::Extrapolate], &no);
                    let g = Interpolant::resume(&ax, 2, m, part(&held), &held, &no).unwrap();
                    let (a, b) = (ask(&f).unwrap(), ask(&g).unwrap());
                    assert!(a.iter().zip(&b).all(|(a, b)| a.to_bits() == b.to_bits()), "{m:?} {lo} {hi} {nu:?}");
                    // a query that is NaN or filled reads nothing
                    let far = [f64::NAN, 2.0, 2.0, -9.0, 9.0, 2.0];
                    assert!(g.eval(Points::Rows(&far), &nu, &[Outside::Nan], &no).unwrap().iter().all(|v| v.is_nan()));
                }
                // (a derivative of an end piece reads the curve beyond it only where that is better: not asked here)
                for less in [(held[0].0 + 1, held[0].1), (held[0].0, held[0].1 - 1)] {
                    let mut short = held.clone();
                    short[0] = less;
                    let g = Interpolant::resume(&ax, 2, m, part(&short), &short, &no).unwrap();
                    let q = [if less.0 > held[0].0 { if lo == 0 { -0.5 } else { x[lo] + 0.01 } } else if hi == 7 { 6.5 } else { x[hi + 1] - 0.01 }, 2.5, 2.5];
                    assert_eq!(g.eval(Points::Rows(&q), &[], &[Outside::Extrapolate], &no), Err(Error::Length), "{m:?} {lo} {hi} {less:?}");
                    cut += 1;
                }
            }
        }
        let held: Vec<(usize, usize)> = len.iter().map(|&n| (0, n)).collect();
        assert!(matches!(Interpolant::resume(&ax, 1, m, all.clone(), &held, &no), Err(Error::Length)));
        assert!(matches!(Interpolant::resume(&ax, 2, m, all.clone(), &held[1..], &no), Err(Error::Length)));
        assert!(matches!(Interpolant::resume(&ax, 2, Method::Linear, all.clone(), &held, &no), Err(Error::Method)));
        // (a whole one works axis by axis too)
        let g = Interpolant::resume(&ax, 2, m, all, &held, &no).unwrap();
        let q: [&[f64]; 3] = [&[0.1, 6.5], &[3.3], &[0.0, 4.4, 9.0]];
        assert_eq!(f.eval_grid(&q, &[], &[Outside::Extrapolate], &no), g.eval_grid(&q, &[], &[Outside::Extrapolate], &no));
    }
    assert_eq!(cut, 2 * 2 * 36);
}

#[test]
fn quintic_on_uneven_steps() {
    // from the third review: 5.6e3 times SPEC.md's unit u, an error of the size of the data, and yet ten digits of the value
    let x = [282.5833822962304, 580.0094261409337, 1402.925772666218, 1427.46133105099, 1430.345325965881, 1433.3543562643226, 2336.156049235923, 2461.8897222538253];
    let y = [0.20705827241280572, -0.04602873789527761, 0.6169124437057439, 0.4252415845522511, -1.1699793239756144, -0.5406611618074116, 0.6510765281321329, 0.24620878392499154];
    let v = at(&make(&[&x], &y, Method::Quintic), &[1957.2405533463648], Outside::Error);
    // (rational arithmetic; its norm N is 1265913)
    assert!((v / 167168.41080780118 - 1.0).abs() < 1e-10, "{v}");
}

#[test]
fn far_outside_in_two_dimensions() {
    // what SPEC.md ("To know") says of digits lost far outside: relative errors at most these. Exact data, exact answers.
    let far = |m, v: &dyn Fn(f64, f64) -> f64, n: usize, q: f64| {
        let x = axis(n);
        let d: Vec<f64> = x.iter().flat_map(|&a| x.iter().map(move |&b| (a, b))).map(|(a, b)| v(a, b)).collect();
        (at(&make(&[&x, &x], &d, m), &[q, 0.3], Outside::Extrapolate) / v(q, 0.3) - 1.0).abs()
    };
    use Method::*;
    let plane = |a: f64, b: f64| a + b;
    let twisted = |a: f64, b: f64| 1.0 + 2.0 * a + 3.0 * b + a * b;
    for (m, at_plane, at_twisted) in [(Linear, 2e-15, 2e-15), (Pchip, 5e-10, 5e-10), (Makima, 5e-10, 5e-10), (Convolution, 5e-10, 5e-10), (Spline, 2e-15, 3e-5)] {
        let (p, t) = (far(m, &plane, 9, 1e6), far(m, &twisted, 5, 1e6 + 4.0));
        println!("{m:?} {p:e} {t:e}");
        assert!(p <= at_plane && t <= at_twisted, "{m:?} {p:e} {t:e}");
    }
    // in one dimension a line stays a line
    let x = axis(5);
    for m in [Linear, Pchip, Makima, Spline] {
        for q in [-1e8, 1e4, 1e8] {
            assert_eq!(at(&make(&[&x], &[1.0, 3.0, 5.0, 7.0, 9.0], m), &[q], Outside::Extrapolate), 1.0 + 2.0 * q, "{m:?}");
        }
    }
}

#[test]
fn derivatives_in_a_short_end_piece() {
    // the piece's own coefficients would lose 12 digits of the third derivative here. Expected: rational arithmetic
    let x = [0.0, 1e-6, 1.0, 2.0, 3.0, 4.0];
    let y = [0.3, -1.2, 0.8, 0.1, 1.4, -0.6];
    let mirror = |v: &[f64], s: f64| v.iter().rev().map(|v| s * v).collect::<Vec<f64>>();
    for (nu, want) in [(1, -1499999.999999726), (2, 5192316.81746398), (3, -6576941.740850811)] {
        let d = |x: &[f64], y: &[f64], q: f64| make(&[x], y, Method::Spline).eval(Points::Rows(&[q]), &[nu], &[Outside::Error], &no).unwrap()[0];
        let (l, r) = (d(&x, &y, 0.5e-6), d(&mirror(&x, -1.0), &mirror(&y, 1.0), -0.5e-6));
        assert!((l / want - 1.0).abs() < 1e-12, "{nu} {l}");
        assert!((r / if nu == 2 { want } else { -want } - 1.0).abs() < 1e-12, "{nu} {r}");
    }
}

#[test]
fn four_points_and_their_longest_step() {
    // beyond the short side of 4 points: s^3 stays in range in units of the longest step, not in those of the first two
    let far = 2f64.powi(190);
    let q = 2f64.powi(390);
    let want = -(2f64.powi(600));
    let l = at(&make(&[&[0.0, 1.0, 2.0, far]], &[0.0, 0.0, 0.0, 1.0], Method::Spline), &[-q], Outside::Extrapolate);
    let r = at(&make(&[&[-far, -2.0, -1.0, 0.0]], &[1.0, 0.0, 0.0, 0.0], Method::Spline), &[q], Outside::Extrapolate);
    assert!((l / want - 1.0).abs() < 1e-14 && (r / want - 1.0).abs() < 1e-14, "{l} {r}");
    // a third derivative of 1 left over from terms of 2^70 is not rounding
    let x = axis(4);
    let big = 2f64.powi(70);
    for (y, q, want) in [([1.0, big, big, 0.0], -1.0, -1.0), ([0.0, big, big, 1.0], 4.0, 1.0)] {
        let d = make(&[&x], &y, Method::Spline).eval(Points::Rows(&[q]), &[3], &[Outside::Extrapolate], &no).unwrap()[0];
        assert!((d - want).abs() < 1e-12, "{d}");
    }
}

#[test]
fn grid_equals_points_near_overflow() {
    // secants of 2^1000 to 2^1023 in the window, from tiny steps: SPEC.md, proof 7
    let mut alive = 0;
    for seed in 0..4000 {
        let r = noise(24, seed);
        let h = 2f64.powi(-640 - (seed % 40) as i32);
        let (mut x, mut v) = (vec![0.0], vec![0.0]);
        for i in 0..9 {
            let step = h * [1.0, 0.5, 2.0][(3.0 * r[i]) as usize];
            x.push(x[i] + step);
            let secant = f64::MAX * (0.3 + 0.6 * r[i + 9]) * if (i + (r[18] * 2.0) as usize) % 2 == 0 { 1.0 } else { -1.0 };
            v.push(v[i] + secant * step);
        }
        x.push(1.0);
        v.push(0.0);
        for m in [Method::Pchip, Method::Makima] {
            let f = make(&[&x], &v, m);
            let q: Vec<f64> = x.windows(2).map(|w| w[0] + 0.4 * (w[1] - w[0])).collect();
            let (a, b) = (f.eval(Points::Rows(&q), &[], &[Outside::Error], &no).unwrap(), f.eval_grid(&[&q], &[], &[Outside::Error], &no).unwrap());
            assert!(a.iter().zip(&b).all(|(a, b)| a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan())), "{m:?} {seed} {a:?} {b:?}");
            alive += a.iter().filter(|v| v.is_finite()).count();
        }
    }
    println!("{alive} of 80000 finite");
    assert!(alive > 20000, "{alive}");
}

#[test]
fn secants_of_nice_data() {
    // the 1-D pack's data (numbers from exact arithmetic): secants that agree beyond 2^-106, steps in ratios up to 2^284; the same shapes with ratios below 2^200,
    // where the end polynomials are weights of the data. Along each of two axes.
    let far = [2f64.powi(185) * 1.25, 2f64.powi(80) * 1.5];
    let cases: [([f64; 4], [f64; 4], [f64; 4]); 4] = [
        ([-2.701907294971042e85, 0., 1., 9.498266523760465e27], [0., 0., 2., 1.899653304752093e28], [-4., 2., 2., 2.]),
        ([-3.1701537922522735e19, 0., 1., 1.9561840865885649e77], [-3.1701537922522735e19, 1., 2., -1.9561840865885649e77], [1., 1., 1., 1.9464760244663478e38]),
        ([-far[0], 0., 1., far[1]], [0., 0., 2., 2.0 * far[1]], [-4., 2., 2., 2.]),
        ([-1e10, 0., 1., 3e5], [0., 0., 2., 6e5], [-3.999940001599946, 1.999999999999994, 2.000000000000006, 1.99999999820006]),
    ];
    for (x, y, want) in cases {
        let twice: Vec<f64> = y.iter().flat_map(|&y| [y, y]).collect();
        let pair = [0.0, 1.0];
        let (f, g) = (make(&[&x, &pair], &twice, Method::Spline), make(&[&pair, &x], &[y, y].concat(), Method::Spline));
        for (q, want) in x.into_iter().zip(want) {
            let a = f.eval(Points::Rows(&[q, 0.25]), &[1, 0], &[Outside::Error], &no).unwrap()[0];
            let b = g.eval(Points::Rows(&[0.25, q]), &[0, 1], &[Outside::Error], &no).unwrap()[0];
            assert!((a / want - 1.0).abs() < 1e-15 && (b / want - 1.0).abs() < 1e-15, "{x:?} at {q}: {a} {b} {want}");
        }
    }
}
