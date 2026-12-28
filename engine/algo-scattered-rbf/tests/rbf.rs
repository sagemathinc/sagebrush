use int_rbf::*;
use std::cell::Cell;
use std::hash::Hasher;

const NEVER: Cancel = &|| false;

/// Repeatable numbers: the standard library's hash of a counter.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 += 1 << 32;
        let mut h = std::collections::hash_map::DefaultHasher::new();
        h.write_u64(self.0);
        h.finish()
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn vec(&mut self, n: usize) -> Vec<f64> {
        (0..n).map(|_| 2.0 * self.unit() - 1.0).collect()
    }
}

fn opt(kernel: Kernel, shape: f64, degree: Option<i32>) -> Options {
    Options { kernel, shape, degree }
}

fn shape(k: Kernel) -> f64 {
    if k.min_degree() >= 0 && k != Kernel::Multiquadric { 1.0 } else { 4.0 }
}

fn fit(x: &[f64], d: usize, y: &[f64], l: f64, o: Options) -> Result<Rbf, Error> {
    Rbf::fit(x, d, y, Smoothing::Same(l), &o, NEVER)
}

fn close(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        assert!((x - y).abs() <= tol, "at {i}: {x} and {y}");
    }
}

#[test]
fn two_points_by_hand() {
    // linear kernel, d = 1, x = 0, 1, y = 0, 1: a1 + a2 = 0, -a2 + b = 0, -a1 + b = 1: a = (-1/2, 1/2), b = 1/2,
    // and f is the straight line between the points, constant outside
    let f = fit(&[0.0, 1.0], 1, &[0.0, 1.0], 0.0, opt(Kernel::Linear, 1.0, None)).unwrap();
    close(f.kernel_coefficients(), &[-0.5, 0.5], 1e-15);
    close(f.polynomial_coefficients(), &[0.5], 1e-15);
    close(&f.eval(&[-3.0, 0.25, 0.75, 9.0], NEVER).unwrap(), &[0.0, 0.25, 0.75, 1.0], 1e-15);
    close(&f.gradient(&[-3.0, 0.25, 9.0], NEVER).unwrap(), &[0.0, 1.0, 0.0], 1e-15);
    assert_eq!(f.gradient(&[1.0], NEVER), Err(Error::AtPoint { point: 0, cause: Box::new(Error::NotDifferentiable { centre: 1 }) }));
    // Gaussian, one point, smoothing 1: (1 + 1) a = 3
    let f = fit(&[5.0], 1, &[3.0], 1.0, opt(Kernel::Gaussian, 1.0, None)).unwrap();
    close(f.kernel_coefficients(), &[1.5], 1e-15);
    close(&f.eval(&[6.0], NEVER).unwrap(), &[1.5 * (-1f64).exp()], 1e-15);
}

#[test]
fn natural_spline_on_five_points() {
    // second method: the tridiagonal system for the second derivatives of the natural cubic spline
    let x = [0.0, 1.0, 2.5, 3.0, 5.0];
    let y = [1.0, -1.0, 0.5, 2.0, 0.0];
    let f = fit(&x, 1, &y, 0.0, opt(Kernel::Cubic, 1.0, None)).unwrap();
    let h: Vec<f64> = x.windows(2).map(|w| w[1] - w[0]).collect();
    let (mut diag, mut rhs) = (vec![], vec![]);
    for i in 1..4 {
        diag.push(2.0 * (h[i - 1] + h[i]));
        rhs.push(6.0 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]));
    }
    for i in 1..3 {
        let w = h[i] / diag[i - 1];
        diag[i] -= w * h[i];
        rhs[i] -= w * rhs[i - 1];
    }
    let mut m = [0.0; 5];
    for i in (0..3).rev() {
        m[i + 1] = (rhs[i] - if i < 2 { h[i + 1] * m[i + 2] } else { 0.0 }) / diag[i];
    }
    let (mut at, mut want) = (vec![], vec![]);
    for i in 0..4 {
        for j in 0..=10 {
            let t = x[i] + h[i] * j as f64 / 10.0;
            let (l, r) = (x[i + 1] - t, t - x[i]);
            at.push(t);
            want.push((m[i] * l * l * l + m[i + 1] * r * r * r) / (6.0 * h[i]) + (y[i] / h[i] - m[i] * h[i] / 6.0) * l + (y[i + 1] / h[i] - m[i + 1] * h[i] / 6.0) * r);
        }
    }
    close(&f.eval(&at, NEVER).unwrap(), &want, 1e-13);
}

#[test]
fn interpolates_smooths_and_reproduces() {
    let mut r = Rng(1);
    for kernel in Kernel::ALL {
        for d in 1..=3 {
            // the blocks of 32 reflectors and 128 columns are both crossed
            for n in [12, 40, 170, 300] {
                let x: Vec<f64> = if d == 1 { (0..n).map(|i| i as f64 / n as f64 * 9.0).collect() } else { r.vec(n * d) };
                let y = r.vec(n * 5);
                let e = shape(kernel) * (n as f64).powf(1.0 / d as f64) / 3.0;
                let e = if d == 1 { e / 4.0 } else { e };
                let f = match fit(&x, d, &y, 0.0, opt(kernel, e, None)) {
                    Ok(f) => f,
                    // -s^5 on many points with random values: rounding a in f64 alone costs more than the 1e-6 allowed
                    Err(Error::IllConditioned { .. }) if kernel == Kernel::Quintic && n >= 170 => continue,
                    Err(e) => panic!("{kernel:?} {d} {n} {e:?}"),
                };
                let scale = f.kernel_coefficients().iter().fold(1.0f64, |m, v| m.max(v.abs())) * (if d == 1 { 9.0 } else { 3.5 } * e).powi(5).max(1.0);
                close(&f.eval(&x, NEVER).unwrap(), &y, f.report().residual + 1e-14); // (max |y| < 1 here)
                assert!(f.report().residual <= 1e-14 * scale, "{kernel:?} {d} {n} {:?}", f.report());
                assert!(f.report().moment <= 1e-14);
                let l: Vec<f64> = (0..n).map(|_| 0.01 + r.unit()).collect();
                let f = Rbf::fit(&x, d, &y, Smoothing::Each(&l), &opt(kernel, e, None), NEVER).unwrap();
                let v = f.eval(&x, NEVER).unwrap();
                let want: Vec<f64> = (0..n * 5).map(|i| (y[i] - v[i]) / l[i / 5]).collect();
                // row i of the system: (y_i - f(x_i)) / l_i - a_i = residual_i / l_i, with l_i >= 0.01
                let residual = f.report().residual;
                close(f.kernel_coefficients(), &want, (residual + 1e-14) / 0.01);
            }
        }
    }
}

