//! Closed forms, identities, errors, extreme and degenerate input.
use spherical_harmonics::*;
use std::cell::Cell;
use std::f64::consts::PI;

const NC: Cancel = &never;
const KINDS: [GridKind; 4] = [GridKind::GaussLegendre, GridKind::DriscollHealy, GridKind::Equiangular, GridKind::ClenshawCurtis];

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    fn coeffs(&mut self, l: usize, conv: Convention) -> RealCoeffs {
        let mut r = RealCoeffs::zeros(l, conv).unwrap();
        for i in 0..=l {
            for m in 0..=i {
                let (a, b) = (self.next(), self.next());
                r.set(i, m, a, if m == 0 { 0.0 } else { b }).unwrap();
            }
        }
        r
    }
    fn points(&mut self, n: usize) -> Points {
        let q: Vec<f64> = (0..n).map(|_| self.next().acos()).collect();
        let f: Vec<f64> = (0..n).map(|_| 7.0 * self.next()).collect();
        Points::new(&q, &f, AngleUnit::Radians).unwrap()
    }
}
fn std() -> Convention {
    Convention::default()
}
fn at(q: f64, f: f64) -> Points {
    Points::new(&[q], &[f], AngleUnit::Radians).unwrap()
}

#[test]
fn closed_forms() {
    // the values of the entry: Y_00, Y_10 at the pole
    let v = legendre(4, 0, 0.0, std(), NC).unwrap().value;
    assert!((v[0] - 0.28209479177387814).abs() < 1e-16 && (v[1] - 0.4886025119029199).abs() < 1e-16);
    // Y_11 = -sqrt(3/(8 pi)) sin q e^(i phi), with the Condon-Shortley sign
    let mut z = ComplexCoeffs::zeros(1, std()).unwrap();
    z.set(1, 1, Complex::new(1.0, 0.0)).unwrap();
    let (re, im) = synthesize_at_complex(&z, &at(0.8, 0.5), NC).unwrap();
    let a = -(3.0 / (8.0 * PI)).sqrt() * 0.8f64.sin();
    assert!((re[0] - a * 0.5f64.cos()).abs() < 1e-16 && (im[0] - a * 0.5f64.sin()).abs() < 1e-16);
    // f = cos^2 q: c_00 = 2 sqrt(pi)/3, c_20 = (4/3) sqrt(pi/5), all others 0
    for kind in KINDS {
        let g = Grid::for_degree(kind, 3, NC).unwrap();
        let v: Vec<f64> = g.colatitudes().iter().flat_map(|q| vec![q.cos().powi(2); g.nlon()]).collect();
        let c = analyze(&g, &v, 3, std(), NC).unwrap();
        for l in 0..=3 {
            for m in 0..=l {
                let want = [2.0 * PI.sqrt() / 3.0, 0.0, 4.0 / 3.0 * (PI / 5.0).sqrt(), 0.0][l] * f64::from(u8::from(m == 0));
                let (a, b) = c.get(l, m).unwrap();
                assert!((a - want).abs() < 2e-15 && b.abs() < 1e-16, "{kind:?} {l} {m} {a}");
            }
        }
        assert!((g.integral(&v).unwrap() - 4.0 * PI / 3.0).abs() < 2e-15);
    }
}

#[test]
fn addition_theorem() {
    let mut r = Rng(1);
    for q in [0.0, 1e-8, PI, r.next().acos(), r.next().acos()] {
        let l = 40;
        let s: f64 = (0..=l).map(|m| (if m == 0 { 1.0 } else { 2.0 }) * legendre(l, m, q, std(), NC).unwrap().value[l - m].powi(2)).sum();
        assert!((s / ((2 * l + 1) as f64 / (4.0 * PI)) - 1.0).abs() < 1e-13);
    }
}

#[test]
fn round_trips_and_orthonormality() {
    let mut r = Rng(2);
    for kind in KINDS {
        for l in [0, 1, 2, 7, 33] {
            let g = Grid::for_degree(kind, l, NC).unwrap();
            assert!(g.max_degree() >= l);
            let c = r.coeffs(l, std());
            let v = synthesize(&c, &g, NC).unwrap();
            let b = analyze(&g, &v, l, std(), NC).unwrap();
            assert!(distance(&c, &b, NC).unwrap() < 1e-14 * (l + 1) as f64, "{kind:?} {l}");
            // Parseval by the grid weights
            let e = inner_product(&c, &c, NC).unwrap().re;
            assert!((g.inner_product(&v, &v).unwrap() / e - 1.0).abs() < 1e-13);
        }
        let g = Grid::for_degree(kind, 5, NC).unwrap();
        let unit = |l, m, c, s| {
            let mut a = RealCoeffs::zeros(5, std()).unwrap();
            a.set(l, m, c, s).unwrap();
            synthesize(&a, &g, NC).unwrap()
        };
        let mut all = Vec::new();
        for l in 0..=5 {
            for m in 0..=l {
                all.push(unit(l, m, 1.0, 0.0));
                if m > 0 {
                    all.push(unit(l, m, 0.0, 1.0));
                }
            }
        }
        for (i, a) in all.iter().enumerate() {
            for (j, b) in all.iter().enumerate() {
                assert!((g.inner_product(a, b).unwrap() - f64::from(u8::from(i == j))).abs() < 1e-14);
            }
        }
    }
}

/// Large degree: high orders don't underflow.
#[test]
fn large_degree() {
    let l = 4000;
    // p_mm at the equator: sqrt((2m+1)!!/(2m)!!/(4 pi)) grows like (m/pi)^(1/4) sqrt(2)/sqrt(4 pi)
    let v = legendre(l, l, PI / 2.0, std(), NC).unwrap().value[0];
    assert!((v / ((4.0 * l as f64 / PI).powf(0.25) / (4.0 * PI).sqrt()) - 1.0).abs() < 1e-3);
    // the maximum near the turning point is of size 1 although the seed is about 1e-1600
    let v = legendre(l, 1500, 0.4, std(), NC).unwrap().value;
    assert_eq!(v[0], 0.0);
    assert!(v.iter().fold(0.0f64, |m, x| m.max(x.abs())) > 0.4);
    let mut c = RealCoeffs::zeros(280, std()).unwrap();
    c.set(280, 250, 1.0, 0.0).unwrap();
    let g = Grid::new(GridKind::GaussLegendre, 281, 561, 0.0, NC).unwrap();
    let y = synthesize(&c, &g, NC).unwrap();
    let b = analyze(&g, &y, 280, std(), NC).unwrap();
    assert!((b.get(280, 250).unwrap().0 - 1.0).abs() < 1e-13);
    assert!((power_spectrum(&b, PowerNorm::Energy, NC).unwrap()[..280].iter().sum::<f64>()) < 1e-26);
}

