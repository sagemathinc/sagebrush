//! Every public function against fixed numbers from check/reference.py (mpmath, 60 digits).
mod common {
    pub mod data;
}
use common::data::*;
use spherical_harmonics::*;

const NC: Cancel = &never;

fn near(got: f64, want: f64, tol: f64, what: &str) {
    assert!((got - want).abs() <= tol * want.abs().max(1.0), "{what}: got {got:e}, want {want:e}");
}

fn real(conv: Convention, which: u8) -> RealCoeffs {
    let mut r = RealCoeffs::zeros(4, conv).unwrap();
    for l in 0..=4usize {
        for m in 0..=l {
            let (c, s) = if which == 0 {
                (((7 * l + 3 * m + 1) % 11) as f64 / 4.0 - 1.25, ((5 * l + 2 * m + 3) % 7) as f64 / 8.0 - 0.375)
            } else {
                (((3 * l + 5 * m + 2) % 13) as f64 / 8.0 - 0.75, ((4 * l + m + 1) % 9) as f64 / 4.0 - 1.0)
            };
            r.set(l, m, c, if m == 0 { 0.0 } else { s }).unwrap();
        }
    }
    r
}

fn complex(conv: Convention) -> ComplexCoeffs {
    let mut r = ComplexCoeffs::zeros(4, conv).unwrap();
    for l in 0..=4isize {
        for m in -l..=l {
            let z = Complex::new(((3 * l + 2 * m + 40) % 11) as f64 / 4.0 - 1.25, ((2 * l + 5 * m + 40) % 7) as f64 / 8.0 - 0.375);
            r.set(l as usize, m, z).unwrap();
        }
    }
    r
}

#[test]
fn legendre_functions() {
    for &(n, cs, l, m, q, want) in LEGENDRE {
        let r = legendre(5, m, q, Convention::new(n, cs), NC).unwrap();
        for (got, want) in [r.value[l - m], r.d_theta[l - m], r.m_over_sin[l - m]].into_iter().zip(want) {
            assert!((got - want).abs() <= 1e-14 * want.abs().max(0.1), "{n:?} {cs} {l} {m} {q}: {got:e} {want:e}");
        }
    }
    let plain = Convention::new(Norm::Orthonormal, false);
    for &(l, m, q, want) in LEGENDRE_HIGH {
        let got = legendre(l, m, q, plain, NC).unwrap().value[l - m];
        // relative for the tiny values, absolute for the oscillating ones
        let tol = if want.abs() < 1e-3 { 1e-12 * want.abs() } else { 2e-13 };
        assert!((got - want).abs() <= tol, "{l} {m} {q}: {got:e} {want:e}");
    }
    for &(l, m, q, want) in LEGENDRE_TINY {
        for cs in [false, true] {
            let r = legendre(l, m, q, Convention::new(Norm::Unnormalized, cs), NC).unwrap();
            let sign = if cs && m % 2 == 1 { -1.0 } else { 1.0 };
            for (got, want) in [r.value[l - m], r.d_theta[l - m], r.m_over_sin[l - m]].into_iter().zip(want) {
                assert!((sign * got / want - 1.0).abs() < 1e-12, "{l} {m} {q}: {got:e} {want:e}");
            }
        }
    }
}

#[test]
fn values_and_fields_at_points() {
    for &(n, cs, q, f, want) in VALUES {
        let conv = Convention::new(n, cs);
        let (a, b) = (real(conv, 0), real(conv, 1));
        let p = Points::new(&[q], &[f], AngleUnit::Radians).unwrap();
        let v = synthesize_at(&a, &p, NC).unwrap()[0];
        let g = gradient_at(&a, &p, NC).unwrap();
        let w = vector_at(&VectorCoeffs { divergence_part: a, curl_part: b }, &p, NC).unwrap();
        for (i, got) in [v, g.theta[0], g.phi[0], w.theta[0], w.phi[0]].into_iter().enumerate() {
            near(got, want[i], 2e-14, &format!("{n:?} {cs} {q} {f} entry {i}"));
        }
    }
    for &(n, cs, q, f, want) in COMPLEX_VALUES {
        let p = Points::new(&[q], &[f], AngleUnit::Radians).unwrap();
        let (re, im) = synthesize_at_complex(&complex(Convention::new(n, cs)), &p, NC).unwrap();
        // unnormalised terms are up to 105 times larger than the sum
        let tol = if n == Norm::Unnormalized { 1e-12 } else { 1e-14 };
        near(re[0], want[0], tol, "re");
        near(im[0], want[1], tol, "im");
    }
}

/// Terms with a Legendre function far below 2^-512 and a large coefficient or factor.
#[test]
fn small_functions_with_large_factors() {
    for &(n, m, q, c, want) in VALUES_TINY {
        let mut a = RealCoeffs::zeros(m + 1, Convention::new(n, false)).unwrap();
        a.set(0, 0, 1.0, 0.0).unwrap();
        a.set(m, m, c, 0.0).unwrap();
        // eight points: a whole block without any larger value
        let p = Points::new(&[q; 8], &[0.0078125; 8], AngleUnit::Radians).unwrap();
        let v = synthesize_at(&a, &p, NC).unwrap()[7];
        let g = gradient_at(&a, &p, NC).unwrap();
        for (got, want) in [v, g.theta[7], g.phi[7]].into_iter().zip(want) {
            assert!((got / want - 1.0).abs() < 1e-12, "{n:?} {m} {q}: {got:e} {want:e}");
        }
        // the same on a grid with latitudes near the poles, times 2^-200 so that the values at the equator fit f64
        let small = 2f64.powi(-200);
        let a = filter(&a, &vec![small; m + 2], NC).unwrap();
        let g = Grid::new(GridKind::Equiangular, 64, 4, 0.0078125, NC).unwrap();
        let (v, w) = (synthesize(&a, &g, NC).unwrap(), gradient_on_grid(&a, &g, NC).unwrap());
        let field = |i: usize| {
            let p = Points::new(&[g.colatitudes()[i]], &[0.0078125], AngleUnit::Radians).unwrap();
            let w = gradient_at(&a, &p, NC).unwrap();
            [synthesize_at(&a, &p, NC).unwrap()[0], w.theta[0], w.phi[0]]
        };
        for i in [0, 1, 62, 63] {
            for (got, want) in [v[4 * i], w.theta[4 * i], w.phi[4 * i]].into_iter().zip(field(i)) {
                assert!((got / want - 1.0).abs() < 1e-12 && want.abs() > 1e10 * small, "{n:?} {m} row {i}: {got:e} {want:e}");
            }
        }
    }
}