#[test]
fn many_monomials() {
    // d = 4, degree 4: 70 monomials, three blocks of reflectors; a polynomial of degree 4 comes back
    let mut r = Rng(2);
    let (x, at) = (r.vec(4 * 200), r.vec(4 * 20));
    let p = |v: &[f64]| 1.0 + v[0] * v[1] * v[2] * v[3] - 2.0 * v[3].powi(4) + v[1];
    let y: Vec<f64> = x.chunks(4).map(p).collect();
    let f = fit(&x, 4, &y, 0.0, opt(Kernel::ThinPlate, 2.0, Some(4))).unwrap();
    assert_eq!(f.report().monomials, 70);
    assert_eq!(f.exponents().len(), 280);
    let want: Vec<f64> = at.chunks(4).map(p).collect();
    close(&f.eval(&at, NEVER).unwrap(), &want, 1e-12);
    assert!(f.kernel_coefficients().iter().all(|a| a.abs() < 1e-12));
    // as many points as monomials: the polynomial alone
    let f = fit(&x[..280], 4, &y[..70], 0.0, opt(Kernel::ThinPlate, 2.0, Some(4))).unwrap();
    assert!(f.kernel_coefficients().iter().all(|&a| a == 0.0 || a.abs() < 1e-9));
    assert!(f.report().condition > 1.0 && f.report().condition < 1e6);
}

#[test]
fn refusals() {
    let g = opt(Kernel::Gaussian, 1.0, None);
    let x = [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0];
    let y = [1.0, 2.0, 3.0, 4.0];
    let err = |x: &[f64], d: usize, y: &[f64], l: f64, o: Options| fit(x, d, y, l, o).unwrap_err();
    assert_eq!(err(&x, 0, &y, 0.0, g), Error::Dimension);
    assert_eq!(err(&x[..7], 2, &y, 0.0, g), Error::Length(Input::Points));
    assert_eq!(err(&x, 2, &y[..3], 0.0, g), Error::Length(Input::Values));
    assert_eq!(err(&x, 2, &[], 0.0, g), Error::NoValues);
    assert_eq!(err(&[], 2, &y, 0.0, g), Error::TooFewPoints { needed: Some(1) });
    for e in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(err(&x, 2, &y, 0.0, opt(Kernel::Gaussian, e, None)), Error::Shape);
    }
    assert_eq!(err(&x, 2, &y, 0.0, opt(Kernel::Gaussian, 1.0, Some(-2))), Error::Degree);
    for k in Kernel::ALL {
        if k.min_degree() >= 0 {
            assert_eq!(err(&x, 2, &y, 0.0, opt(k, 1.0, Some(k.min_degree() - 1))), Error::DegreeTooSmall { smallest: k.min_degree() });
        }
    }
    assert_eq!(err(&x, 4, &y[..2], 0.0, opt(Kernel::WendlandC2, 1.0, None)), Error::KernelDimension);
    assert_eq!(err(&x, 2, &y, 0.0, opt(Kernel::Quintic, 1.0, None)), Error::TooFewPoints { needed: Some(6) });
    assert_eq!(err(&x, 2, &y, 0.0, opt(Kernel::Quintic, 1.0, Some(i32::MAX))), Error::TooFewPoints { needed: None });
    assert_eq!(err(&x, 2, &[1.0, f64::NAN, 0.0, 0.0], 0.0, g), Error::NonFinite(Input::Values, 1));
    assert_eq!(err(&[0.0, f64::INFINITY], 1, &y[..2], 0.0, g), Error::NonFinite(Input::Points, 1));
    assert_eq!(err(&x, 2, &y, f64::NAN, g), Error::NonFinite(Input::Smoothing, 0));
    assert_eq!(err(&x, 2, &y, -1.0, g), Error::NegativeSmoothing(0));
    assert_eq!(Rbf::fit(&x, 2, &y, Smoothing::Each(&[0.0; 3]), &g, NEVER).unwrap_err(), Error::Length(Input::Smoothing));
    // collinear points with m = 1
    let line: Vec<f64> = (0..10).flat_map(|i| [0.1 * i as f64, 0.3 * i as f64 + 0.7]).collect();
    assert_eq!(err(&line, 2, &[0.0; 10], 0.0, opt(Kernel::ThinPlate, 1.0, None)), Error::RankDeficient { rank: 2, columns: 3 });
    assert_eq!(err(&line, 2, &[0.0; 10], 1.0, opt(Kernel::ThinPlate, 1.0, None)), Error::RankDeficient { rank: 2, columns: 3 });
    // a flat Gaussian
    let many: Vec<f64> = (0..60).map(|i| i as f64).collect();
    assert!(matches!(err(&many, 1, &many, 0.0, opt(Kernel::Gaussian, 1e-3, None)), Error::IllConditioned { .. }));
    // evaluation points
    let f = fit(&x, 2, &y, 0.0, g).unwrap();
    assert_eq!(f.eval(&[0.0], NEVER).unwrap_err(), Error::Length(Input::Evaluation));
    assert_eq!(f.eval(&[0.0, f64::NAN], NEVER).unwrap_err(), Error::NonFinite(Input::Evaluation, 1));
    assert_eq!(f.eval(&[], NEVER).unwrap(), vec![]);
    let l = |q| LocalRbf::new(&x, 2, &y, Smoothing::Same(0.0), q, &g, NEVER).err();
    assert_eq!(l(0), Some(Error::Neighbours));
    assert_eq!(l(usize::MAX), None);
}