#[test]
fn rotation_identities() {
    let mut r = Rng(3);
    let l = 12;
    for i in 0..12 {
        let c = r.coeffs(l, std());
        let beta = [0.0, PI, PI / 2.0, 1e-9, PI - 1e-9, -1.0, 5.0, 2.0, 100.0, 1.0, 3.0, 1.5][i];
        let (a, b) = (Rotation::new(3.0 * r.next(), beta, 3.0 * r.next()).unwrap(), Rotation::new(r.next(), 2.0 * r.next(), r.next()).unwrap());
        let ca = c.rotated(&a, NC).unwrap();
        // values of the rotated function at rotated points
        let p = r.points(5);
        let m = a.matrix();
        for (q, f) in p.colatitudes().iter().zip(p.longitudes()) {
            let x = [q.sin() * f.cos(), q.sin() * f.sin(), q.cos()];
            let y: [f64; 3] = std::array::from_fn(|i| (0..3).map(|j| m[i][j] * x[j]).sum());
            let v = synthesize_at(&c, &at(*q, *f), NC).unwrap()[0];
            let w = synthesize_at(&ca, &at(y[0].hypot(y[1]).atan2(y[2]), y[1].atan2(y[0])), NC).unwrap()[0];
            assert!((v - w).abs() < 1e-13, "{beta} {v} {w}");
        }
        let (s, t) = (power_spectrum(&c, PowerNorm::Energy, NC).unwrap(), power_spectrum(&ca, PowerNorm::Energy, NC).unwrap());
        assert!(s.iter().zip(&t).all(|(s, t)| (s - t).abs() < 1e-13 * s));
        assert!(invariant_distance(&c, &ca, NC).unwrap() < 1e-13 && distance(&c, &ca, NC).unwrap() > 0.1);
        // composition and inverse
        let one = ca.rotated(&b, NC).unwrap();
        let two = c.rotated(&b.after(&a).unwrap(), NC).unwrap();
        assert!(distance(&one, &two, NC).unwrap() < 5e-13, "{beta} {}", distance(&one, &two, NC).unwrap());
        assert!(distance(&ca.rotated(&a.inverse(), NC).unwrap(), &c, NC).unwrap() < 1e-13);
        let back = Rotation::from_matrix(&m).unwrap().matrix();
        assert!((0..9).all(|k| (back[k / 3][k % 3] - m[k / 3][k % 3]).abs() < 1e-15));
    }
    // rotations that nearly undo each other; angles of many turns
    let c = r.coeffs(l, std());
    let turns = Rotation::new(1e10 + 0.123, -3e12 - 0.123, 2e12 + 0.7).unwrap();
    for size in [1e-3, 1e-6, 1e-8, 1.1e-9, 1e-10, 1e-15, 0.0] {
        let a = Rotation::new(3.0 * r.next(), 3.0 * r.next(), 3.0 * r.next()).unwrap();
        for small in [Rotation::new(3.0 * r.next(), size, 3.0 * r.next()).unwrap(), Rotation::new(3.0 * r.next(), PI - size, 3.0 * r.next()).unwrap(), turns] {
            let b = small.after(&a.inverse()).unwrap();
            let one = c.rotated(&a, NC).unwrap().rotated(&b, NC).unwrap();
            let two = c.rotated(&b.after(&a).unwrap(), NC).unwrap();
            assert!(distance(&one, &two, NC).unwrap() < 1e-13 && distance(&two, &c.rotated(&small, NC).unwrap(), NC).unwrap() < 1e-13, "{size}");
        }
    }
    // a small degree beside a large one, also in the unnormalised convention at a degree where complex coefficients overflow
    let mut c = RealCoeffs::zeros(90, Convention::new(Norm::Unnormalized, false)).unwrap();
    c.set(0, 0, 1e-300, 0.0).unwrap();
    c.set(1, 1, 1e300, 0.0).unwrap();
    c.set(90, 90, 1.0, 0.0).unwrap();
    let g = c.rotated(&Rotation::new(0.0, PI / 2.0, 0.0).unwrap(), NC).unwrap();
    // x becomes -z
    assert!((g.get(0, 0).unwrap().0 / 1e-300 - 1.0).abs() < 1e-14 && (g.get(1, 0).unwrap().0 / 1e300 + 1.0).abs() < 1e-14);
    let z = ComplexCoeffs::from_vec(1, std(), [1e-300, 0.0, 1e300, 0.0].map(|x| Complex::new(0.0, x)).to_vec()).unwrap();
    let g = z.rotated(&Rotation::new(0.0, PI / 2.0, 0.0).unwrap(), NC).unwrap();
    assert!((g.get(0, 0).unwrap().im / 1e-300 - 1.0).abs() < 1e-14 && (g.get(1, 1).unwrap().im / 1e300 + 0.5f64.sqrt()).abs() < 1e-14);
    // the bound of the invariant distance
    let (f, g) = (r.coeffs(l, std()), r.coeffs(l, std()));
    let d = invariant_distance(&f, &g, NC).unwrap();
    for _ in 0..10 {
        let a = Rotation::new(3.0 * r.next(), 3.0 * r.next(), 3.0 * r.next()).unwrap();
        assert!(d <= distance(&f, &g.rotated(&a, NC).unwrap(), NC).unwrap());
    }
    // a row of a high degree has norm 1
    let s: f64 = (-300..=300).map(|k| wigner_d(300, 41, k, 1.234, NC).unwrap().powi(2)).sum();
    assert!((s - 1.0).abs() < 1e-12);
}