#[test]
fn grids() {
    for &(kind, q, w) in GRIDS {
        let g = Grid::new(kind, q.len(), 9, 0.0, NC).unwrap();
        for j in 0..q.len() {
            near(g.colatitudes()[j], q[j], 5e-16, "node");
            near(g.weights()[j], w[j], 5e-16, "weight");
        }
        assert_eq!((g.nlat(), g.nlon(), g.kind()), (q.len(), 9, kind));
        // the weights integrate cos^d q exactly for d <= exact_degree, and not for the next even power
        let moment = |d: usize| q.iter().zip(g.weights()).map(|(q, w)| w * q.cos().powi(d as i32)).sum::<f64>();
        let exact = |d: usize| if d % 2 == 0 { 2.0 / (d + 1) as f64 } else { 0.0 };
        let e = g.exact_degree();
        (0..=e).for_each(|d| near(moment(d), exact(d), 1e-15, "moment"));
        assert_eq!(e % 2, 1);
        assert!((moment(e + 1) - exact(e + 1)).abs() > 1e-4, "{kind:?} {e}");
    }
}

/// Values on a grid with a longitude offset are the values at its points; the analysis gives the coefficients back.
#[test]
fn transforms_on_grids() {
    for (kind, nlat) in [(GridKind::GaussLegendre, 5), (GridKind::DriscollHealy, 10), (GridKind::Equiangular, 9), (GridKind::ClenshawCurtis, 9)] {
        let g = Grid::new(kind, nlat, 10, 0.3, NC).unwrap();
        assert_eq!(g.max_degree(), 4);
        let lon = g.longitudes();
        near(lon[0], 0.3, 0.0, "lon0");
        near(lon[5], 0.3 + std::f64::consts::PI, 1e-16, "longitude");
        let (mut q, mut f) = (Vec::new(), Vec::new());
        for t in g.colatitudes() {
            q.extend(std::iter::repeat_n(*t, 10));
            f.extend(&lon);
        }
        let p = Points::new(&q, &f, AngleUnit::Radians).unwrap();
        for conv in [Convention::default(), Convention::new(Norm::Schmidt, false)] {
            let (a, b) = (real(conv, 0), real(conv, 1));
            let v = synthesize(&a, &g, NC).unwrap();
            let at = synthesize_at(&a, &p, NC).unwrap();
            (0..v.len()).for_each(|i| near(v[i], at[i], 1e-14, "grid value"));
            let back = analyze(&g, &v, 4, conv, NC).unwrap();
            assert!(distance(&a, &back, NC).unwrap() < 5e-15);
            assert_eq!(back.convention(), conv);
            let grad = gradient_on_grid(&a, &g, NC).unwrap();
            let grad_at = gradient_at(&a, &p, NC).unwrap();
            let vc = VectorCoeffs { divergence_part: a, curl_part: b };
            let w = vector_on_grid(&vc, &g, NC).unwrap();
            let w_at = vector_at(&vc, &p, NC).unwrap();
            for i in 0..v.len() {
                near(grad.theta[i], grad_at.theta[i], 3e-14, "gradient q");
                near(grad.phi[i], grad_at.phi[i], 3e-14, "gradient phi");
                near(w.theta[i], w_at.theta[i], 3e-14, "field q");
                near(w.phi[i], w_at.phi[i], 3e-14, "field phi");
            }
            let back = analyze_vector(&g, &w, 4, conv, NC).unwrap();
            let no_mean = |f: &RealCoeffs| {
                let mut f = f.clone();
                f.set(0, 0, 0.0, 0.0).unwrap();
                f
            };
            assert!(distance(&no_mean(&vc.divergence_part), &back.divergence_part, NC).unwrap() < 1e-14);
            assert!(distance(&no_mean(&vc.curl_part), &back.curl_part, NC).unwrap() < 1e-14);
            let z = complex(conv);
            let (re, im) = synthesize_complex(&z, &g, NC).unwrap();
            let (re_at, im_at) = synthesize_at_complex(&z, &p, NC).unwrap();
            (0..re.len()).for_each(|i| near(re[i], re_at[i], 1e-14, "re") );
            (0..re.len()).for_each(|i| near(im[i], im_at[i], 1e-14, "im") );
            let back = analyze_complex(&g, &re, &im, 4, conv, NC).unwrap();
            assert!(distance(&z, &back, NC).unwrap() < 1e-14);
        }
    }
    // fewer longitudes than an analysis needs: the values are right all the same
    let a = real(Convention::default(), 0);
    let g = Grid::new(GridKind::GaussLegendre, 3, 4, 0.3, NC).unwrap();
    let v = synthesize(&a, &g, NC).unwrap();
    for (i, x) in v.iter().enumerate() {
        let p = Points::new(&[g.colatitudes()[i / 4]], &[g.longitudes()[i % 4]], AngleUnit::Radians).unwrap();
        near(*x, synthesize_at(&a, &p, NC).unwrap()[0], 1e-14, "folded orders");
    }
}