#[test]
fn equal_points() {
    let o = opt(Kernel::ThinPlate, 1.0, None);
    // points 1 and 4 are equal (-0 = 0)
    let x = [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, -0.0, 0.3, 0.6];
    let y = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
    assert_eq!(fit(&x, 2, &y, 0.0, o).unwrap_err(), Error::EqualPoints(1, 4));
    // one of them with smoothing: solvable, and the other one is interpolated
    let f = Rbf::fit(&x, 2, &y, Smoothing::Each(&[0.0, 0.0, 0.0, 0.0, 0.5, 0.0]), &o, NEVER).unwrap();
    close(&f.eval(&x[..8], NEVER).unwrap(), &y[..4], 1e-14);
    assert!((f.kernel_coefficients()[4] - (5.0 - 2.0) / 0.5).abs() < 1e-13);
    // two equal points and a linear kernel: K = 0, f is the mean
    let f = fit(&[2.0, 2.0], 1, &[1.0, 4.0], 1.0, opt(Kernel::Linear, 1.0, None)).unwrap();
    close(&f.eval(&[2.0, 7.0], NEVER).unwrap(), &[2.5, 2.5], 1e-15);
}

#[test]
fn equal_points_matter_to_the_local_form_only_where_one_system_holds_both() {
    let o = opt(Kernel::Linear, 1.0, None);
    let x = [0.0, 1.0, 2.0, 10.0, 11.0, 11.0];
    let y = [0.0, 1.0, 4.0, 3.0, 5.0, 6.0];
    let f = LocalRbf::new(&x, 1, &y, Smoothing::Same(0.0), 2, &o, NEVER).unwrap();
    close(&f.eval(&[0.5, 1.5, 10.0], NEVER).unwrap(), &[0.5, 2.5, 3.0], 1e-15);
    // (of points equally far the first ones: 10 and the first 11)
    assert_eq!(f.neighbours(&[10.4], NEVER).unwrap(), [3, 4]);
    // the number of the evaluation point; the pair's within its neighbours
    assert_eq!(f.eval(&[0.5, 12.0], NEVER).unwrap_err(), Error::AtPoint { point: 1, cause: Box::new(Error::EqualPoints(0, 1)) });
    let f = LocalRbf::new(&x, 1, &y, Smoothing::Same(0.0), 1, &o, NEVER).unwrap();
    assert_eq!(f.eval(&[12.0], NEVER).unwrap(), [5.0]);
}

/// `evaluate` from what a fit gives back is `Rbf::eval`, bit for bit, in any number of dimensions.
#[test]
fn values_from_the_coefficients() {
    let mut r = Rng(77);
    for kernel in Kernel::ALL {
        for (d, k, n, size, degree) in [(1, 1, 9, 1.0, None), (2, 3, 40, 1e-290, Some(2)), (3, 2, 30, 1e300, None), (27, 1, 60, 1.0, None)] {
            if (kernel == Kernel::WendlandC2 && d > 3) || (kernel == Kernel::Quintic && d > 3) {
                continue;
            }
            let (x, y, at) = (r.vec(n * d), r.vec(n * k).iter().map(|v| v * size).collect::<Vec<_>>(), r.vec(11 * d));
            let o = opt(kernel, 1.5, degree);
            let f = match fit(&x, d, &y, 0.0, o) {
                Err(Error::IllConditioned { .. }) => continue,
                f => f.unwrap(),
            };
            let (a, b, (shift, scale)) = (f.kernel_coefficients(), f.polynomial_coefficients(), f.shift_scale());
            let got = evaluate(&x, d, a, b, shift, scale, &o, &at, NEVER).unwrap();
            assert_eq!(got, f.eval(&at, NEVER).unwrap(), "{kernel:?} {d}");
            assert_eq!(evaluate(&x, d, a, b, shift, scale, &o, &at, &|| true), Err(Error::Cancelled));
            assert_eq!(evaluate(&x, d, a, b, &shift[1..], scale, &o, &at, NEVER), Err(Error::Length(Input::Values)));
        }
    }
}

/// 25 coordinates: f(x_i) = y_i, for the linear kernel by a system solved here with the definition alone.
#[test]
fn many_dimensions() {
    let (d, n) = (25, 40);
    let mut r = Rng(5);
    let (x, y) = (r.vec(n * d), r.vec(n));
    let f = fit(&x, d, &y, 0.0, opt(Kernel::Linear, 1.0, None)).unwrap();
    close(&f.eval(&x, NEVER).unwrap(), &y, 1e-14);
    let (a, at) = (f.kernel_coefficients(), r.vec(d));
    let dist = |i: usize| x[i * d..(i + 1) * d].iter().zip(&at).map(|(p, q)| (p - q) * (p - q)).sum::<f64>().sqrt();
    let want = f.polynomial_coefficients()[0] - (0..n).map(|i| a[i] * dist(i)).sum::<f64>();
    close(&f.eval(&at, NEVER).unwrap(), &[want], 1e-13);
    assert!(a.iter().sum::<f64>().abs() < 1e-14);
    let local = LocalRbf::new(&x, d, &y, Smoothing::Same(0.0), n, &opt(Kernel::Linear, 1.0, None), NEVER).unwrap();
    assert_eq!(local.eval(&at, NEVER).unwrap(), f.eval(&at, NEVER).unwrap());
}