#[test]
fn grid_errors() {
    // 2 L latitudes are too few for the equiangular kinds, L for Gauss-Legendre
    for (kind, least) in [(GridKind::GaussLegendre, 5), (GridKind::DriscollHealy, 10), (GridKind::Equiangular, 9), (GridKind::ClenshawCurtis, 9)] {
        assert_eq!(Grid::new(kind, least, 9, 0.0, NC).unwrap().max_degree(), 4);
        let g = Grid::new(kind, least - 1, 9, 0.0, NC).unwrap();
        assert_eq!(analyze(&g, &vec![0.0; (least - 1) * 9], 4, std(), NC), Err(Error::GridTooSmall { max: 3, got: 4 }));
        let g = Grid::new(kind, least, 8, 0.0, NC).unwrap();
        assert_eq!(analyze(&g, &vec![0.0; least * 8], 4, std(), NC), Err(Error::GridTooSmall { max: 3, got: 4 }));
    }
    let g = Grid::for_degree(GridKind::GaussLegendre, 2, NC).unwrap();
    assert_eq!((g.nlat(), g.nlon()), (3, 5));
    let g8 = |k| Grid::for_degree(k, 3, NC).unwrap().nlat();
    assert_eq!(KINDS.map(g8), [4, 8, 8, 7]);
    let mut v = vec![1.0; 15];
    v[7] = f64::NAN;
    assert_eq!(analyze(&g, &v, 2, std(), NC), Err(Error::NonFinite { index: 7 }));
    assert_eq!(g.integral(&v), Err(Error::NonFinite { index: 7 }));
    assert_eq!(g.inner_product(&vec![1.0; 15], &v), Err(Error::NonFinite { index: 7 }));
    assert_eq!(analyze(&g, &v[..14], 2, std(), NC), Err(Error::Length { expected: 15, got: 14 }));
    assert_eq!(g.mean(&v[..3]), Err(Error::Length { expected: 15, got: 3 }));
    let field = VectorField { theta: vec![0.0; 15], phi: vec![0.0; 14] };
    assert_eq!(analyze_vector(&g, &field, 2, std(), NC), Err(Error::Length { expected: 15, got: 14 }));
    assert_eq!(Grid::new(GridKind::GaussLegendre, 0, 5, 0.0, NC).unwrap_err(), Error::GridShape);
    assert_eq!(Grid::new(GridKind::ClenshawCurtis, 1, 5, 0.0, NC).unwrap_err(), Error::GridShape);
    assert_eq!(Grid::new(GridKind::Equiangular, 1, 0, 0.0, NC).unwrap_err(), Error::GridShape);
    assert_eq!(Grid::new(GridKind::Equiangular, usize::MAX, 2, 0.0, NC).unwrap_err(), Error::GridShape);
    assert_eq!(Grid::new(GridKind::Equiangular, MAX_LATITUDES, MAX_LONGITUDES, 0.0, NC).unwrap_err(), Error::TooLarge);
    assert!(matches!(Grid::new(GridKind::Equiangular, 2, 2, f64::NAN, NC), Err(Error::Parameter(_))));
    assert_eq!(Grid::for_degree(GridKind::Equiangular, usize::MAX, NC).unwrap_err(), Error::Degree { max: MAX_DEGREE, got: usize::MAX });
}

#[test]
fn argument_errors() {
    let f = RealCoeffs::zeros(3, std()).unwrap();
    // mixed phase conventions, seen with m = 1; mixed degrees
    let mut a = f.clone();
    a.set(1, 1, 1.0, 0.0).unwrap();
    let b = a.convert(Convention::new(Norm::Orthonormal, false), NC).unwrap();
    assert_eq!(b.get(1, 1).unwrap().0, -1.0);
    assert_eq!(distance(&a, &b, NC), Err(Error::ConventionMismatch));
    assert_eq!(cross_spectrum(&a, &b, PowerNorm::Power, NC), Err(Error::ConventionMismatch));
    assert_eq!(coherence(&a, &b, NC), Err(Error::ConventionMismatch));
    assert_eq!(inner_product(&a, &b, NC), Err(Error::ConventionMismatch));
    assert_eq!(invariant_distance(&a, &b, NC), Err(Error::ConventionMismatch));
    assert_eq!(linear_combination(1.0, &a, 1.0, &b, NC), Err(Error::ConventionMismatch));
    let v = VectorCoeffs { divergence_part: a.clone(), curl_part: b };
    assert_eq!(vector_at(&v, &at(1.0, 1.0), NC), Err(Error::ConventionMismatch));
    let small = a.resized(2).unwrap();
    assert_eq!(distance(&a, &small, NC), Err(Error::DegreeMismatch));
    assert_eq!(small.resized(3).unwrap(), a);
    assert_eq!(a.to_complex(NC).unwrap().resized(2).unwrap(), small.to_complex(NC).unwrap());
    // coefficients
    assert_eq!(RealCoeffs::zeros(MAX_DEGREE + 1, std()), Err(Error::Degree { max: MAX_DEGREE, got: MAX_DEGREE + 1 }));
    assert_eq!(ComplexCoeffs::zeros(usize::MAX, std()), Err(Error::Degree { max: MAX_DEGREE, got: usize::MAX }));
    assert_eq!(a.get(4, 0), Err(Error::Order));
    assert_eq!(a.get(1, 2), Err(Error::Order));
    assert_eq!(a.to_complex(NC).unwrap().get(1, -2), Err(Error::Order));
    assert_eq!(a.to_complex(NC).unwrap().get(3, isize::MIN), Err(Error::Order));
    assert_eq!(a.set(2, 1, f64::NAN, 0.0), Err(Error::NonFinite { index: 4 }));
    assert!(matches!(a.set(2, 0, 0.0, 1.0), Err(Error::Parameter(_))));
    assert!(matches!(RealCoeffs::from_vecs(0, std(), vec![1.0], vec![1.0]), Err(Error::Parameter(_))));
    assert_eq!(RealCoeffs::from_vecs(1, std(), vec![1.0], vec![0.0]), Err(Error::Length { expected: 3, got: 1 }));
    assert_eq!(ComplexCoeffs::from_vec(0, std(), vec![Complex::new(0.0, f64::INFINITY)]), Err(Error::NonFinite { index: 0 }));
    // points
    let new = |q, f, u| Points::new(&[q], &[f], u).map(|p| (p.colatitudes()[0], p.longitudes()[0]));
    assert_eq!(new(180.0, 90.0, AngleUnit::Degrees), Ok((PI, PI / 2.0)));
    assert_eq!(new(180.5, 0.0, AngleUnit::Degrees), Err(Error::Colatitude { index: 0 }));
    assert_eq!(new(-0.1, 0.0, AngleUnit::Radians), Err(Error::Colatitude { index: 0 }));
    assert_eq!(new(90.0, 0.0, AngleUnit::Radians), Err(Error::Colatitude { index: 0 }));
    assert_eq!(new(1.0, f64::NAN, AngleUnit::Radians), Err(Error::NonFinite { index: 0 }));
    let p = Points::from_latitude(&[90.0, -90.0, 30.0], &[0.0, 360.0, -90.0], AngleUnit::Degrees).unwrap();
    assert_eq!(p.colatitudes(), [0.0, PI, PI / 3.0]);
    assert_eq!(p.longitudes(), [0.0, 0.0, -PI / 2.0]);
    assert_eq!(p.len(), 3);
    assert!(!p.is_empty());
    assert_eq!(Points::from_latitude(&[91.0], &[0.0], AngleUnit::Degrees).unwrap_err(), Error::Colatitude { index: 0 });
    assert_eq!(Points::from_latitude(&[0.25], &[1.0], AngleUnit::Radians).unwrap().colatitudes()[0], PI / 2.0 - 0.25);
    assert_eq!(Points::new(&[1.0], &[], AngleUnit::Radians).unwrap_err(), Error::Length { expected: 1, got: 0 });
    // parameters
    assert!(matches!(heat_smooth(&a, -1.0, NC), Err(Error::Parameter(_))));
    assert!(matches!(heat_smooth(&a, f64::NAN, NC), Err(Error::Parameter(_))));
    assert!(matches!(gaussian_smooth(&a, GaussianWidth::Fwhm(f64::INFINITY), NC), Err(Error::Parameter(_))));
    // any finite width: one whose square is no f64 leaves the mean only
    a.set(0, 0, 2.0, 0.0).unwrap();
    let mut only = f.clone();
    only.set(0, 0, 2.0, 0.0).unwrap();
    for w in [GaussianWidth::Sigma(1e149), GaussianWidth::Sigma(1e200), GaussianWidth::Sigma(f64::MAX), GaussianWidth::Fwhm(f64::MAX)] {
        assert_eq!(gaussian_smooth(&a, w, NC).unwrap(), only);
    }
    assert!(matches!(gaussian_smooth(&a, GaussianWidth::Sigma(-1e-300), NC), Err(Error::Parameter(_))));
    assert_eq!(filter(&a, &[1.0], NC), Err(Error::Length { expected: 4, got: 1 }));
    assert_eq!(filter(&a, &[1.0, f64::NAN, 0.0, 0.0], NC), Err(Error::NonFinite { index: 1 }));
    assert_eq!(legendre(3, 4, 1.0, std(), NC), Err(Error::Order));
    assert_eq!(legendre(3, 1, 4.0, std(), NC), Err(Error::Colatitude { index: 0 }));
    assert!(matches!(Rotation::new(0.0, f64::NAN, 0.0), Err(Error::Parameter(_))));
    assert!(matches!(Rotation::from_matrix(&[[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]]), Err(Error::Parameter(_))));
    assert!(matches!(Rotation::from_matrix(&[[f64::NAN; 3]; 3]), Err(Error::Parameter(_))));
    assert_eq!(wigner_d(3, 4, 0, 1.0, NC), Err(Error::Order));
    assert_eq!(wigner_d(3, isize::MIN, 0, 1.0, NC), Err(Error::Order));
    assert_eq!(wigner_d(usize::MAX, 0, 0, 1.0, NC), Err(Error::Degree { max: MAX_SINGLE_DEGREE, got: usize::MAX }));
}

