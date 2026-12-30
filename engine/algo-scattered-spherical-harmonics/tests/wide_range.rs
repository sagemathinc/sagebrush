//! Numbers whose intermediate results leave the range of f64 although the answers don't, and tiny coefficients beside large ones.
//! Expected values: written next to each case (exact by construction), or closed forms.
use spherical_harmonics::*;
use std::f64::consts::PI;

const NC: Cancel = &never;
const KINDS: [GridKind; 4] = [GridKind::GaussLegendre, GridKind::DriscollHealy, GridKind::Equiangular, GridKind::ClenshawCurtis];

fn near(got: f64, want: f64, tol: f64, what: &str) {
    assert!((got / want - 1.0).abs() <= tol, "{what}: got {got:e}, want {want:e}");
}
fn at(q: f64, f: f64) -> Points {
    Points::new(&[q], &[f], AngleUnit::Radians).unwrap()
}
fn conv(n: Norm) -> Convention {
    Convention::new(n, false)
}
fn one(l: usize, m: usize, c: f64, conv: Convention, lmax: usize) -> RealCoeffs {
    let mut r = RealCoeffs::zeros(lmax, conv).unwrap();
    r.set(l, m, c, 0.0).unwrap();
    r
}

/// f g = 1 with f = exp(a cos q): the integral is 4 pi. (Round 2 gave 12.445, 13.75 and 0.)
#[test]
fn grid_products() {
    for a in [0.0, 360.0, 370.0, 371.0, 372.0, 500.0, 700.0] {
        for kind in KINDS {
            let g = Grid::for_degree(kind, 20, NC).unwrap();
            let list = |s: f64| g.colatitudes().iter().flat_map(|q| vec![(s * a * q.cos()).exp(); g.nlon()]).collect::<Vec<f64>>();
            near(g.inner_product(&list(1.0), &list(-1.0)).unwrap(), 4.0 * PI, 1e-12, "integral of 1");
        }
    }
    let g = Grid::new(GridKind::GaussLegendre, 2, 1, 0.0, NC).unwrap();
    for t in [1e162, 1e300] {
        near(g.inner_product(&[t, 1.0 / t], &[1.0 / t, t]).unwrap(), 4.0 * PI, 1e-14, "2 values");
    }
    // products of 1e400 that cancel
    assert_eq!(g.inner_product(&[1e200, 1e200], &[1e200, -1e200]), Ok(0.0));
    // the mean fits f64, the integral doesn't
    assert_eq!(g.integral(&[1.5e308; 2]), Err(Error::Range));
    near(g.mean(&[1.5e308; 2]).unwrap(), 1.5e308, 1e-15, "mean");
    // the north pole of this kind has weight 0: whatever stands there, the other values keep their digits
    let g = Grid::for_degree(GridKind::DriscollHealy, 2, NC).unwrap();
    let mut v = vec![1.0; g.nlat() * g.nlon()];
    let small: Vec<f64> = v.iter().map(|x| x * 3e-10).collect();
    let mut big = small.clone();
    (0..g.nlon()).for_each(|i| (v[i], big[i]) = (1e300, 1.7e308));
    near(g.inner_product(&v, &big).unwrap(), 4.0 * PI * 3e-10, 1e-14, "weight 0");
    let without: Vec<f64> = big.iter().enumerate().map(|(i, x)| if i < g.nlon() { 0.0 } else { *x }).collect();
    let on = |v: &[f64]| analyze(&g, v, 2, Convention::default(), NC).unwrap();
    assert_eq!(on(&big), on(&without));
    let field = |v: &[f64]| analyze_vector(&g, &VectorField { theta: v.to_vec(), phi: small.clone() }, 2, Convention::default(), NC).unwrap();
    assert_eq!(field(&big), field(&without));
}