#[test]
fn bad_scales() {
    let o = opt(Kernel::ThinPlate, 1.0, None);
    let mut r = Rng(5);
    let (x, y, at) = (r.vec(60), r.vec(30), r.vec(20));
    let plain = fit(&x, 2, &y, 0.0, o).unwrap().eval(&at, NEVER).unwrap();
    // powers of two in y change nothing, not even a bit
    for s in [2f64.powi(900), 2f64.powi(-900)] {
        let y2: Vec<f64> = y.iter().map(|v| v * s).collect();
        let v = fit(&x, 2, &y2, 0.0, o).unwrap().eval(&at, NEVER).unwrap();
        assert!(v.iter().zip(&plain).all(|(a, b)| *a == b * s));
    }
    // scaled points: the thin plate's interpolant is the same function; very far from 1 it is refused or right
    for p in [-1000, -400, -200, -60, 60, 200, 400, 900] {
        let s = 2f64.powi(p);
        let (x2, at2): (Vec<f64>, Vec<f64>) = (x.iter().map(|v| v * s).collect(), at.iter().map(|v| v * s).collect());
        match fit(&x2, 2, &y, 0.0, o) {
            Ok(f) => {
                assert!(p.abs() <= 400);
                close(&f.eval(&at2, NEVER).unwrap(), &plain, 1e-9)
            }
            Err(e) => assert!(p.abs() >= 400 && matches!(e, Error::Range | Error::IllConditioned { .. }), "{p} {e:?}"),
        }
    }
    // the quintic's K near the bottom of the range: right or refused, never read from subnormal numbers
    let q = opt(Kernel::Quintic, 1.0, None);
    let plain = fit(&x, 2, &y, 0.0, q).unwrap().eval(&at, NEVER).unwrap();
    let mut refused = 0;
    for p in (-230..-150).step_by(3) {
        let s = 2f64.powi(p);
        let (x2, at2): (Vec<f64>, Vec<f64>) = (x.iter().map(|v| v * s).collect(), at.iter().map(|v| v * s).collect());
        match fit(&x2, 2, &y, 0.0, q) {
            Ok(f) => close(&f.eval(&at2, NEVER).unwrap(), &plain, 1e-6),
            Err(e) => {
                assert_eq!(e, Error::Range);
                refused += 1;
            }
        }
    }
    assert!(refused > 0 && refused < 27);
    // one large value among small ones, a zero column, and subnormal values
    let mut y3: Vec<f64> = y.iter().flat_map(|&v| [v, 0.0, v * 1e-310]).collect();
    y3[0] = 1e300;
    let f = fit(&x, 2, &y3, 0.0, o).unwrap();
    let v = f.eval(&x, NEVER).unwrap();
    assert!((v[0] / 1e300 - 1.0).abs() < 1e-13);
    assert!(v.chunks(3).all(|c| c[1] == 0.0));
    assert!(v.chunks(3).zip(y3.chunks(3)).all(|(a, b)| (a[2] - b[2]).abs() <= 1e-320));
    // far away: right or refused
    let g = fit(&x, 2, &y, 0.0, opt(Kernel::Gaussian, 3.0, None)).unwrap();
    assert_eq!(g.eval(&[1e200, 0.0], NEVER).unwrap(), vec![0.0]);
    assert_eq!(g.gradient(&[1e300, 0.0], NEVER).unwrap(), vec![0.0, 0.0]);
    let g = fit(&x, 2, &y, 0.0, opt(Kernel::Gaussian, 1e10, None)).unwrap();
    assert_eq!(g.gradient(&[1e300, 0.0], NEVER).unwrap(), vec![0.0, 0.0]);
    assert!(fit(&x, 2, &y, 0.0, opt(Kernel::Quintic, 1.0, None)).unwrap().eval(&[1e200, 0.0], NEVER).is_err());
}

#[test]
fn local_is_global_on_the_neighbours() {
    let mut r = Rng(9);
    for kernel in Kernel::ALL {
        let (n, d, q) = (300, 2, 17);
        let (x, y, at) = (r.vec(n * d), r.vec(n * 2), r.vec(50 * d));
        let o = opt(kernel, 3.0 * shape(kernel), None);
        let f = LocalRbf::new(&x, d, &y, Smoothing::Same(0.0), q, &o, NEVER).unwrap();
        let (v, g, near) = (f.eval(&at, NEVER).unwrap(), f.gradient(&at, NEVER).unwrap(), f.neighbours(&at, NEVER).unwrap());
        for (i, p) in at.chunks(d).enumerate() {
            // a scan
            let mut order: Vec<(f64, u32)> = (0..n).map(|j| ((0..d).map(|t| (p[t] - x[j * d + t]).powi(2)).sum(), j as u32)).collect();
            order.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let mut want: Vec<u32> = order[..q].iter().map(|o| o.1).collect();
            want.sort();
            assert_eq!(&near[i * q..(i + 1) * q], want);
            let sx: Vec<f64> = want.iter().flat_map(|&j| x[j as usize * d..(j as usize + 1) * d].to_vec()).collect();
            let sy: Vec<f64> = want.iter().flat_map(|&j| y[j as usize * 2..(j as usize + 1) * 2].to_vec()).collect();
            let s = fit(&sx, d, &sy, 0.0, o).unwrap();
            assert_eq!(s.eval(p, NEVER).unwrap(), &v[i * 2..(i + 1) * 2]);
            assert_eq!(s.gradient(p, NEVER).unwrap(), &g[i * 4..(i + 1) * 4]);
        }
        // q >= n is the global form
        let all = LocalRbf::new(&x, d, &y, Smoothing::Same(0.1), 1000, &o, NEVER).unwrap().eval(&at, NEVER).unwrap();
        assert_eq!(all, fit(&x, d, &y, 0.1, o).unwrap().eval(&at, NEVER).unwrap());
    }
    // the error names the first evaluation point whose neighbours lie on a line
    let x = [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 50.0, 0.0, 51.0, 0.0, 52.0, 0.0];
    let f = LocalRbf::new(&x, 2, &[0.0; 6], Smoothing::Same(0.0), 3, &opt(Kernel::Cubic, 1.0, None), NEVER).unwrap();
    assert_eq!(f.eval(&[0.1, 0.1, 51.0, 1.0, 51.5, 0.0], NEVER).unwrap_err(), Error::AtPoint { point: 1, cause: Box::new(Error::RankDeficient { rank: 2, columns: 3 }) });
}