#[test]
fn names() {
    assert_eq!(std().name(), "orthonormal, with Condon-Shortley phase");
    let mut all: Vec<String> = Vec::new();
    for n in [Norm::Orthonormal, Norm::Geodesy4Pi, Norm::Schmidt, Norm::Unnormalized] {
        for p in [false, true] {
            let s = Convention::new(n, p).to_string();
            assert_eq!(s.ends_with(", with Condon-Shortley phase"), p);
            all.push(s);
        }
    }
    all.sort();
    all.dedup();
    assert_eq!(all.len(), 8);
    assert!(Error::GridTooSmall { max: 3, got: 4 }.to_string().contains('3'));
}

#[test]
fn extreme_sizes_of_values() {
    let mut r = Rng(5);
    let c = r.coeffs(6, std());
    let g = Grid::for_degree(GridKind::Equiangular, 6, NC).unwrap();
    let p = r.points(9);
    for e in [-1040, -1000, 1000] {
        let two = |x: f64| x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
        let scaled = RealCoeffs::from_vecs(6, std(), c.cos().iter().map(|x| two(*x)).collect(), c.sin().iter().map(|x| two(*x)).collect()).unwrap();
        let tol = if e == -1040 { 1e-9 } else { 1e-13 };
        for (a, b) in [
            (synthesize(&c, &g, NC).unwrap(), synthesize(&scaled, &g, NC).unwrap()),
            (synthesize_at(&c, &p, NC).unwrap(), synthesize_at(&scaled, &p, NC).unwrap()),
            (gradient_at(&c, &p, NC).unwrap().theta, gradient_at(&scaled, &p, NC).unwrap().theta),
            (c.rotated(&Rotation::new(1.0, 2.0, 3.0).unwrap(), NC).unwrap().cos().to_vec(), scaled.rotated(&Rotation::new(1.0, 2.0, 3.0).unwrap(), NC).unwrap().cos().to_vec()),
        ] {
            assert!(a.iter().zip(&b).all(|(a, b)| (two(*a) - b).abs() <= tol * two(10.0)));
        }
        let v = synthesize(&scaled, &g, NC).unwrap();
        let back = analyze(&g, &v, 6, std(), NC).unwrap();
        assert!(back.cos().iter().zip(scaled.cos()).all(|(a, b)| (a - b).abs() <= tol * two(10.0)));
        assert!(coherence(&c, &scaled, NC).unwrap().iter().all(|x| (x.unwrap() - 1.0).abs() < 1e-8));
        assert!((invariant_distance(&scaled, &RealCoeffs::zeros(6, std()).unwrap(), NC).unwrap() / two(1.0) / inner_product(&c, &c, NC).unwrap().re.sqrt() - 1.0).abs() < 1e-8);
    }
    // answers that can't be represented
    let huge = RealCoeffs::from_vecs(1, std(), vec![1.7e308; 3], vec![0.0; 3]).unwrap();
    assert_eq!(power_spectrum(&huge, PowerNorm::Power, NC), Err(Error::Range));
    assert_eq!(laplacian(&huge, NC), Err(Error::Range));
    assert_eq!(linear_combination(1.0, &huge, 1.0, &huge, NC), Err(Error::Range));
    let g1 = Grid::for_degree(GridKind::GaussLegendre, 1, NC).unwrap();
    assert_eq!(analyze(&g1, &[1.7e308; 6], 1, std(), NC), Err(Error::Range));
    assert_eq!(g1.integral(&[1.7e308; 6]), Err(Error::Range));
    assert!((g1.mean(&[1e307; 6]).unwrap() / 1e307 - 1.0).abs() < 1e-15);
    // the unnormalised convention at degree 200 leaves the range of f64
    let mut c = RealCoeffs::zeros(200, Convention::new(Norm::Unnormalized, false)).unwrap();
    c.set(200, 200, 1.0, 0.0).unwrap();
    assert_eq!(c.convert(std(), NC), Err(Error::Range));
    let mut c = RealCoeffs::zeros(200, std()).unwrap();
    c.set(200, 200, 1.0, 0.0).unwrap();
    assert_eq!(c.convert(Convention::new(Norm::Unnormalized, false), NC), Err(Error::Range));
    assert_eq!(legendre(200, 190, 1.5, Convention::new(Norm::Unnormalized, false), NC), Err(Error::Range));
}