/// f = (t, 1/t), g = (1/t, t) as coefficients of (1,0) and (1,1): S_fg(1) = 2, and the other quantities in closed form.
#[test]
fn spectral_products() {
    for t in [1.0, 1e100, 1e165, 1e200, 1e300] {
        let make = |a: f64, b: f64| {
            let mut r = one(1, 0, a, conv(Norm::Orthonormal), 1);
            r.set(1, 1, b, 0.0).unwrap();
            r
        };
        let (f, g) = (make(t, 1.0 / t), make(1.0 / t, t));
        near(cross_spectrum(&f, &g, PowerNorm::Energy, NC).unwrap()[1].re, 2.0, 1e-15, "cross");
        near(inner_product(&f, &g, NC).unwrap().re, 2.0, 1e-15, "inner product");
        let z = |a: f64, b: f64| ComplexCoeffs::from_vec(1, Convention::default(), [0.0, a, 0.0, b].map(|x| Complex::new(x, x)).to_vec()).unwrap();
        // (1+i) conj(1+i) = 2
        near(cross_spectrum(&z(t, 1.0 / t), &z(1.0 / t, t), PowerNorm::Energy, NC).unwrap()[1].re, 4.0, 1e-15, "complex cross");
        near(inner_product(&z(t, 1.0 / t), &z(1.0 / t, t), NC).unwrap().re, 4.0, 1e-15, "complex inner product");
        // |S_fg|^2/(S_ff S_gg) = 4/(t^2 + t^-2)^2
        let c = coherence(&f, &g, NC).unwrap()[1].unwrap();
        if t < 1e70 { near(c, 4.0 / (t * t + 1.0 / (t * t)).powi(2), 1e-15, "coherence") } else { assert_eq!(c, 0.0) }
    }
    // degrees of opposite sign, each beyond f64: 1e400 - 1e400 + 1
    let make = |a: f64, b: f64| RealCoeffs::from_vecs(2, conv(Norm::Orthonormal), vec![a, b, 0.0, 1.0, 0.0, 0.0], vec![0.0; 6]).unwrap();
    near(inner_product(&make(1e200, 1e200), &make(1e200, -1e200), NC).unwrap().re, 1.0, 1e-15, "cancelling degrees");
    // 1.5e308 Schmidt at degree 4 is 1.5e308 sqrt(4 pi/9) orthonormal; the difference of the two coefficients has no f64
    let (f, g) = (one(4, 1, 1.5e308, conv(Norm::Schmidt), 4), one(4, 1, -1.0e308, conv(Norm::Schmidt), 4));
    assert_eq!(linear_combination(1.0, &f, -1.0, &g, NC), Err(Error::Range));
    assert_eq!(distance(&f, &g, NC), Err(Error::Range));
    let (f, g) = (one(200, 1, 1.5e308, conv(Norm::Schmidt), 200), one(200, 1, -1.0e308, conv(Norm::Schmidt), 200));
    near(distance(&f, &g, NC).unwrap() / 1e308, 2.5 * (4.0 * PI / 401.0).sqrt(), 1e-14, "distance");
    near(invariant_distance(&f, &g, NC).unwrap() / 1e308, 0.5 * (4.0 * PI / 401.0).sqrt(), 1e-14, "invariant distance");
    // factors that leave f64 before they cancel
    let f = one(1, 1, 2e200, Convention::default(), 1);
    assert_eq!(linear_combination(1e200, &f, -1e200, &f, NC).unwrap(), RealCoeffs::zeros(1, Convention::default()).unwrap());
    let z = f.to_complex(NC).unwrap();
    assert_eq!(linear_combination(1e200, &z, -1e200, &z, NC).unwrap(), ComplexCoeffs::zeros(1, Convention::default()).unwrap());
    // exp(-750) has no normal f64, 1e300 exp(-750) has: by mpmath, 40 digits
    near(heat_smooth(&one(1, 0, 1e300, Convention::default(), 1), 375.0, NC).unwrap().get(1, 0).unwrap().0, 1.9016849634750065398e-26, 1e-13, "heat kernel");
}

