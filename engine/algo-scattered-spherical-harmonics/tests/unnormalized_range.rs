//! The degrees named in SPEC.md, sections 1 and 8, for the unnormalised convention.
use spherical_harmonics::*;

fn first(f: impl Fn(usize) -> bool) -> usize {
    (1..400).find(|&l| f(l)).unwrap()
}

#[test]
fn first_degrees_out_of_range() {
    let un = Convention::new(Norm::Unnormalized, false);
    let std = Convention::default();
    let unit = |l, conv| {
        let mut c = RealCoeffs::zeros(l, conv).unwrap();
        c.set(l, l, 1.0, 0.0).unwrap();
        c
    };
    let real = |from, to| first(move |l| unit(l, from).convert(to, &never) == Err(Error::Range));
    let complex = |m: isize| {
        first(move |l| {
            let mut c = ComplexCoeffs::zeros(l, std).unwrap();
            c.set(l, m * l as isize, Complex::new(1.0, 0.0)).unwrap();
            c.convert(un, &never) == Err(Error::Range)
        })
    };
    assert_eq!((real(std, un), real(un, std), complex(1), complex(-1)), (151, 151, 151, 151));
    // the coefficient of order -l is (2l)!/2: 170! fits f64, 172! does not
    assert_eq!(first(|l| unit(l, un).to_complex(&never) == Err(Error::Range)), 86);
    // smooth data: the first degree where a coefficient of the analysis is too small depends on the size of the data
    let analysis = |l, size: f64| {
        let g = Grid::for_degree(GridKind::GaussLegendre, l, &never).unwrap();
        let mut v = Vec::new();
        for q in g.colatitudes() {
            v.extend(g.longitudes().iter().map(|f| size * ((q.sin() * f.cos()).exp() + 0.3 * q.sin() * f.sin())));
        }
        analyze(&g, &v, l, un, &never)
    };
    assert!(analysis(130, 1.0).is_ok() && analysis(150, 1.0) == Err(Error::Range));
    assert!(analysis(60, 1e-150).is_ok() && analysis(100, 1e-150) == Err(Error::Range));
}

/// Operators whose result is too small for an unnormalised coefficient, but not for the function, answer `Range` as a conversion does.
#[test]
fn operators_that_lose_digits() {
    let conv = |n| Convention::new(n, true);
    let (un, std) = (conv(Norm::Unnormalized), Convention::default());
    let one = |l: usize, m: usize, c, s, conv| {
        let mut r = RealCoeffs::zeros(l, conv).unwrap();
        r.set(l, m, c, s).unwrap();
        r
    };
    let range = Err(Error::Range);
    // the same steps in the orthonormal convention give an ordinary function: 5.56e-5, 2.0e-8, 7.5e-13, 2.9e-18 at the equator
    for (l, s) in [(150, 0.03), (150, 0.04), (150, 0.05), (150, 0.06), (145, 0.08)] {
        for (c, s0) in [(1.0, 0.0), (0.0, 1.0)] {
            let f = one(l, l, c, s0, std);
            let g = gaussian_smooth(&f, GaussianWidth::Sigma(s), &never).unwrap();
            assert_eq!(g.convert(un, &never), range);
            assert_eq!(gaussian_smooth(&f.convert(un, &never).unwrap(), GaussianWidth::Sigma(s), &never), range, "{l} {s}");
        }
    }
    // every operator, real and complex, each part; 3e-308 at l = m = 160 is a function of size 9.2e23
    for (c, s) in [(3e-308, 0.0), (0.0, 3e-308)] {
        let a = one(160, 160, c, s, un);
        let mut z = ComplexCoeffs::zeros(160, un).unwrap();
        z.set(160, 160, Complex::new(c, s)).unwrap();
        let mut factors = vec![1.0; 161];
        factors[160] = 1e-20;
        assert_eq!(heat_smooth(&a, 40.0 / 25760.0, &never), range);
        assert_eq!(heat_smooth(&z, 40.0 / 25760.0, &never), Err(Error::Range));
        assert_eq!((filter(&a, &factors, &never), poisson(&a, &never).map(|p| p.solution)), (range.clone(), range.clone()));
        assert_eq!((filter(&z, &factors, &never), poisson(&z, &never).map(|p| p.solution)), (Err(Error::Range), Err(Error::Range)));
        for (x, y) in [(1e-20, 0.0), (0.0, 1e-20)] {
            assert_eq!(linear_combination(x, &a, y, &a, &never), range);
            assert_eq!(linear_combination(x, &z, y, &z, &never), Err(Error::Range));
        }
        // no digit is lost: a factor 0 or 1, a half of an even number, an exact difference
        factors[160] = 0.0;
        assert_eq!(filter(&a, &factors, &never).unwrap(), RealCoeffs::zeros(160, un).unwrap());
        assert_eq!((heat_smooth(&a, 0.0, &never).unwrap(), linear_combination(1.0, &a, 0.0, &a, &never).unwrap()), (a.clone(), a.clone()));
        let tiny = one(160, 160, 2.0 * c / 3e-308 * 5e-324, 2.0 * s / 3e-308 * 5e-324, un);
        assert_eq!(linear_combination(0.5, &tiny, 0.0, &tiny, &never).unwrap(), one(160, 160, c / 3e-308 * 5e-324, s / 3e-308 * 5e-324, un));
        assert_eq!(linear_combination(0.25, &tiny, 0.0, &tiny, &never), range);
        assert_eq!(linear_combination(1.0, &a, -1.0, &a, &never).unwrap(), RealCoeffs::zeros(160, un).unwrap());
    }
    // the function of order -m is tiny, (l-m)!/(l+m)! times that of order m: there the loss does no harm
    let mut z = ComplexCoeffs::zeros(80, un).unwrap();
    z.set(80, -80, Complex::new(3e-308, 3e-308)).unwrap();
    assert_eq!(linear_combination(1e-20, &z, 0.0, &z, &never).unwrap(), ComplexCoeffs::zeros(80, un).unwrap());
    // strong smoothing: exp(-25760) of it has no f64 in any convention, so the answer is 0 and not an error
    let mut a = one(40, 40, 1.0, 1.0, un);
    a.set(0, 0, 2.0, 0.0).unwrap();
    for t in [1.0, 1e10, 1.7e308] {
        assert_eq!(heat_smooth(&a, t, &never).unwrap(), one(0, 0, 2.0, 0.0, un).resized(40).unwrap());
    }
    // the normalised conventions round
    for n in [Norm::Orthonormal, Norm::Geodesy4Pi, Norm::Schmidt] {
        let a = one(160, 160, 3e-308, -3e-308, conv(n));
        assert_eq!(linear_combination(1e-20, &a, 0.0, &a, &never).unwrap(), RealCoeffs::zeros(160, conv(n)).unwrap());
        assert_eq!(filter(&a, &[0.5; 161], &never).unwrap().get(160, 160).unwrap(), (0.5 * 3e-308, -0.5 * 3e-308));
    }
    // exp(-3000) = 1e-1303, but the orthonormal coefficient before it is 1e4563: the answer is not 0
    assert_eq!(heat_smooth(&one(1500, 1500, 1.0, 0.0, un), 3000.0 / (1500.0 * 1501.0), &never), range);
}