/// c_(l,-m) = (-1)^m conj c_lm holds exactly for real functions, and their imaginary part is exactly 0.
#[test]
fn symmetry_of_real_functions() {
    let mut r = Rng(6);
    for n in [Norm::Orthonormal, Norm::Geodesy4Pi, Norm::Schmidt] {
        for p in [false, true] {
            let c = r.coeffs(9, Convention::new(n, p)).to_complex(NC).unwrap();
            for l in 0..=9usize {
                for m in 0..=l as isize {
                    let (a, b) = (c.get(l, m).unwrap(), c.get(l, -m).unwrap());
                    let s = if m % 2 == 0 { 1.0 } else { -1.0 };
                    assert!(b.re == s * a.re && b.im == -s * a.im);
                }
            }
            let (_, im) = synthesize_at_complex(&c, &r.points(5), NC).unwrap();
            assert!(im.iter().all(|x| *x == 0.0));
        }
    }
}

#[test]
fn coherence_of_a_missing_degree() {
    let mut a = RealCoeffs::zeros(2, std()).unwrap();
    a.set(2, 1, 1.0, 0.0).unwrap();
    assert_eq!(coherence(&a, &a, NC).unwrap(), [None, None, Some(1.0)]);
    let mut b = a.clone();
    b.set(2, 1, 0.0, 3.0).unwrap();
    assert_eq!(coherence(&a, &b, NC).unwrap(), [None, None, Some(0.0)]);
}

#[test]
fn fits() {
    let mut r = Rng(9);
    // degree 5 from 100 points
    let c = r.coeffs(5, std());
    let p = r.points(100);
    let y = synthesize_at(&c, &p, NC).unwrap();
    let f = fit(&p, &y, None, 5, Penalty::None, std(), NC).unwrap();
    assert!(distance(&f.coeffs, &c, NC).unwrap() < 1e-13 && f.rms_residual < 1e-14 && f.condition < 100.0);
    assert_eq!((f.lambda, f.effective_dof, f.search), (0.0, 36.0, None));
    let f = fit(&p, &y, None, 5, Penalty::Gcv, std(), NC).unwrap();
    assert_eq!(f.search, Some(SearchEnd::Lower));
    assert!(distance(&f.coeffs, &c, NC).unwrap() < 1e-10);
    // a constant asks for the largest penalty
    let f = fit(&p, &[2.5; 100], None, 5, Penalty::Gcv, std(), NC).unwrap();
    assert_eq!(f.search, Some(SearchEnd::Upper));
    assert!((f.coeffs.get(0, 0).unwrap().0 - 2.5 * (4.0 * PI).sqrt()).abs() < 1e-13);
    // as many points as coefficients: no cross-validation value without a penalty
    let q = r.points(9);
    assert_eq!(fit(&q, &y[..9], None, 2, Penalty::None, std(), NC).unwrap().gcv, None);
    // fewer points than coefficients: only with a penalty
    let few = |pen| fit(&q, &y[..9], None, 5, pen, std(), NC);
    assert_eq!(few(Penalty::None), Err(Error::Undetermined { condition: f64::INFINITY }));
    assert!(few(Penalty::Fixed(1e-3)).is_ok());
    assert!(few(Penalty::Gcv).is_ok());
    assert!(matches!(few(Penalty::Fixed(1e-300)), Err(Error::Undetermined { .. })));
    // all points on one circle: the values there don't determine degree 5
    let ring = Points::new(&[1.0; 100], p.longitudes(), AngleUnit::Radians).unwrap();
    assert!(matches!(fit(&ring, &y, None, 5, Penalty::None, std(), NC), Err(Error::Undetermined { condition }) if condition > 1e10));
    assert!(fit(&ring, &y, None, 5, Penalty::Fixed(1e-2), std(), NC).is_ok());
    // one point many times
    let one = Points::new(&[1.0; 40], &[1.0; 40], AngleUnit::Radians).unwrap();
    assert!(matches!(fit(&one, &y[..40], None, 1, Penalty::None, std(), NC), Err(Error::Undetermined { .. })));
    // cross-validation has nothing to choose from at one place, however it is written down
    for (n, l) in [(2, 1), (5, 2), (12, 3), (20, 10), (100, 4)] {
        let y: Vec<f64> = (0..n).map(|i| 5.0 + 0.1 * r.next() + f64::from(i % 3)).collect();
        let mean_y = y.iter().sum::<f64>() / f64::from(n);
        let list = |f: &dyn Fn(i32) -> f64| (0..n).map(f).collect::<Vec<f64>>();
        for (q, f) in [
            (list(&|_| 1.0), list(&|_| 0.7)),
            (list(&|_| 2.2), list(&|i| 3.0 - 2.0 * PI * f64::from(i % 2))),
            (list(&|_| 0.0), list(&|i| 0.3 * f64::from(i))),
            (list(&|_| PI), list(&|i| -0.4 * f64::from(i))),
            (list(&|i| 1.0 + 2.2e-16 * f64::from(i % 3)), list(&|_| 0.2)),
        ] {
            let p = Points::new(&q, &f, AngleUnit::Radians).unwrap();
            assert_eq!(fit(&p, &y, None, l, Penalty::Gcv, std(), NC), Err(Error::Undetermined { condition: f64::INFINITY }), "{n} {l} {q:?}");
            for lambda in [1e-3, 1e-14, 1e-20, 1e-26] {
                let s = fit(&p, &y, None, l, Penalty::Fixed(lambda), std(), NC).unwrap();
                let v = synthesize_at(&s.coeffs, &at(2.5, 5.0), NC).unwrap()[0];
                assert!((v - mean_y).abs() < 1e-13 && s.condition > 1e-3 / lambda.sqrt(), "{n} {l} {lambda} {v}");
            }
        }
    }
    // longitudes of many turns
    let far: Vec<f64> = (0..100).map(|_| 1e11 * r.next()).collect();
    let near: Vec<f64> = far.iter().map(|x| x.sin().atan2(x.cos())).collect();
    let on = |f: &[f64]| fit(&Points::new(p.colatitudes(), f, AngleUnit::Radians).unwrap(), &y, None, 5, Penalty::Fixed(1e-6), std(), NC).unwrap();
    assert!(distance(&on(&far).coeffs, &on(&near).coeffs, NC).unwrap() < 1e-12);
    // rows of the matrix whose squares underflow count as nothing (they also kept the singular value iteration from ending)
    for _ in 0..20 {
        let list = |n: usize, f: &mut dyn FnMut(usize) -> f64| (0..n).map(f).collect::<Vec<f64>>();
        let (q, f) = (list(7, &mut |_| 1.5 + 1.4 * r.next()), list(7, &mut |_| 3.0 * r.next()));
        let (v, w) = (list(7, &mut |_| 2.0 * r.next()), list(7, &mut |i| if i < 3 { 1.5 } else { 1e-320 * (i * i) as f64 }));
        let on = |n: usize, lambda| {
            let p = Points::new(&q[..n], &f[..n], AngleUnit::Radians).unwrap();
            fit(&p, &v[..n], Some(&w[..n]), 2, Penalty::Fixed(lambda), std(), NC).unwrap().coeffs
        };
        // the same sum apart from the factors 1/7 and 1/3
        assert!(distance(&on(7, 0.003), &on(3, 0.007), NC).unwrap() < 1e-12);
    }
    // a small cluster: the condition number says how far the points are from determining the rest
    let q: Vec<f64> = (0..30).map(|i| 1.0 + 1e-9 * f64::from(i * 7 % 30)).collect();
    let f: Vec<f64> = (0..30).map(|i| 2.0 + 1e-9 * f64::from(i * 11 % 30)).collect();
    let s = fit(&Points::new(&q, &f, AngleUnit::Radians).unwrap(), &y[..30], None, 5, Penalty::Gcv, std(), NC).unwrap();
    assert!(s.condition > 1e6);
    // degree 0: the weighted mean
    let w = [1.0, 2.0, 5.0];
    let q = r.points(3);
    for pen in [Penalty::None, Penalty::Fixed(3.0), Penalty::Gcv] {
        let f = fit(&q, &[1.0, 4.0, -2.0], Some(&w), 0, pen, std(), NC).unwrap();
        assert!((mean(&f.coeffs).unwrap().re + 1.0 / 8.0).abs() < 1e-15);
        assert!((f.condition - 1.0).abs() < 1e-15 && (f.effective_dof - 1.0).abs() < 1e-15);
    }
    // scaling the values by s and the weights by t: coefficients * s, lambda * t, gcv * s^2 t
    let y: Vec<f64> = y.iter().map(|x| x + r.next()).collect();
    let w: Vec<f64> = y.iter().map(|_| 1.5 + r.next()).collect();
    let f = fit(&p, &y, Some(&w), 5, Penalty::Gcv, std(), NC).unwrap();
    let (s, t) = (2f64.powi(300), 2f64.powi(-601));
    let ys: Vec<f64> = y.iter().map(|x| x * s).collect();
    let wt: Vec<f64> = w.iter().map(|x| x * t).collect();
    let g = fit(&p, &ys, Some(&wt), 5, Penalty::Gcv, std(), NC).unwrap();
    assert!((g.lambda / t / f.lambda - 1.0).abs() < 1e-6 && (g.gcv.unwrap() / s / s / t / f.gcv.unwrap() - 1.0).abs() < 1e-12);
    assert!((g.rms_residual * 2f64.powf(0.5) / f.rms_residual - 1.0).abs() < 1e-6);
    assert!((g.coeffs.get(3, 1).unwrap().0 / s / f.coeffs.get(3, 1).unwrap().0 - 1.0).abs() < 1e-6);
    // errors
    let e = |y: &[f64], w: Option<&[f64]>, l, pen| fit(&p, y, w, l, pen, std(), NC).unwrap_err();
    assert_eq!(e(&y[..99], None, 2, Penalty::None), Error::Length { expected: 100, got: 99 });
    assert_eq!(e(&y, Some(&w[..99]), 2, Penalty::None), Error::Length { expected: 100, got: 99 });
    assert_eq!(e(&y, Some(&[f64::NAN; 100]), 2, Penalty::None), Error::NonFinite { index: 0 });
    assert!(matches!(e(&y, Some(&[0.0; 100]), 2, Penalty::None), Error::Parameter(_)));
    assert!(matches!(e(&y, None, 2, Penalty::Fixed(0.0)), Error::Parameter(_)));
    assert!(matches!(e(&y, None, 2, Penalty::Fixed(f64::NAN)), Error::Parameter(_)));
    assert_eq!(e(&y, None, MAX_DEGREE + 1, Penalty::None), Error::Degree { max: MAX_DEGREE, got: MAX_DEGREE + 1 });
    let none = Points::new(&[], &[], AngleUnit::Radians).unwrap();
    assert!(matches!(fit(&none, &[], None, 0, Penalty::Gcv, std(), NC), Err(Error::Undetermined { .. })));
    assert!(none.is_empty() && synthesize_at(&c, &none, NC).unwrap().is_empty());
}