/// Sums over many degrees while the functions grow through the scaling, against sums with `legendre`; a value 1e-320 times the largest
/// coefficient; harmonics of negative order in the unnormalised convention at a degree where their real form has no f64.
#[test]
fn sums_through_the_scaling() {
    let plain = Convention::new(Norm::Orthonormal, false);
    let (l, m, q) = (260, 200, 0.15);
    let p = legendre(l, m, q, plain, NC).unwrap().value;
    let mut a = RealCoeffs::zeros(l, plain).unwrap();
    // every term is 1, apart from the factor sqrt 2 of the real functions
    (0..=l - m).for_each(|i| a.set(m + i, m, 1.0 / p[i], 0.0).unwrap());
    assert!(p[0] < 2f64.powi(-512) && p[l - m] > 2f64.powi(-512));
    let at = |q: f64| Points::new(&[q; 9], &[0.0; 9], AngleUnit::Radians).unwrap();
    near(synthesize_at(&a, &at(q), NC).unwrap()[3] / 61.0 / 2f64.sqrt(), 1.0, 1e-12, "sum");
    let mut a = RealCoeffs::zeros(m, plain).unwrap();
    a.set(0, 0, 1e-20, 0.0).unwrap();
    a.set(m, m, 1e300, 0.0).unwrap();
    // 1e-20 Y_00 + 1e300 sqrt 2 p_(200,200)(0.0255) by mpmath, 60 digits
    let want: f64 = 3.2008737516497440552e-19;
    let got = synthesize_at(&a, &at(0.0255), NC).unwrap()[8];
    assert!((got / want - 1.0).abs() < 1e-12, "{got:e} {want:e}");
    let mut z = ComplexCoeffs::zeros(90, Convention::new(Norm::Unnormalized, true)).unwrap();
    z.set(90, -90, Complex::new(1.0, 0.5)).unwrap();
    let same = z.convert(plain, NC).unwrap();
    let g = Grid::new(GridKind::GaussLegendre, 3, 4, 0.3, NC).unwrap();
    let pairs = [(synthesize_at_complex(&z, &at(1.2), NC), synthesize_at_complex(&same, &at(1.2), NC)), (synthesize_complex(&z, &g, NC), synthesize_complex(&same, &g, NC))];
    for (x, y) in pairs {
        let (x, y) = (x.unwrap(), y.unwrap());
        let top = y.0.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        assert!(top > 0.0 && x.0.iter().zip(&y.0).chain(x.1.iter().zip(&y.1)).all(|(x, y)| (x - y).abs() <= 1e-12 * top));
    }
}

/// The first longitude can be many turns away.
#[test]
fn large_first_longitude() {
    let far = 1e10 + 0.123;
    let g = Grid::new(GridKind::GaussLegendre, 5, 9, far, NC).unwrap();
    let a = real(Convention::default(), 0);
    let v = synthesize(&a, &g, NC).unwrap();
    for (i, q) in g.colatitudes().iter().enumerate() {
        near(v[9 * i], synthesize_at(&a, &Points::new(&[*q], &[far], AngleUnit::Radians).unwrap(), NC).unwrap()[0], 1e-14, "first column");
    }
    assert!(distance(&analyze(&g, &v, 4, Convention::default(), NC).unwrap(), &a, NC).unwrap() < 1e-14);
}

/// The analysis of data that are not small near the poles, where the functions of high order are: f = cos(140 phi) at every
/// latitude. The coefficients are the sums over the latitudes with `legendre`, which has fixed values of its own.
#[test]
fn analysis_where_the_functions_underflow() {
    let (l, m, plain) = (150, 140, Convention::new(Norm::Orthonormal, false));
    let g = Grid::for_degree(GridKind::GaussLegendre, l, NC).unwrap();
    let row: Vec<f64> = g.longitudes().iter().map(|f| (m as f64 * f).cos()).collect();
    let v: Vec<f64> = g.colatitudes().iter().flat_map(|_| row.clone()).collect();
    let a = analyze(&g, &v, l, plain, NC).unwrap();
    let mut want = vec![0.0; l + 1 - m];
    let mut smallest = 1.0f64;
    for (q, w) in g.colatitudes().iter().zip(g.weights()) {
        let p = legendre(l, m, *q, plain, NC).unwrap().value;
        smallest = smallest.min(p[0]);
        want.iter_mut().zip(&p).for_each(|(s, p)| *s += w * p * std::f64::consts::PI * 2f64.sqrt());
    }
    assert!(smallest < 1e-200 && want[0] > 0.5);
    for (i, want) in want.iter().enumerate() {
        near(a.get(m + i, m).unwrap().0, *want, 1e-13, "coefficient");
    }
}

/// Fixed values on a grid with a longitude offset, on every kind of grid.
#[test]
fn synthesis_on_grids() {
    for &(kind, nlat, n, cs, j, k, want) in GRID_VALUES {
        let g = Grid::new(kind, nlat, 10, 0.3, NC).unwrap();
        let conv = Convention::new(n, cs);
        let (a, b) = (real(conv, 0), real(conv, 1));
        let v = synthesize(&a, &g, NC).unwrap();
        let grad = gradient_on_grid(&a, &g, NC).unwrap();
        let w = vector_on_grid(&VectorCoeffs { divergence_part: a, curl_part: b }, &g, NC).unwrap();
        let (re, im) = synthesize_complex(&complex(conv), &g, NC).unwrap();
        // the unnormalised functions are up to 105, and the largest terms cancel
        let tol = if n == Norm::Unnormalized { 1e-12 } else { 5e-14 };
        for (i, got) in [&v, &grad.theta, &grad.phi, &w.theta, &w.phi, &re, &im].into_iter().enumerate() {
            assert_eq!(got.len(), 10 * nlat);
            near(got[10 * j + k], want[i], tol, &format!("{kind:?} {n:?} row {j} column {k} entry {i}"));
        }
    }
}

/// Fixed coefficients of data that are no band-limited function: weighted sums over the grid.
#[test]
fn analysis_on_grids() {
    for &(kind, nlat, n, cs, l, m, want) in ANALYSIS {
        let g = Grid::new(kind, nlat, 5, 0.3, NC).unwrap();
        let conv = Convention::new(n, cs);
        let u: Vec<f64> = (0..5 * nlat).map(|i| ((7 * i + 3) % 11) as f64 - 5.0).collect();
        let v: Vec<f64> = (0..5 * nlat).map(|i| ((5 * i + 2) % 9) as f64 - 4.0).collect();
        let a = analyze(&g, &u, 2, conv, NC).unwrap().get(l, m).unwrap();
        let z = analyze_complex(&g, &u, &v, 2, conv, NC).unwrap();
        let w = analyze_vector(&g, &VectorField { theta: u, phi: v }, 2, conv, NC).unwrap();
        let (s, t) = (w.divergence_part.get(l, m).unwrap(), w.curl_part.get(l, m).unwrap());
        let (p, q) = (z.get(l, m as isize).unwrap(), z.get(l, -(m as isize)).unwrap());
        let got = [a.0, a.1, s.0, s.1, t.0, t.1, p.re, p.im, q.re, q.im];
        for (i, (got, want)) in got.into_iter().zip(want).enumerate().take(if m == 0 { 8 } else { 10 }) {
            near(got, want, 5e-15, &format!("{kind:?} {n:?} {l} {m} entry {i}"));
        }
        assert_eq!((w.divergence_part.convention(), w.curl_part.lmax(), z.convention(), z.lmax()), (conv, 2, conv, 2));
    }
}