/// A negligible coefficient near 3e-308 beside 1, in each normalised convention: everything has an answer.
#[test]
fn negligible_coefficients() {
    let g = Grid::for_degree(GridKind::GaussLegendre, 12, NC).unwrap();
    let r = Rotation::new(0.3, 0.9, -1.0).unwrap();
    for n in [Norm::Orthonormal, Norm::Geodesy4Pi, Norm::Schmidt] {
        // the function 1 (N_00 = 1/sqrt(4 pi) or 1)
        let c0 = if n == Norm::Orthonormal { (4.0 * PI).sqrt() } else { 1.0 };
        for tiny in [2.3e-308, 3e-308, 1e-307, 5e-324] {
            let mut f = one(0, 0, c0, conv(n), 12);
            f.set(12, 0, tiny, 0.0).unwrap();
            f.set(12, 1, tiny, -tiny).unwrap();
            near(synthesize_at(&f, &at(1.0, 0.0), NC).unwrap()[0], 1.0, 1e-15, "value");
            synthesize(&f, &g, NC).unwrap().iter().for_each(|v| near(*v, 1.0, 1e-15, "grid value"));
            assert!(gradient_at(&f, &at(1.0, 0.0), NC).unwrap().theta[0].abs() < 1e-300);
            near(power_spectrum(&f, PowerNorm::Power, NC).unwrap()[0], 1.0, 1e-15, "power");
            near(f.rotated(&r, NC).unwrap().get(0, 0).unwrap().0, c0, 1e-15, "rotated");
            let z = f.to_complex(NC).unwrap();
            near(z.get(0, 0).unwrap().re, c0, 1e-15, "complex");
            near(synthesize_at_complex(&z, &at(1.0, 0.0), NC).unwrap().0[0], 1.0, 1e-15, "complex value");
            near(synthesize_complex(&z, &g, NC).unwrap().0[7], 1.0, 1e-15, "complex grid value");
            near(z.rotated(&r, NC).unwrap().get(0, 0).unwrap().re, c0, 1e-15, "complex rotated");
            near(z.to_real(NC).unwrap().0.get(0, 0).unwrap().0, c0, 1e-15, "real");
            for to in [Norm::Orthonormal, Norm::Geodesy4Pi, Norm::Schmidt] {
                near(synthesize_at(&f.convert(conv(to), NC).unwrap(), &at(1.0, 0.0), NC).unwrap()[0], 1.0, 1e-15, "converted");
            }
        }
    }
    // a coefficient below the normal range is rounded, with an error of 2^-1075: 5e-324 sqrt(4 pi/5)^-1 sqrt(4 pi) = 5e-324 sqrt 5
    let f = one(2, 0, 5e-324, conv(Norm::Schmidt), 2);
    assert_eq!(f.convert(conv(Norm::Geodesy4Pi), NC).unwrap().get(2, 0).unwrap().0, 0.0);
    assert_eq!(f.convert(conv(Norm::Orthonormal), NC).unwrap().get(2, 0).unwrap().0, 1e-323);
    // but not when the target is unnormalised, whose functions are large
    let f = one(20, 20, 1e-300, conv(Norm::Orthonormal), 20);
    assert_eq!(f.convert(conv(Norm::Unnormalized), NC), Err(Error::Range));
    assert_eq!(f.to_complex(NC).unwrap().convert(conv(Norm::Unnormalized), NC), Err(Error::Range));
    // smoothing an ordinary Schmidt expansion
    let mut f = RealCoeffs::zeros(100, conv(Norm::Schmidt)).unwrap();
    for l in 0..=100 {
        (0..=l).for_each(|m| f.set(l, m, 1.0, if m == 0 { 0.0 } else { -1.0 }).unwrap());
    }
    for k in 10..16 {
        let s = gaussian_smooth(&f, GaussianWidth::Fwhm((45.0 + 0.5 * f64::from(k)) / 180.0 * PI), NC).unwrap();
        assert!(synthesize_at(&s, &at(1.0, 0.5), NC).is_ok() && power_spectrum(&s, PowerNorm::Power, NC).is_ok() && s.to_complex(NC).is_ok(), "{k}");
    }
}