/// Evenly spread points: all singular values are nearly equal, the hard case for the end of the Jacobi iteration. The coefficients and
/// the residual are right to rounding.
#[test]
fn fits_at_evenly_spread_points() {
    for (l, n) in [(6usize, 150usize), (8, 287), (8, 400), (10, 300)] {
        let q: Vec<f64> = (0..n).map(|i| (1.0 - 2.0 * (i as f64 + 0.5) / n as f64).acos()).collect();
        let f: Vec<f64> = (0..n).map(|i| 2.399963229728653 * i as f64).collect();
        let p = Points::new(&q, &f, AngleUnit::Radians).unwrap();
        let mut c = RealCoeffs::zeros(l, std()).unwrap();
        for a in 0..=l {
            for m in 0..=a {
                let s = if m == 0 { 0.0 } else { ((5 * a + 2 * m + 3) % 7) as f64 / 3.0 - 1.0 };
                c.set(a, m, ((7 * a + 3 * m + 1) % 11) as f64 / 5.0 - 1.0, s).unwrap();
            }
        }
        let y = synthesize_at(&c, &p, NC).unwrap();
        let size = inner_product(&c, &c, NC).unwrap().re.sqrt();
        // (a penalty of 1e-25 changes the coefficients by less than 1e-19)
        for pen in [Penalty::None, Penalty::Fixed(1e-25)] {
            let s = fit(&p, &y, None, l, pen, std(), NC).unwrap();
            let e = distance(&s.coeffs, &c, NC).unwrap() / size;
            assert!(e < 5e-14 && s.rms_residual < 1e-14, "{l} {n} {pen:?}: {e:e}");
            assert!(pen != Penalty::None || (s.condition > 1.0 && s.condition < 1.1), "{l} {n}: {}", s.condition);
        }
        // with noise: `rms_residual` is the residual of the function that is returned, and the fit of the noise alone is the difference
        let noise: Vec<f64> = (0..n).map(|i| ((i * i) % 13) as f64 / 6.0 - 1.0).collect();
        let v: Vec<f64> = y.iter().zip(&noise).map(|(a, b)| a + b).collect();
        let of = |y: &[f64]| fit(&p, y, None, l, Penalty::None, std(), NC).unwrap();
        let (s, d) = (of(&v), of(&noise));
        let r = synthesize_at(&s.coeffs, &p, NC).unwrap().iter().zip(&v).map(|(a, b)| (a - b).powi(2)).sum::<f64>() / n as f64;
        assert!((r.sqrt() / s.rms_residual - 1.0).abs() < 1e-13 && s.rms_residual > 0.3);
        assert!(distance(&linear_combination(1.0, &s.coeffs, -1.0, &d.coeffs, NC).unwrap(), &c, NC).unwrap() / size < 1e-13);
    }
}