#[test]
fn large_system_without_the_kept_matrix() {
    // above 4096 points the matrix is formed again for each residual
    let n = 4200;
    let mut r = Rng(11);
    let x = r.vec(2 * n);
    let y: Vec<f64> = x.chunks(2).map(|p| (3.0 * p[0]).sin() * p[1]).collect();
    let f = fit(&x, 2, &y, 1e-3, opt(Kernel::ThinPlate, 1.0, None)).unwrap();
    assert!(f.report().residual < 1e-13, "{:?}", f.report());
}

#[test]
fn cancel_everywhere() {
    let mut r = Rng(3);
    let (n, d) = (300, 2);
    let (x, y) = (r.vec(n * d), r.vec(n * 2));
    let o = opt(Kernel::Cubic, 1.0, Some(3));
    for local in [false, true] {
        let calls = Cell::new(0usize);
        let run = |stop: usize| {
            calls.set(0);
            let c = || {
                calls.set(calls.get() + 1);
                calls.get() > stop
            };
            if local {
                LocalRbf::new(&x, d, &y, Smoothing::Same(0.0), 20, &o, &c).and_then(|f| f.eval(&x[..40], &c))
            } else {
                Rbf::fit(&x, d, &y, Smoothing::Same(0.0), &o, &c).and_then(|f| f.eval(&x[..40], &c))
            }
        };
        assert!(run(usize::MAX).is_ok());
        let total = calls.get();
        assert!(total > 1000);
        for stop in (0..total).step_by(37) {
            assert_eq!(run(stop), Err(Error::Cancelled));
            assert_eq!(calls.get(), stop + 1);
        }
    }
}

#[test]
fn nothing_panics() {
    // hostile numbers in every place; an Ok must be finite and small in residual
    let odd = [0.0, -0.0, 1.0, -1.0, 1e-320, 5e-324, 1e-160, 1e160, 1e300, f64::MAX, -f64::MAX, f64::MIN_POSITIVE, 1.0 + f64::EPSILON, 2f64.powi(1000), f64::NAN, f64::INFINITY];
    let mut r = Rng(77);
    let (mut good, mut refused) = (0, 0);
    for trial in 0..60_000 {
        let kernel = Kernel::ALL[r.below(9)];
        let d = 1 + r.below(3);
        let n = r.below(12);
        let k = 1 + r.below(2);
        let nasty = r.below(4);
        let number = |r: &mut Rng, spread: usize| if r.below(12) < spread { odd[r.below(if trial % 5 == 0 { 16 } else { 14 })] } else { r.unit() * 4.0 - 2.0 };
        let x: Vec<f64> = (0..n * d).map(|_| number(&mut r, nasty)).collect();
        let y: Vec<f64> = (0..n * k).map(|_| number(&mut r, nasty)).collect();
        let l: Vec<f64> = (0..n).map(|_| if r.below(2) == 0 { 0.0 } else { number(&mut r, nasty).abs() }).collect();
        let at: Vec<f64> = (0..3 * d).map(|_| number(&mut r, nasty)).collect();
        let e = if r.below(4) == 0 { odd[r.below(16)] } else { 0.1 + 3.0 * r.unit() };
        let o = opt(kernel, e, if r.below(3) == 0 { Some(r.below(6) as i32 - 2) } else { None });
        match Rbf::fit(&x, d, &y, Smoothing::Each(&l), &o, NEVER) {
            Ok(f) => {
                good += 1;
                assert!(f.report().residual <= f.report().bound && f.report().bound <= 1e-6 && f.report().moment < 1e-10, "{:?}", f.report());
                assert!(f.kernel_coefficients().iter().chain(f.polynomial_coefficients()).all(|v| v.is_finite()));
                for v in [f.eval(&at, NEVER), f.gradient(&at, NEVER)].into_iter().flatten() {
                    assert!(v.iter().all(|v| v.is_finite()));
                }
            }
            Err(e) => {
                refused += 1;
                assert_ne!(e, Error::Internal);
                assert!(!e.to_string().is_empty());
            }
        }
        if let Ok(f) = LocalRbf::new(&x, d, &y, Smoothing::Each(&l), r.below(9), &o, NEVER) {
            for v in [f.eval(&at, NEVER), f.gradient(&at, NEVER)] {
                match v {
                    Ok(v) => assert!(v.iter().all(|v| v.is_finite())),
                    Err(e) => assert!(matches!(e, Error::AtPoint { .. } | Error::NonFinite(..) | Error::Range), "{e:?}"),
                }
            }
        }
    }
    println!("hostile input: {good} solved, {refused} refused");
    assert!(good > 1000 && refused > 1000);
}