/// The function 1e308 in the 4 pi convention, whose orthonormal coefficient 3.5e308 has no f64.
#[test]
fn large_coefficients() {
    let c = conv(Norm::Geodesy4Pi);
    let f = one(0, 0, 1e308, c, 0);
    for kind in KINDS {
        let g = Grid::for_degree(kind, 0, NC).unwrap();
        let v = synthesize(&f, &g, NC).unwrap();
        v.iter().for_each(|v| near(*v, 1e308, 1e-15, "value"));
        near(analyze(&g, &v, 0, c, NC).unwrap().get(0, 0).unwrap().0, 1e308, 1e-15, "analysis");
        let z = analyze_complex(&g, &v, &v, 0, c, NC).unwrap().get(0, 0).unwrap();
        near(z.re, 1e308, 1e-15, "complex analysis");
        near(z.im, 1e308, 1e-15, "complex analysis");
    }
    near(synthesize_at_complex(&f.to_complex(NC).unwrap(), &at(1.0, 0.0), NC).unwrap().0[0], 1e308, 1e-15, "complex value");
    near(mean(&f).unwrap().re, 1e308, 1e-15, "mean");
    near(f.rotated(&Rotation::new(1.0, 2.0, 3.0).unwrap(), NC).unwrap().get(0, 0).unwrap().0, 1e308, 1e-15, "rotated");
    assert_eq!(f.convert(Convention::default(), NC), Err(Error::Range));
    let p = Points::new(&[0.5, 1.0, 2.0], &[0.0, 1.0, 2.0], AngleUnit::Radians).unwrap();
    for pen in [Penalty::None, Penalty::Fixed(1.0)] {
        near(fit(&p, &[1e308; 3], None, 0, pen, c, NC).unwrap().coeffs.get(0, 0).unwrap().0, 1e308, 1e-15, "fit");
    }
}

/// The sum over a grid keeps a small value beside large ones that cancel: 1 + 1e100 - 1e100, times 2 (2 pi/3).
#[test]
fn compensated_sum() {
    let g = Grid::new(GridKind::GaussLegendre, 1, 3, 0.0, NC).unwrap();
    for v in [[1.0, 1e100, -1e100], [1e100, 1.0, -1e100]] {
        near(g.integral(&v).unwrap(), 4.0 * PI / 3.0, 1e-15, "integral");
        near(g.mean(&v).unwrap(), 1.0 / 3.0, 1e-15, "mean");
        near(g.inner_product(&v, &[1.0; 3]).unwrap(), 4.0 * PI / 3.0, 1e-15, "inner product");
    }
}

/// Potentials of very different size: s = a Y_10, t = b Y_10 give (a, b) dY_10/dq with dY_10/dq = -sqrt(3/(4 pi)) sin q.
#[test]
fn potentials_of_different_size() {
    let c = conv(Norm::Orthonormal);
    let g = Grid::new(GridKind::GaussLegendre, 2, 3, 0.0, NC).unwrap();
    for (a, b) in [(1e-200, 1e200), (1e200, 1e-200)] {
        let v = VectorCoeffs { divergence_part: one(1, 0, a, c, 1), curl_part: one(1, 0, b, c, 1) };
        let slope = |q: f64| -(3.0 / (4.0 * PI)).sqrt() * q.sin();
        let w = vector_at(&v, &at(0.8, 0.5), NC).unwrap();
        near(w.theta[0], a * slope(0.8), 1e-15, "at a point, q");
        near(w.phi[0], b * slope(0.8), 1e-15, "at a point, phi");
        let w = vector_on_grid(&v, &g, NC).unwrap();
        near(w.theta[1], a * slope(g.colatitudes()[0]), 1e-15, "on a grid, q");
        near(w.phi[4], b * slope(g.colatitudes()[1]), 1e-15, "on a grid, phi");
    }
}