/// Every long function stops at whichever check says so.
#[test]
fn cancelling() {
    let mut r = Rng(11);
    let c = r.coeffs(20, std());
    let g = Grid::for_degree(GridKind::GaussLegendre, 20, NC).unwrap();
    let v = synthesize(&c, &g, NC).unwrap();
    let p = r.points(60);
    let y = synthesize_at(&c, &p, NC).unwrap();
    let vc = VectorCoeffs { divergence_part: c.clone(), curl_part: c.clone() };
    let field = vector_on_grid(&vc, &g, NC).unwrap();
    let z = c.to_complex(NC).unwrap();
    let rot = Rotation::new(0.1, 0.2, 0.3).unwrap();
    let calls: Vec<Box<dyn Fn(Cancel) -> Result<(), Error> + '_>> = vec![
        Box::new(|k| synthesize(&c, &g, k).map(drop)),
        Box::new(|k| analyze(&g, &v, 20, std(), k).map(drop)),
        Box::new(|k| synthesize_complex(&z, &g, k).map(drop)),
        Box::new(|k| analyze_complex(&g, &v, &v, 20, std(), k).map(drop)),
        Box::new(|k| synthesize_at(&c, &p, k).map(drop)),
        Box::new(|k| synthesize_at_complex(&z, &p, k).map(drop)),
        Box::new(|k| vector_on_grid(&vc, &g, k).map(drop)),
        Box::new(|k| vector_at(&vc, &p, k).map(drop)),
        Box::new(|k| gradient_on_grid(&c, &g, k).map(drop)),
        Box::new(|k| gradient_at(&c, &p, k).map(drop)),
        Box::new(|k| analyze_vector(&g, &field, 20, std(), k).map(drop)),
        Box::new(|k| c.rotated(&rot, k).map(drop)),
        Box::new(|k| z.rotated(&rot, k).map(drop)),
        Box::new(|k| fit(&p, &y, None, 4, Penalty::Gcv, std(), k).map(drop)),
    ];
    for (i, f) in calls.iter().enumerate() {
        let n = Cell::new(0u32);
        f(&|| {
            n.set(n.get() + 1);
            false
        })
        .unwrap();
        let total = n.get();
        assert!(total >= 5, "call {i}");
        for stop in [0, 1, total / 2, total - 1] {
            let n = Cell::new(0u32);
            let k = || {
                n.set(n.get() + 1);
                n.get() > stop
            };
            assert_eq!(f(&k), Err(Error::Cancelled), "call {i}, check {stop}");
        }
    }
}

/// More entries than addresses are refused before the work, and long work inside an order is interrupted.
#[test]
fn long_lists_of_points() {
    let n = 319377; // n (40 + 1)^2 is the first above 2^29
    let p = Points::new(&vec![1.0; n], &vec![0.0; n], AngleUnit::Radians).unwrap();
    assert_eq!(fit(&p, &vec![0.0; n], None, 40, Penalty::None, std(), &|| true), Err(Error::TooLarge));
    let f = RealCoeffs::zeros(0, std()).unwrap();
    let v = VectorCoeffs { divergence_part: f.clone(), curl_part: f.clone() };
    let checks = |n: usize, vector: bool| {
        let p = Points::new(&vec![1.0; n], &vec![0.0; n], AngleUnit::Radians).unwrap();
        let count = Cell::new(0);
        let more = || {
            count.set(count.get() + 1);
            false
        };
        let len = if vector { vector_at(&v, &p, &more).unwrap().phi.len() } else { synthesize_at(&f, &p, &more).unwrap().len() };
        assert_eq!(len, n);
        count.get()
    };
    for vector in [false, true] {
        assert!(checks(200_000, vector) >= checks(8, vector) + 6, "{vector}");
    }
}

/// Everything that can take long asks, also where the first version had no check: a grid, a transform of one long row, one order of a
/// high degree, conversions and operators.
#[test]
fn cancelling_everywhere() {
    let grid = |kind, n, m| move |k: Cancel| Grid::new(kind, n, m, 0.0, k).map(drop);
    let f = Rng(12).coeffs(60, std());
    let row = Grid::new(GridKind::GaussLegendre, 1, 300_007, 0.0, NC).unwrap();
    let points = [0.3; 5000];
    let calls: Vec<(&str, u32, Box<dyn Fn(Cancel) -> Result<(), Error> + '_>)> = vec![
        ("gauss", 9, Box::new(grid(GridKind::GaussLegendre, 1500, 1))),
        ("fejer", 1, Box::new(grid(GridKind::Equiangular, 1500, 1))),
        ("clenshaw", 1, Box::new(grid(GridKind::ClenshawCurtis, 1500, 1))),
        ("driscoll", 1, Box::new(grid(GridKind::DriscollHealy, 1500, 1))),
        ("long row", 40, Box::new(|k| synthesize(&f.resized(0).unwrap(), &row, k).map(drop))),
        ("legendre", 9, Box::new(|k| legendre(800_000, 3, 1.0, std(), k).map(drop))),
        ("wigner", 3, Box::new(|k| wigner_d(400_000, 3, 5, 1.0, k).map(drop))),
        ("at", 2, Box::new(|k| legendre_at(&[900; 5000], &[5; 5000], &points, 1, k).map(drop))),
        ("table", 4, Box::new(|k| legendre_table(200, 3, &points, 2, k).map(drop))),
        ("convert", 60, Box::new(|k| f.convert(Convention::new(Norm::Schmidt, true), k).map(drop))),
        ("to complex", 60, Box::new(|k| f.to_complex(k).map(drop))),
        ("to real", 60, Box::new(|k| f.to_complex(NC).unwrap().to_real(k).map(drop))),
        ("spectrum", 60, Box::new(|k| cross_spectrum(&f, &f, PowerNorm::Energy, k).map(drop))),
        ("coherence", 60, Box::new(|k| coherence(&f, &f, k).map(drop))),
        ("smooth", 60, Box::new(|k| gaussian_smooth(&f, GaussianWidth::Sigma(0.1), k).map(drop))),
        ("sum", 60, Box::new(|k| linear_combination(1.0, &f, 2.0, &f, k).map(drop))),
    ];
    for (name, least, f) in &calls {
        let n = Cell::new(0u32);
        f(&|| {
            n.set(n.get() + 1);
            false
        })
        .unwrap();
        let total = n.get();
        assert!(total >= *least, "{name}: {total} checks");
        for stop in [0, total / 2, total - 1] {
            let n = Cell::new(0u32);
            let k = || {
                n.set(n.get() + 1);
                n.get() > stop
            };
            assert_eq!(f(&k), Err(Error::Cancelled), "{name}, check {stop}");
        }
    }
}