#[test]
fn ties_go_to_the_smaller_index() {
    // points of a lattice in random order, evaluation points on it and half way: most q-th distances are shared
    let mut r = Rng(21);
    let (side, d) = (18, 2);
    let n = side * side;
    let mut order: Vec<usize> = (0..n).collect();
    (1..n).rev().for_each(|i| order.swap(i, r.below(i + 1)));
    let x: Vec<f64> = order.iter().flat_map(|&i| [(i % side) as f64, (i / side) as f64]).collect();
    let at: Vec<f64> = (0..600).map(|_| r.below(2 * side) as f64 / 2.0).collect();
    for q in [1, 2, 3, 5, 6, 10, 31] {
        let f = LocalRbf::new(&x, d, &vec![0.0; n], Smoothing::Same(0.0), q, &opt(Kernel::Linear, 1.0, None), NEVER).unwrap();
        let near = f.neighbours(&at, NEVER).unwrap();
        for (p, near) in at.chunks(d).zip(near.chunks(q)) {
            let mut scan: Vec<(u64, u32)> = (0..n).map(|j| ((16.0 * ((p[0] - x[2 * j]).powi(2) + (p[1] - x[2 * j + 1]).powi(2))) as u64, j as u32)).collect();
            scan.sort();
            let mut want: Vec<u32> = scan[..q].iter().map(|s| s.1).collect();
            want.sort();
            assert_eq!(near, want);
        }
    }
}

/// Kernels that are flat on the data, or a tight cluster: K's rounding errors dominate the reduced matrix, while its
/// condition (often 1) and the residual with the rounded K look perfect. All were once answered with wrong values.
#[test]
fn digits_lost_in_k_are_refused() {
    let ill = |r: Result<Vec<f64>, Error>| {
        let e = r.unwrap_err();
        let e = if let Error::AtPoint { cause, .. } = e { *cause } else { e };
        assert!(matches!(e, Error::IllConditioned { bound: Some(b), .. } if b > 1e-6), "{e:?}");
        assert!(e.to_string().contains("relative residual"));
    };
    let square = |h: f64| vec![0.0, 0.0, h, 0.0, 0.0, h, h, h];
    let (h, q) = (9.815554546215256e-05, 0.002467573873197232);
    let cube: Vec<f64> = (0..8).flat_map(|i| [i >> 2 & 1, i >> 1 & 1, i & 1].map(|b| b as f64 * q)).collect();
    let step = [0.0, 1.0];
    let rows: Vec<(Kernel, f64, i32, usize, Vec<f64>, Vec<f64>)> = vec![
        (Kernel::Multiquadric, 4e-8, 0, 1, step.to_vec(), step.to_vec()),
        (Kernel::Multiquadric, 5e-8, 0, 1, step.to_vec(), step.to_vec()),
        (Kernel::Multiquadric, 1e-6, 0, 1, step.to_vec(), step.to_vec()),
        (Kernel::InverseQuadratic, 4e-8, 0, 1, step.to_vec(), step.to_vec()),
        (Kernel::InverseMultiquadric, 4e-8, 0, 1, step.to_vec(), step.to_vec()),
        (Kernel::Gaussian, 3e-4, 1, 2, square(1.0), vec![0.0, 1.0, 1.0, 0.0]),
        (Kernel::Gaussian, 1e-3, 1, 2, square(1.0), vec![0.0, 1.0, 1.0, 0.0]),
        (Kernel::ThinPlate, 1.0, 1, 1, vec![0.0, 1e-7, 3e-7, 1.0], vec![0.0, 1.0, 0.0, 0.0]),
        (Kernel::InverseMultiquadric, 1.0, 1, 2, square(2e-4), vec![9.0, -4.0, -8.0, 6.0]),
        (Kernel::Gaussian, 1.0, 1, 1, vec![0.0, h, 2.0 * h], vec![5.2, -6.2, -5.9]),
        (Kernel::InverseQuadratic, 1.0, 1, 3, cube, vec![3.9, -4.5, 3.9, 7.5, 5.6, 9.0, 5.9, 0.5]),
    ];
    for (kernel, e, m, d, x, y) in rows {
        let o = opt(kernel, e, Some(m));
        ill(fit(&x, d, &y, 0.0, o).map(|f| f.kernel_coefficients().to_vec()));
        ill(LocalRbf::new(&x, d, &y, Smoothing::Same(0.0), y.len(), &o, NEVER).unwrap().eval(&x[..d], NEVER));
    }
    // too little smoothing to help
    ill(fit(&step, 1, &step, 1e-20, opt(Kernel::Multiquadric, 1e-7, None)).map(|f| f.kernel_coefficients().to_vec()));
}

#[test]
fn two_points_at_every_flatness() {
    // x = 0, 1, y = 0, 1, m = 0: a = (-A, A), A = 1/(2 (phi(0) - phi(1))), b = 1/2, so
    // f(x) = 1/2 + (phi(x-1) - phi(x)) / (2 (phi(0) - phi(1))); each difference has a form without cancellation
    let diff = |k: Kernel, s: f64, t: f64| {
        let (p, q) = (1.0 + s * s, 1.0 + t * t);
        let up = (t - s) * (t + s);
        match k {
            Kernel::Multiquadric => up / (p.sqrt() + q.sqrt()),
            Kernel::InverseMultiquadric => up / ((p.sqrt() + q.sqrt()) * p.sqrt() * q.sqrt()),
            Kernel::InverseQuadratic => up / (p * q),
            _ => -(-s * s).exp() * (-up).exp_m1(),
        }
    };
    for kernel in [Kernel::Multiquadric, Kernel::InverseMultiquadric, Kernel::InverseQuadratic, Kernel::Gaussian] {
        let (mut good, mut refused) = (0, 0);
        for i in 0..200 {
            let e = 10f64.powf(-0.05 * i as f64);
            let at = [0.25, 0.6, 2.0];
            match fit(&[0.0, 1.0], 1, &[0.0, 1.0], 0.0, opt(kernel, e, Some(0))) {
                Ok(f) => {
                    let want: Vec<f64> = at.iter().map(|x| 0.5 + diff(kernel, e * (x - 1.0), e * x) / (2.0 * diff(kernel, 0.0, e))).collect();
                    close(&f.eval(&at, NEVER).unwrap(), &want, 5e-6);
                    good += 1;
                }
                Err(e) => {
                    assert!(matches!(e, Error::IllConditioned { .. }), "{e:?}");
                    refused += 1;
                }
            }
        }
        assert!(good >= 80 && refused >= 80, "{kernel:?} {good} {refused}");
    }
}