/// Names, limits and texts, and the accessors that no other test reads.
#[test]
fn names_and_limits() {
    let names = [
        (Norm::Orthonormal, true, "orthonormal, with Condon-Shortley phase"),
        (Norm::Orthonormal, false, "orthonormal, without Condon-Shortley phase"),
        (Norm::Geodesy4Pi, true, "4 pi normalised, with Condon-Shortley phase"),
        (Norm::Geodesy4Pi, false, "4 pi normalised, without Condon-Shortley phase"),
        (Norm::Schmidt, true, "Schmidt semi-normalised, with Condon-Shortley phase"),
        (Norm::Schmidt, false, "Schmidt semi-normalised, without Condon-Shortley phase"),
        (Norm::Unnormalized, true, "unnormalised, with Condon-Shortley phase"),
        (Norm::Unnormalized, false, "unnormalised, without Condon-Shortley phase"),
    ];
    for (norm, cs_phase, name) in names {
        let c = Convention::new(norm, cs_phase);
        assert_eq!((c.name(), c.to_string().as_str(), c.norm, c.cs_phase), (name, name, norm, cs_phase));
    }
    assert_eq!((MAX_DEGREE, MAX_SINGLE_DEGREE, MAX_VALUES, MAX_LATITUDES, MAX_LONGITUDES), (32766, 1 << 29, 1 << 29, 65535, 1 << 30));
    assert!(!never());
    let exact = |n| [GridKind::GaussLegendre, GridKind::DriscollHealy, GridKind::Equiangular, GridKind::ClenshawCurtis].map(|k| Grid::new(k, n, 99, 0.0, NC).unwrap().exact_degree());
    assert_eq!((exact(6), exact(7)), ([11, 5, 5, 5], [13, 5, 7, 7]));
    let texts = [
        (Error::Degree { max: 40, got: 41 }, "degree 41 is above the limit 40"),
        (Error::Order, "degree or order outside the expansion"),
        (Error::Length { expected: 3, got: 2 }, "expected 3 values, got 2"),
        (Error::NonFinite { index: 7 }, "value 7 is not finite (missing grid values: fit the scattered points instead)"),
        (Error::Colatitude { index: 5 }, "point 5: colatitude or latitude out of range"),
        (Error::GridTooSmall { max: 3, got: 4 }, "this grid determines degrees up to 3, not 4"),
        (Error::GridShape, "unusable number of latitudes or longitudes"),
        (Error::ConventionMismatch, "the expansions use different normalisations or phase conventions"),
        (Error::DegreeMismatch, "the expansions have different degrees"),
        (Error::Parameter("x"), "invalid parameter: x"),
        (Error::Range, "a result is outside the range of f64"),
        (Error::Undetermined { condition: 2e20 }, "the points do not determine the coefficients (condition number 2e20)"),
        (Error::TooLarge, "the problem is above the size limit"),
        (Error::Memory, "out of memory"),
        (Error::Convergence, "an iteration did not converge"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, text) in texts {
        assert_eq!(e.to_string(), text);
    }
    let z = Complex::new(1.5, -2.5);
    assert_eq!((z.re, z.im, z.conj()), (1.5, -2.5, Complex { re: 1.5, im: 2.5 }));
    // c_00 = 1.5 - 2.5 i in the Schmidt convention, whose Y_00 is 1
    let c = ComplexCoeffs::from_vec(0, Convention::new(Norm::Schmidt, true), vec![z]).unwrap();
    assert_eq!((c.values(), c.lmax(), c.convention()), (&[z][..], 0, Convention::new(Norm::Schmidt, true)));
    let (m, p) = (mean(&c).unwrap(), poisson(&c, NC).unwrap());
    near(m.re, 1.5, 1e-15, "mean");
    near(m.im, -2.5, 1e-15, "mean");
    assert_eq!((p.removed_mean, p.solution.values()), (m, &[Complex::new(0.0, 0.0)][..]));
}

#[test]
fn conversions() {
    for &(n, cs, l, m, want) in CONVERT {
        let conv = Convention::new(n, cs);
        let mut z = ComplexCoeffs::zeros(4, Convention::default()).unwrap();
        z.set(l, m, Complex::new(1.0, -2.0)).unwrap();
        let y = z.convert(conv, NC).unwrap();
        let got = y.get(l, m).unwrap();
        assert!((got.re / want[0] - 1.0).abs() < 1e-15 && (got.im / want[0] + 2.0).abs() < 2e-15, "{n:?} {cs} {l} {m}");
        assert!(distance(&y.convert(Convention::default(), NC).unwrap(), &z, NC).unwrap() < 1e-15);
        let k = m.unsigned_abs();
        let mut r = RealCoeffs::zeros(4, Convention::default()).unwrap();
        r.set(l, k, 1.0, if k == 0 { 0.0 } else { -2.0 }).unwrap();
        let y = r.convert(conv, NC).unwrap();
        let (c, s) = y.get(l, k).unwrap();
        assert!((c / want[1] - 1.0).abs() < 1e-15 && (k == 0 || (s / want[1] + 2.0).abs() < 2e-15), "{n:?} {cs} {l} {m}");
        // real -> complex -> real
        let (re, im) = y.to_complex(NC).unwrap().to_real(NC).unwrap();
        assert!(distance(&re, &y, NC).unwrap() < 1e-15);
        assert!(im.cos().iter().chain(im.sin()).all(|x| *x == 0.0));
        let (re, im) = complex(conv).to_real(NC).unwrap();
        let (a, b) = (re.to_complex(NC).unwrap(), im.to_complex(NC).unwrap());
        for (i, z) in complex(conv).values().iter().enumerate() {
            let (a, b) = (a.values()[i], b.values()[i]);
            // the functions of order m and -m differ by the factor (l+m)!/(l-m)! <= 40320 here
            let tol = if n == Norm::Unnormalized { 40320.0 * 1e-15 } else { 1e-15 };
            near(a.re - b.im, z.re, tol, "to_real, to_complex");
            near(a.im + b.re, z.im, tol, "to_real, to_complex");
        }
    }
}

#[test]
fn rotations() {
    for &(l, m, k, beta, want) in WIGNER {
        let got = wigner_d(l, m, k, beta, NC).unwrap();
        let tol = if want.abs() < 1e-20 { 1e-12 * want.abs() } else if l > 100 { 1e-13 } else { 1e-15 };
        assert!((got - want).abs() < tol, "{l} {m} {k} {beta}: {got:e} {want:e}");
    }
    let rot = |a: [f64; 3]| Rotation::new(a[0], a[1], a[2]).unwrap();
    for &(first, then, matrix, angles) in PRODUCTS_OF_ROTATIONS {
        let r = rot(then).after(&rot(first)).unwrap();
        // the inverse of the product, and the product from its matrix
        let back = rot(first).inverse().after(&rot(then).inverse()).unwrap().inverse();
        for r in [r, back, Rotation::from_matrix(&matrix).unwrap()] {
            let m = r.matrix();
            (0..9).for_each(|i| near(m[i / 3][i % 3], matrix[i / 3][i % 3], 2e-15, "matrix of a product"));
        }
        let (a, b, c) = r.angles();
        near(b, angles[1], 1e-15, "beta");
        if b.sin() > 0.01 {
            near(a, angles[0], 1e-15, "alpha");
            near(c, angles[2], 1e-15, "gamma");
        }
    }
    assert_eq!(rot([0.5, 0.25, -2.0]).inverse().angles(), (2.0, -0.25, -0.5));
    let r = Rotation::new(0.75, 2.25, -1.25).unwrap();
    assert_eq!(r.angles(), (0.75, 2.25, -1.25));
    for (row, want) in r.matrix().iter().zip(MATRIX) {
        (0..3).for_each(|j| near(row[j], want[j], 3e-16, "matrix"));
    }
    let z = complex(Convention::default()).rotated(&r, NC).unwrap();
    for &(l, m, want) in ROTATED_COMPLEX {
        let got = z.get(l, m).unwrap();
        near(got.re, want[0], 3e-15, "rotated re");
        near(got.im, want[1], 3e-15, "rotated im");
    }
    let f = real(Convention::default(), 0).rotated(&r, NC).unwrap();
    for &(l, m, want) in ROTATED_REAL {
        let got = f.get(l, m).unwrap();
        near(got.0, want[0], 3e-15, "rotated cos");
        near(got.1, want[1], 3e-15, "rotated sin");
    }
    // another convention gives the same function
    let conv = Convention::new(Norm::Unnormalized, false);
    let g = real(Convention::default(), 0).convert(conv, NC).unwrap().rotated(&r, NC).unwrap();
    assert!(distance(&g.convert(Convention::default(), NC).unwrap(), &f, NC).unwrap() < 1e-14);
}

#[test]
fn spectra_and_products() {
    let conv = Convention::new(Norm::Geodesy4Pi, false);
    for other in [conv, Convention::default(), Convention::new(Norm::Unnormalized, true), Convention::new(Norm::Schmidt, false)] {
        let (f, g) = (real(conv, 0).convert(other, NC).unwrap(), real(conv, 1).convert(other, NC).unwrap());
        let four = 4.0 * std::f64::consts::PI;
        let p = power_spectrum(&f, PowerNorm::Power, NC).unwrap();
        let e = power_spectrum(&f, PowerNorm::Energy, NC).unwrap();
        let c = power_spectrum(&f, PowerNorm::PerCoefficient, NC).unwrap();
        let x = cross_spectrum(&f, &g, PowerNorm::Power, NC).unwrap();
        let h = coherence(&f, &g, NC).unwrap();
        for l in 0..5 {
            near(p[l], SPECTRA[0][l], 1e-14, "power");
            near(e[l], four * SPECTRA[0][l], 1e-14, "energy");
            near(c[l], SPECTRA[0][l] / (2 * l + 1) as f64, 1e-14, "per coefficient");
            near(x[l].re, SPECTRA[1][l], 1e-14, "cross");
            assert_eq!(x[l].im, 0.0);
            near(h[l].unwrap(), SPECTRA[2][l], 1e-14, "coherence");
        }
        near(inner_product(&f, &g, NC).unwrap().re, PRODUCTS[0], 1e-14, "inner product");
        near(distance(&f, &g, NC).unwrap(), PRODUCTS[1], 1e-14, "distance");
        near(invariant_distance(&f, &g, NC).unwrap(), PRODUCTS[2], 1e-14, "invariant distance");
        near(mean(&f).unwrap().re, -1.0, 1e-15, "mean"); // c_00 in the 4 pi convention
        // the same through complex coefficients, and with i f instead of f
        let (a, b) = (f.to_complex(NC).unwrap(), g.to_complex(NC).unwrap());
        near(invariant_distance(&a, &b, NC).unwrap(), PRODUCTS[2], 1e-14, "complex");
        let i = ComplexCoeffs::from_vec(4, other, a.values().iter().map(|z| Complex::new(-z.im, z.re)).collect()).unwrap();
        let x = cross_spectrum(&i, &b, PowerNorm::Power, NC).unwrap();
        let h = coherence(&i, &b, NC).unwrap();
        let y = inner_product(&i, &b, NC).unwrap();
        near(y.re, 0.0, 1e-14, "inner product re");
        near(y.im, PRODUCTS[0], 1e-14, "inner product im");
        for l in 0..5 {
            near(x[l].im, SPECTRA[1][l], 1e-14, "cross im");
            near(h[l].unwrap(), SPECTRA[2][l], 1e-14, "coherence");
        }
    }
    // the grid integrals of the same functions
    let g = Grid::for_degree(GridKind::ClenshawCurtis, 4, NC).unwrap();
    let (a, b) = (synthesize(&real(conv, 0), &g, NC).unwrap(), synthesize(&real(conv, 1), &g, NC).unwrap());
    near(g.inner_product(&a, &b).unwrap(), PRODUCTS[0], 1e-14, "grid inner product");
    near(g.mean(&a).unwrap(), -1.0, 1e-14, "grid mean");
    near(g.integral(&a).unwrap(), -4.0 * std::f64::consts::PI, 1e-14, "grid integral");
}

#[test]
fn filters() {
    let f = real(Convention::default(), 0);
    let check = |g: &RealCoeffs, want: &dyn Fn(usize) -> f64| {
        for l in 0..=4 {
            for m in 0..=l {
                let ((a, b), (c, s)) = (f.get(l, m).unwrap(), g.get(l, m).unwrap());
                near(c, a * want(l), 2e-15, "filter cos");
                near(s, b * want(l), 2e-15, "filter sin");
            }
        }
    };
    check(&heat_smooth(&f, 0.05, NC).unwrap(), &|l| SMOOTH[0][l]);
    check(&gaussian_smooth(&f, GaussianWidth::Sigma(0.5), NC).unwrap(), &|l| SMOOTH[1][l]);
    check(&gaussian_smooth(&f, GaussianWidth::Fwhm(0.5), NC).unwrap(), &|l| SMOOTH[2][l]);
    check(&filter(&f, &[1.0, 0.0, -2.0, 0.5, 3.0], NC).unwrap(), &|l| [1.0, 0.0, -2.0, 0.5, 3.0][l]);
    check(&laplacian(&f, NC).unwrap(), &|l| [0.0, -2.0, -6.0, -12.0, -20.0][l]);
    let p = poisson(&f, NC).unwrap();
    check(&p.solution, &|l| [0.0, -1.0 / 2.0, -1.0 / 6.0, -1.0 / 12.0, -1.0 / 20.0][l]);
    near(p.removed_mean.re, -1.0 * 0.28209479177387814, 1e-15, "removed mean"); // c_00 Y_00
    assert_eq!(p.removed_mean.im, 0.0);
    check(&linear_combination(2.0, &f, -0.5, &f, NC).unwrap(), &|_| 1.5);
    let z = ComplexCoeffs::from_vec(1, Convention::default(), vec![Complex::new(1.0, 2.0); 4]).unwrap();
    assert_eq!(laplacian(&z, NC).unwrap().get(1, -1).unwrap(), Complex::new(-2.0, -4.0));
    assert_eq!(linear_combination(2.0, &z, 1.0, &z, NC).unwrap().get(1, 1).unwrap(), Complex::new(3.0, 6.0));
}

#[test]
fn fits() {
    let col = |k: usize| FIT_DATA.iter().map(|r| r[k]).collect::<Vec<f64>>();
    let p = Points::new(&col(0), &col(1), AngleUnit::Radians).unwrap();
    for &(weighted, kind, info, c) in FITS {
        let w = col(3);
        let penalty = [Penalty::None, Penalty::Fixed(1.0 / 64.0), Penalty::Gcv][kind];
        let conv = Convention::new(Norm::Orthonormal, false);
        let r = fit(&p, &col(2), weighted.then_some(&w[..]), 2, penalty, conv, NC).unwrap();
        // the minimum of a smooth function is found to half the digits
        let tol = if kind == 2 { 2e-7 } else { 1e-13 };
        for (got, want) in [r.lambda, r.rms_residual, r.effective_dof, r.gcv.unwrap(), r.condition].into_iter().zip(info) {
            near(got / want.max(1e-300), if want == 0.0 { 0.0 } else { 1.0 }, tol, &format!("{weighted} {kind}"));
        }
        // the same function in another convention
        let other = Convention::new(Norm::Schmidt, true);
        let s = fit(&p, &col(2), weighted.then_some(&w[..]), 2, penalty, other, NC).unwrap();
        assert_eq!((s.coeffs.convention(), s.lambda), (other, r.lambda));
        assert!(distance(&s.coeffs.convert(conv, NC).unwrap(), &r.coeffs, NC).unwrap() < 1e-14);
        assert_eq!(r.search, (kind == 2).then_some(SearchEnd::Interior));
        let mut i = 0;
        for l in 0..=2 {
            for m in 0..=l {
                let (a, b) = r.coeffs.get(l, m).unwrap();
                near(a, c[i], tol, "fit cos");
                if m > 0 {
                    near(b, c[i + 1], tol, "fit sin");
                    i += 1;
                }
                i += 1;
            }
        }
    }
}

/// The ends of the search interval, repeated points, fewer points than coefficients.
#[test]
fn limits_of_fits() {
    for &(name, lambda, data, info, c) in FIT_LIMITS {
        let col = |k: usize| data.iter().map(|r| r[k]).collect::<Vec<f64>>();
        let p = Points::new(&col(0), &col(1), AngleUnit::Radians).unwrap();
        let conv = Convention::new(Norm::Orthonormal, false);
        let r = fit(&p, &col(2), None, 2, lambda.map_or(Penalty::Gcv, Penalty::Fixed), conv, NC).unwrap();
        let search = [("Lower", SearchEnd::Lower), ("Upper", SearchEnd::Upper)].iter().find(|s| s.0 == name).map(|s| s.1);
        assert_eq!(r.search, search);
        near(r.lambda / info[0], 1.0, 1e-13, name);
        near(r.effective_dof, info[2], 1e-12, name);
        near(r.condition / info[4], 1.0, 1e-8, name);
        if name == "Lower" {
            // the residual is rounding noise
            assert!(r.rms_residual < 1e-14 && r.gcv.unwrap() < 1e-28);
        } else {
            near(r.rms_residual / info[1], 1.0, 1e-9, name);
            near(r.gcv.unwrap() / info[3], 1.0, 1e-9, name);
        }
        let got: Vec<f64> = (0..=2).flat_map(|l| (0..=l).flat_map(move |m| [(l, m, 0), (l, m, 1)])).filter(|x| x.1 > 0 || x.2 == 0)
            .map(|(l, m, k)| r.coeffs.get(l, m).map(|x| if k == 0 { x.0 } else { x.1 }).unwrap()).collect();
        assert_eq!(got.len(), 9);
        got.iter().zip(c).for_each(|(got, want)| near(*got, want, 1e-11, name));
    }
}

/// Nodes and weights of grids with 32 and 33 latitudes.
#[test]
fn larger_grids() {
    for &(kind, n, j, want) in GRIDS_LARGE {
        let g = Grid::new(kind, n, 3, 0.0, NC).unwrap();
        near(g.colatitudes()[j], want[0], 1e-15, &format!("{kind:?} {n} node {j}"));
        near(g.weights()[j], want[1], 1e-15, &format!("{kind:?} {n} weight {j}"));
    }
    // two rows are the poles or the equator: weight 1 each by symmetry; a single row has weight 2
    assert_eq!(Grid::new(GridKind::ClenshawCurtis, 2, 1, 0.0, NC).unwrap().weights(), [1.0, 1.0]);
    assert_eq!(Grid::new(GridKind::Equiangular, 1, 1, 0.0, NC).unwrap().weights(), [2.0]);
    assert_eq!(Grid::new(GridKind::GaussLegendre, 1, 1, 0.0, NC).unwrap().weights(), [2.0]);
}

/// The complex coefficients of a real function, and back, in every convention.
#[test]
fn real_to_complex() {
    for &(n, cs, l, m, want) in TO_COMPLEX {
        let mut f = RealCoeffs::zeros(4, Convention::new(n, cs)).unwrap();
        let s = if m == 0 { 0.0 } else { 2.0 };
        f.set(l, m, 1.0, s).unwrap();
        let z = f.to_complex(NC).unwrap();
        let (a, b) = (z.get(l, m as isize).unwrap(), z.get(l, -(m as isize)).unwrap());
        for (got, want) in [a.re, a.im, b.re, b.im].into_iter().zip(want) {
            assert!((got - want).abs() <= 1e-15 * want.abs(), "{n:?} {cs} {l} {m}: {got:e} {want:e}");
        }
        assert_eq!(z.values().iter().filter(|z| z.re != 0.0 || z.im != 0.0).count(), if m == 0 { 1 } else { 2 });
        // i f: the real part is 0 up to rounding, the imaginary part is f
        let turned = ComplexCoeffs::from_vec(4, z.convention(), z.values().iter().map(|z| Complex::new(-z.im, z.re)).collect()).unwrap();
        let (re, im) = turned.to_real(NC).unwrap();
        let (c, d) = im.get(l, m).unwrap();
        near(c, 1.0, 1e-15, "to_real");
        near(d, s, 1e-15, "to_real");
        assert!(re.cos().iter().chain(re.sin()).all(|x| x.abs() < 1e-15));
    }
}

/// The cross-validation function of these data has two minima; the search must find the smaller one.
#[test]
fn cross_validation_with_two_minima() {
    let col = |k: usize| FIT_DATA.iter().map(|r| r[k]).collect::<Vec<f64>>();
    let p = Points::new(&col(0), &col(1), AngleUnit::Radians).unwrap();
    let (data, info, c) = TWO_MINIMA;
    let (y, w): (Vec<f64>, Vec<f64>) = data.iter().map(|r| (r[0], r[1])).unzip();
    let r = fit(&p, &y, Some(&w), 2, Penalty::Gcv, Convention::new(Norm::Orthonormal, false), NC).unwrap();
    assert_eq!(r.search, Some(SearchEnd::Interior));
    for (got, want) in [r.lambda, r.rms_residual, r.effective_dof, r.gcv.unwrap(), r.condition].into_iter().zip(info) {
        near(got / want, 1.0, 2e-7, "two minima");
    }
    let got = (0..=2).flat_map(|l| (0..=l).map(move |m| (l, m))).flat_map(|(l, m)| {
        let (a, b) = r.coeffs.get(l, m).unwrap();
        if m == 0 { vec![a] } else { vec![a, b] }
    });
    got.zip(c).for_each(|(got, want)| near(got, want, 2e-7, "two minima, coefficients"));
}

/// Degree 1 at the points +-x, +-y, +-z with one weight w for each pair: the three axes don't mix, s^2 = 2 w/n (3/(4 pi))/4, z^2 = w/n d^2/2 with the
/// difference d of a pair, and the means of the pairs give the rest: a sum by hand. Its minimum is narrow, between two ends that are 32% and 80%
/// higher: a search with 12 steps ends at the upper one. lambda, dof and gcv from 50-digit decimal arithmetic.
#[test]
fn cross_validation_with_a_narrow_minimum() {
    let half = std::f64::consts::FRAC_PI_2;
    let p = Points::new(&[half, half, half, half, 0.0, 2.0 * half], &[0.0, 2.0 * half, half, -half, 0.0, 0.0], AngleUnit::Radians).unwrap();
    let y = [1.75, 0.75, 4.75, -11.75, 1.75, -7.75];
    let w = [1.0, 1.0, 1.0 / 64.0, 1.0 / 64.0, 1.0 / 512.0, 1.0 / 512.0];
    let r = fit(&p, &y, Some(&w), 1, Penalty::Gcv, Convention::new(Norm::Orthonormal, false), NC).unwrap();
    assert_eq!(r.search, Some(SearchEnd::Interior));
    // the minimum of a smooth function is found to half the digits
    near(r.lambda / 1.14530248061637084512e-04, 1.0, 1e-6, "lambda");
    near(r.effective_dof, 2.97835585837325922398, 1e-6, "dof");
    near(r.gcv.unwrap() / 6.34538251006725451120e-01, 1.0, 1e-12, "gcv");
}

/// Two places and degree 1. F^2 = 3/(16 pi) by the addition theorem, and one direction has no data, so the condition number is sqrt(F^2/lambda + 1).
/// The limit is 1/(eps max(n, 4)).
#[test]
fn the_limit_of_the_condition_number() {
    let f2 = 3.0 / (16.0 * std::f64::consts::PI);
    for n in [2, 100] {
        let limit = 1.0 / (f64::EPSILON * n.max(4) as f64);
        let list = |f: &dyn Fn(usize) -> f64| (0..n).map(f).collect::<Vec<f64>>();
        let p = Points::new(&list(&|i| 1.0 + (i % 2) as f64), &list(&|i| 2.0 - (i % 2) as f64), AngleUnit::Radians).unwrap();
        let run = |part: f64| fit(&p, &list(&|i| (i % 2) as f64), None, 1, Penalty::Fixed(f2 / (part * limit).powi(2)), Convention::new(Norm::Orthonormal, false), NC);
        near(run(0.99).unwrap().condition / limit, 0.99, 1e-12, "inside");
        let Err(Error::Undetermined { condition }) = run(1.01) else { panic!("{n}: accepted") };
        near(condition / limit, 1.01, 1e-12, "outside");
    }
}

/// Two points on the equator, d apart: without the constant the only singular value is F d/2. Up to F eps (4 + 16) it counts as rounding, that is up
/// to d = 40 eps: half of that is one place for cross-validation, twice that is two.
#[test]
fn points_that_are_nearly_at_one_place() {
    let half = std::f64::consts::FRAC_PI_2;
    let run = |d: f64| {
        let p = Points::new(&[half; 2], &[0.0, d * f64::EPSILON], AngleUnit::Radians).unwrap();
        fit(&p, &[1.0, 2.0], None, 1, Penalty::Gcv, Convention::new(Norm::Orthonormal, false), NC)
    };
    assert_eq!(run(20.0), Err(Error::Undetermined { condition: f64::INFINITY }));
    assert!(run(80.0).is_ok(), "{:?}", run(80.0));
}

/// The order of the arrays, the arithmetic of `Complex`, `resized`: exact values.
#[test]
fn arrays_and_numbers() {
    let conv = Convention::new(Norm::Schmidt, false);
    let f = RealCoeffs::from_vecs(2, conv, vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0], vec![0.0, 0.0, 7.0, 0.0, 8.0, 9.0]).unwrap();
    assert_eq!([f.get(0, 0), f.get(1, 0), f.get(1, 1)], [Ok((1.0, 0.0)), Ok((2.0, 0.0)), Ok((3.0, 7.0))]);
    assert_eq!([f.get(2, 0), f.get(2, 1), f.get(2, 2)], [Ok((4.0, 0.0)), Ok((5.0, 8.0)), Ok((6.0, 9.0))]);
    assert_eq!((f.lmax(), f.convention(), f.cos()[4], f.sin()[4]), (2, conv, 5.0, 8.0));
    let cut = f.resized(1).unwrap();
    assert_eq!((cut.lmax(), cut.convention(), cut.cos(), cut.sin()), (1, conv, &[1.0, 2.0, 3.0][..], &[0.0, 0.0, 7.0][..]));
    assert_eq!(cut.resized(2).unwrap(), RealCoeffs::from_vecs(2, conv, vec![1.0, 2.0, 3.0, 0.0, 0.0, 0.0], vec![0.0, 0.0, 7.0, 0.0, 0.0, 0.0]).unwrap());
    let list: Vec<Complex> = (0..9).map(|i| Complex::new(f64::from(i), -0.5 * f64::from(i))).collect();
    let z = ComplexCoeffs::from_vec(2, conv, list.clone()).unwrap();
    for (i, (l, m)) in [(0, 0), (1, -1), (1, 0), (1, 1), (2, -2), (2, -1), (2, 0), (2, 1), (2, 2)].into_iter().enumerate() {
        assert_eq!(z.get(l, m), Ok(list[i]));
    }
    assert_eq!((z.resized(1).unwrap().values(), z.resized(3).unwrap().values()[8], z.resized(3).unwrap().values()[9]), (&list[..4], list[8], Complex::default()));
    let (a, b) = (Complex::new(1.0, 2.0), Complex::new(3.0, -5.0));
    assert_eq!((a + b, a - b, a * b), (Complex::new(4.0, -3.0), Complex::new(-2.0, 7.0), Complex::new(13.0, 1.0)));
}