/// Many arguments at once give what `legendre` gives, to the last bit; the second derivative solves Legendre's equation; and the table
/// is the same again.
#[test]
fn many_arguments() {
    let plain = Convention::new(Norm::Orthonormal, false);
    let mut r = Rng(13);
    let mut theta: Vec<f64> = (0..21).map(|_| (r.next()).acos()).collect();
    theta.extend([0.0, PI, PI / 2.0, 1e-300, 1e-9, PI - 1e-9, 0.01, 0.02]);
    let bits = |a: f64, b: f64| a == b || (a.is_nan() && b.is_nan());
    for (lmax, mmax) in [(0usize, 0usize), (0, 2), (1, 1), (7, 9), (40, 40), (700, 4)] {
        let n = theta.len();
        let table = legendre_table(lmax, mmax, &theta, 2, NC).unwrap();
        assert_eq!(table.len(), 3 * (lmax + 1) * (mmax + 1) * n);
        let (mut l, mut m, mut q, mut want) = (vec![], vec![], vec![], vec![]);
        // (the elements in another order than the function takes them)
        for i in 0..n {
            for a in (0..=lmax).rev().filter(|a| lmax < 100 || a % 97 == 0) {
                for b in 0..=mmax {
                    (l.push(a as u32), m.push(b as u32), q.push(theta[i]));
                    want.push([0, 1, 2].map(|d| table[((d * (lmax + 1) + a) * (mmax + 1) + b) * n + i]));
                }
            }
        }
        for diff in 0..=2 {
            let got = legendre_at(&l, &m, &q, diff, NC).unwrap();
            let few = legendre_table(lmax, mmax, &theta, diff, NC).unwrap();
            assert!(few.iter().zip(&table).all(|(a, b)| bits(*a, *b)));
            for (i, w) in want.iter().enumerate() {
                for d in 0..=diff {
                    assert!(bits(got[d * q.len() + i], w[d]), "l {} m {} q {} d {d}: {:e} {:e}", l[i], m[i], q[i], got[d * q.len() + i], w[d]);
                }
            }
        }
        for b in 0..=mmax.min(lmax) {
            for (i, &t) in theta.iter().enumerate() {
                let one = legendre(lmax, b, t, plain, NC).unwrap();
                for a in b..=lmax {
                    let x = [0, 1, 2].map(|d| table[((d * (lmax + 1) + a) * (mmax + 1) + b) * n + i]);
                    assert!(bits(x[0], one.value[a - b]) && bits(x[1], one.d_theta[a - b]), "l {a} m {b} q {t}");
                    // sin^2 y'' + sin cos y' + (l(l+1) sin^2 - m^2) y = 0
                    let ((s, c), size) = (t.sin_cos(), (a * (a + 1)) as f64);
                    let e = s * s * x[2] + s * c * x[1] + (size * s * s - (b * b) as f64) * x[0];
                    assert!(e.abs() <= 1e-15 * (a + 4) as f64 * (size + 1.0) * (a as f64 + 1.0).sqrt() * s, "l {a} m {b} q {t}: {e:e}");
                }
            }
        }
    }
    // the recursion starts at 1e-392 and ends at an ordinary value (mpmath, 40 digits)
    let x = legendre_at(&[3000], &[1800], &[0.65], 2, NC).unwrap();
    for (d, w) in [0.66612527209364847, -384.10525108314442, -103808.462695256].into_iter().enumerate() {
        assert!((x[d] - w).abs() < 2e-11 * 3000f64.powi(d as i32), "{d}: {:e}", x[d]);
    }
    // the second derivative at the poles, where the equation says nothing: -l(l+1)/2 N for m = 0, (l-1) l (l+1) (l+2)/4 N' for m = 2
    let x = legendre_at(&[5, 5, 5, 2], &[0, 2, 3, 2], &[0.0; 4], 2, NC).unwrap();
    let near = |a: f64, b: f64| assert!((a - b).abs() <= 1e-14 * b.abs(), "{a} {b}");
    near(x[8], -15.0 * (11.0 / (4.0 * PI)).sqrt());
    // p_l2 = N (l-1) l (l+1) (l+2)/8 sin^2 q + ..., N^2 = (2l+1)/(4 pi)/((l-1) l (l+1) (l+2))
    near(x[9], (11.0 / (4.0 * PI) * 840.0).sqrt() / 4.0);
    near(x[11], (5.0 / (4.0 * PI) * 24.0).sqrt() / 4.0);
    assert_eq!(x[10], 0.0);
    // values below the range of the lanes, and below that of f64
    let x = legendre_at(&[300, 900, 3], &[236, 850, 5], &[0.05, 0.05, 1.0], 1, NC).unwrap();
    let one = |l, m| legendre(l, m, 0.05, plain, NC).unwrap();
    assert!(x[0] == one(300, 236).value[64] && x[0].abs() < 1e-200 && x[0] != 0.0 && x[3] == one(300, 236).d_theta[64], "{:e}", x[0]);
    assert_eq!((x[1], x[2], x[5]), (0.0, 0.0, 0.0));
    // arguments
    assert_eq!(legendre_at(&[1], &[1, 2], &[1.0], 0, NC), Err(Error::Length { expected: 1, got: 2 }));
    assert_eq!(legendre_at(&[1], &[1], &[-0.1], 0, NC), Err(Error::Colatitude { index: 0 }));
    assert_eq!(legendre_table(1, 1, &[1.0, f64::NAN], 0, NC), Err(Error::Colatitude { index: 1 }));
    assert!(matches!(legendre_table(1, 1, &[1.0], 3, NC), Err(Error::Parameter(_))));
    assert_eq!(legendre_at(&[u32::MAX], &[0], &[1.0], 0, NC), Err(Error::Degree { max: MAX_SINGLE_DEGREE, got: u32::MAX as usize }));
    assert_eq!((legendre_at(&[], &[], &[], 2, NC), legendre_table(3, 2, &[], 0, NC)), (Ok(vec![]), Ok(vec![])));
}