#[test]
fn condition_of_the_polynomial_part() {
    // n = M: no reduced matrix, but b depends on the data as badly as P's columns allow
    let f = fit(&[0.0, 1e-9, 1.0], 1, &[0.0, 1.0, 0.0], 0.0, opt(Kernel::Linear, 1.0, Some(2))).unwrap();
    assert!(f.report().condition > 1e8, "{:?}", f.report());
}

#[test]
fn lost_coefficients_are_refused() {
    // a is far below the smallest f64 here, but not zero
    let o = opt(Kernel::Cubic, 1.0, None);
    assert_eq!(fit(&[0.0, 1e50, 3e50, 4e50], 1, &[1e-200, -2e-200, 1e-200, 3e-200], 0.0, o).unwrap_err(), Error::Range);
    assert_eq!(fit(&[0.0, 5.0], 1, &[1e-200, 2e-200], 1e200, opt(Kernel::Gaussian, 1.0, None)).unwrap_err(), Error::Range);
    // subnormal values: the returned a, b satisfy the system up to the reported bound, or it is refused
    let mut r = Rng(31);
    let (mut good, mut refused) = (0, 0);
    for p in (300..324).chain([324; 40]) {
        let x = [0.0, 0.7, 1.1, 2.0, 3.1];
        let y: Vec<f64> = (0..5).map(|_| (2.0 * r.unit() - 1.0) * 10f64.powi(-p + 300) * 1e-300).collect();
        let top = y.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        match fit(&x, 1, &y, 0.0, opt(Kernel::Gaussian, 1.0, None)) {
            Ok(f) => {
                good += 1;
                // (2^500 in two steps: exact)
                let up = 2f64.powi(500);
                for i in 0..5 {
                    let s: f64 = (0..5).map(|j| f.kernel_coefficients()[j] * up * (-(x[i] - x[j]) * (x[i] - x[j])).exp()).sum();
                    assert!((s - y[i] * up).abs() <= (f.report().bound + 1e-14) * top * up, "{p} {:?}", f.report());
                }
            }
            Err(e) => {
                assert_eq!(e, Error::Range);
                refused += 1;
            }
        }
    }
    assert!(good >= 10 && refused >= 3, "{good} {refused}");
}

#[test]
fn gradient_where_s_squared_overflows() {
    // left of both points f is constant; s^2 is finite for the first point and overflows for the second
    let x = [0.0, 2f64.powi(510)];
    for kernel in [Kernel::Linear, Kernel::Multiquadric] {
        let f = fit(&x, 1, &[0.0, 1e160], 0.0, opt(kernel, 1.0, None)).unwrap();
        close(&f.gradient(&[-1e153], NEVER).unwrap(), &[0.0], 1e-6);
        let refused = Err(Error::AtPoint { point: 0, cause: Box::new(Error::Range) });
        assert_eq!(f.gradient(&[-1.32e154], NEVER), refused);
        assert_eq!(f.eval(&[-1.32e154], NEVER), refused);
    }
}

fn thin(e: f64) -> Options {
    opt(Kernel::ThinPlate, e, None)
}

/// Points of a line whose coordinates carry an offset: rounding the coordinates moves them off the line by far more
/// than the arithmetic's own rounding. All of these were once answered, with values up to 1e9 beside the line.
#[test]
fn rounded_points_on_a_line_are_refused() {
    let y: Vec<f64> = (0..40).map(|i| (i as f64).sin()).collect();
    let deficient = |x: &[f64], d: usize, o: Options, rank: usize, columns: usize| {
        let n = x.len() / d;
        let want = Error::RankDeficient { rank, columns };
        assert_eq!(fit(x, d, &y[..n], 0.0, o).unwrap_err(), want, "{o:?}");
        let f = LocalRbf::new(x, d, &y[..n], Smoothing::Same(0.0), 8.max(columns), &o, NEVER).unwrap();
        assert_eq!(f.eval(&x[..d], NEVER), Err(Error::AtPoint { point: 0, cause: Box::new(want) }), "{o:?}");
    };
    for n in [10, 40] {
        let x: Vec<f64> = (0..n).flat_map(|i| [500000.0 + 30.0 * i as f64, 4649776.0 + 0.1 * i as f64]).collect();
        for e in [0.01, 1.0] {
            for kernel in [Kernel::Linear, Kernel::ThinPlate, Kernel::Cubic] {
                deficient(&x, 2, opt(kernel, e, Some(1)), 2, 3);
            }
        }
    }
    for offset in [0.0, 10.0, 1e6, 1e8] {
        let x: Vec<f64> = (0..12).flat_map(|i| [offset + 0.1 * i as f64, 2.0 * offset + 0.3 * i as f64 + 0.7]).collect();
        deficient(&x, 2, thin(1.0), 2, 3);
    }
    // a plane in space, and a coordinate that is constant but for its rounding
    let x: Vec<f64> = (0..40).map(|i| (0.3 * i as f64, (i * i % 23) as f64 * 0.7)).flat_map(|(s, t)| [1e6 + s, 2e6 + t, 3e6 + 0.3 * s - 0.2 * t]).collect();
    deficient(&x, 3, thin(1.0), 3, 4);
    // (here the tolerance exceeds every later pivot, so only the constant counts: rank 1)
    let x: Vec<f64> = (0..10).flat_map(|i| [i as f64, 1e6 + (i % 2) as f64 * 2f64.powi(-33)]).collect();
    deficient(&x, 2, thin(1.0), 1, 3);
}