/// The operators on complex expansions, and a rotation in another convention, with the numbers of the real ones.
#[test]
fn operators_on_complex_expansions() {
    let conv = Convention::new(Norm::Schmidt, false);
    let f = complex(conv);
    let check = |g: &ComplexCoeffs, want: &dyn Fn(usize) -> f64| {
        for l in 0..=4usize {
            for m in -(l as isize)..=l as isize {
                let (a, b) = (f.get(l, m).unwrap(), g.get(l, m).unwrap());
                near(b.re, a.re * want(l), 2e-15, "re");
                near(b.im, a.im * want(l), 2e-15, "im");
            }
        }
    };
    check(&heat_smooth(&f, 0.05, NC).unwrap(), &|l| SMOOTH[0][l]);
    check(&gaussian_smooth(&f, GaussianWidth::Sigma(0.5), NC).unwrap(), &|l| SMOOTH[1][l]);
    check(&gaussian_smooth(&f, GaussianWidth::Fwhm(0.5), NC).unwrap(), &|l| SMOOTH[2][l]);
    check(&filter(&f, &[1.0, 0.0, -2.0, 0.5, 3.0], NC).unwrap(), &|l| [1.0, 0.0, -2.0, 0.5, 3.0][l]);
    check(&laplacian(&f, NC).unwrap(), &|l| [0.0, -2.0, -6.0, -12.0, -20.0][l]);
    let p = poisson(&f, NC).unwrap();
    check(&p.solution, &|l| [0.0, -1.0 / 2.0, -1.0 / 6.0, -1.0 / 12.0, -1.0 / 20.0][l]);
    // Y_00 = 1 in this convention, c_00 = 0.5 + 0.25 i
    assert_eq!(f.get(0, 0).unwrap(), Complex::new(0.5, 0.25));
    near(p.removed_mean.re, 0.5, 1e-15, "removed mean");
    near(p.removed_mean.im, 0.25, 1e-15, "removed mean");
    let r = Rotation::new(0.75, 2.25, -1.25).unwrap();
    let g = complex(Convention::default()).convert(conv, NC).unwrap().rotated(&r, NC).unwrap().convert(Convention::default(), NC).unwrap();
    for &(l, m, want) in ROTATED_COMPLEX {
        let got = g.get(l, m).unwrap();
        near(got.re, want[0], 5e-15, "rotated re");
        near(got.im, want[1], 5e-15, "rotated im");
    }
}

/// Other numbers of longitudes (primes above 13 among them), and an analysis of a lower degree than the grid allows.
#[test]
fn other_grid_sizes() {
    let conv = Convention::default();
    let f = real(conv, 0);
    for (kind, nlat, nlon) in [(GridKind::GaussLegendre, 7, 17), (GridKind::Equiangular, 12, 34), (GridKind::ClenshawCurtis, 11, 13), (GridKind::DriscollHealy, 11, 19)] {
        let g = Grid::new(kind, nlat, nlon, -0.7, NC).unwrap();
        let v = synthesize(&f, &g, NC).unwrap();
        for (j, q) in g.colatitudes().iter().enumerate() {
            let p = Points::new(&vec![*q; nlon], &g.longitudes(), AngleUnit::Radians).unwrap();
            synthesize_at(&f, &p, NC).unwrap().iter().zip(&v[j * nlon..]).for_each(|(a, b)| near(*b, *a, 1e-14, "value"));
        }
        for l in [2, 4] {
            let a = analyze(&g, &v, l, conv, NC).unwrap();
            assert!(a.lmax() == l && distance(&a, &f.resized(l).unwrap(), NC).unwrap() < 1e-14, "{kind:?} {l}");
        }
    }
}