#[test]
fn the_rank_tolerance_on_both_sides() {
    // (-1,-1), (0,t), (1,1), (0,-t): the last pivot is t/sqrt 2 times the first. Limit: 16 sqrt(12) u + 4 sqrt(3) u, so t = 88.2 u
    let u = 2f64.powi(-53);
    let four = |c: f64, t: f64| [c - 1.0, c - 1.0, c, c + t, c + 1.0, c + 1.0, c, c - t];
    let y = [0.0; 4];
    assert_eq!(fit(&four(0.0, 80.0 * u), 2, &y, 0.0, thin(1.0)).unwrap_err(), Error::RankDeficient { rank: 2, columns: 3 });
    assert!(fit(&four(0.0, 96.0 * u), 2, &y, 0.0, thin(1.0)).is_ok());
    // at 2^20 the coordinates' own rounding decides: t = 4 sqrt(6) 2^20 u = 4.9 units in the last place
    let ulp = 2f64.powi(-32);
    assert_eq!(fit(&four(1048576.0, 4.0 * ulp), 2, &y, 0.0, thin(1.0)).unwrap_err(), Error::RankDeficient { rank: 2, columns: 3 });
    assert!(fit(&four(1048576.0, 6.0 * ulp), 2, &y, 0.0, thin(1.0)).is_ok());
    // a constant coordinate, however large, doesn't count as rounded; and one point alone has rank 1 for m = 0
    let x = [1e300, 0.0, 1e300, 1.0, 1e300, 2.0];
    assert_eq!(fit(&x, 2, &y[..3], 0.0, thin(1e-300)).unwrap_err(), Error::RankDeficient { rank: 2, columns: 3 });
    assert!(fit(&[1e300, 0.0], 2, &[2.0], 0.0, opt(Kernel::Linear, 1.0, None)).is_ok());
}

#[test]
fn the_smallest_failing_point_is_named() {
    let at = |point, cause| Err(Error::AtPoint { point, cause: Box::new(cause) });
    // point 0 has its neighbours on a line, point 3 is too far away for a choice of neighbours
    let x = [0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 0.0, 9.0];
    let f = LocalRbf::new(&x, 2, &[1.0, 2.0, 3.0, 4.0], Smoothing::Same(0.0), 3, &thin(1.0), NEVER).unwrap();
    let rank = Error::RankDeficient { rank: 2, columns: 3 };
    assert_eq!(f.eval(&[1.0, 1.0, 0.0, 8.0, 0.0, 8.0, 1e200, 0.0], NEVER), at(0, rank.clone()));
    assert_eq!(f.gradient(&[0.0, 8.0, 1.0, 1.0, 0.0, 8.0, 1e200, 0.0], NEVER), at(1, rank));
    assert_eq!(f.eval(&[0.0, 8.0, 0.0, 8.0, 1e200, 0.0, 1.0, 1.0], NEVER), at(2, Error::Range));
    assert_eq!(f.neighbours(&[0.0, 8.0, 0.0, 8.0, 1e200, 0.0], NEVER).unwrap_err(), Error::AtPoint { point: 2, cause: Box::new(Error::Range) });
}

#[test]
fn huge_coordinates_and_shapes() {
    // all x times 2^999 and e = 2^-999 is the same problem; so is x times 2^-999 with e = 2^999, for values and gradients
    let mut r = Rng(41);
    let mut sharp = 0;
    for trial in 0..300 {
        let kernel = [Kernel::Linear, Kernel::Cubic, Kernel::Quintic][trial % 3];
        let mut x = r.vec(10);
        x[1] = x[0] + 1e-9 * 10f64.powf(3.0 * r.unit());
        let y = r.vec(10);
        let plain = fit(&x, 1, &y, 0.0, opt(kernel, 1.0, None));
        for p in [999, -999] {
            let s = 2f64.powi(p);
            let big: Vec<f64> = x.iter().map(|v| v * s).collect();
            match (&plain, fit(&big, 1, &y, 0.0, opt(kernel, 1.0 / s, None))) {
                (Ok(f), Ok(g)) => {
                    assert_eq!(f.kernel_coefficients(), g.kernel_coefficients());
                    assert_eq!(f.report(), g.report());
                    sharp += usize::from(f.report().bound > 1e-9);
                }
                (Err(a), Err(b)) => assert_eq!(*a, b),
                (a, b) => panic!("{kernel:?} {p}: {:?} but {:?}", a.as_ref().map(|f| f.report()), b.map(|f| f.report())),
            }
        }
    }
    assert!(sharp > 20, "{sharp}");
    // e = 2^999, values near 1e-200: the gradient is near 1e100, not out of range
    let (e, y) = (2f64.powi(999), [1e-200, -2e-200, 1.5e-200]);
    let x = [0.0, 1.0 / e, 2.0 / e];
    let near = fit(&[0.0, 1.0, 2.0], 1, &y, 0.0, opt(Kernel::Gaussian, 1.0, None)).unwrap().gradient(&[0.5], NEVER).unwrap();
    let far = fit(&x, 1, &y, 0.0, opt(Kernel::Gaussian, e, None)).unwrap().gradient(&[0.5 / e], NEVER).unwrap();
    assert!((far[0] / e / near[0] - 1.0).abs() < 1e-14, "{far:?} {near:?}");
}
