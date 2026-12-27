//! More than 64 dimensions, and more rows than are sorted in one piece. The numbers are logarithms and constants
//! computed with mpmath (60 digits) from the definitions in SPEC.md, never with this crate.
use kde_meanshift::*;

const DENSITY: &[(&str, usize, f64, f64)] = &[
    ("gaussian", 65, 1.875, -103.02857421261535465),
    ("tophat", 65, 4.5, -51.666326577613266986),
    ("epanechnikov", 65, 4.5, -50.361424938034957235),
    ("exponential", 65, 1.875, -206.32999767320927473),
    ("linear", 65, 4.5, -50.278006760852165993),
    ("cosine", 65, 4.5, -50.302664342000510871),
    ("gaussian", 300, 3.75, -674.94087317830292754),
    ("tophat", 300, 9.375, -238.10334858492869597),
    ("epanechnikov", 300, 9.375, -235.67178332935219382),
    ("exponential", 300, 3.75, -1380.4866281926925319),
    ("linear", 300, 9.375, -235.55903165168898731),
    ("cosine", 300, 9.375, -235.58922912265803433),
    ("gaussian", 5000, 15.125, -18179.21970131417716),
    ("tophat", 5000, 37.625, -3935.2223079560031695),
    ("epanechnikov", 5000, 37.625, -3930.4349045876554196),
    ("exponential", 5000, 15.125, -36972.154593963547893),
    ("linear", 5000, 37.625, -3930.2728042956564217),
    ("cosine", 5000, 37.625, -3930.3143823412396845),
];
const CONSTANT: &[(&str, usize, f64)] = &[
    ("gaussian", 65, 1.1459199446675681905e-26),
    ("tophat", 65, 1.0481244752755285389e+20),
    ("epanechnikov", 65, 3.5112169921730206054e+21),
    ("exponential", 65, 1.2708158081789990992e-71),
    ("linear", 65, 6.9176215368184883568e+21),
    ("cosine", 65, 4.4062797464685562005e+21),
    ("gaussian", 120, 1.2859020791209358738e-48),
    ("tophat", 120, 1.2336230848075204514e+52),
    ("epanechnikov", 120, 7.5251008173258747538e+53),
    ("exponential", 120, 1.844117718115262498e-147),
    ("linear", 120, 1.4926839326170997462e+54),
    ("cosine", 120, 9.5042835721364909906e+53),
    ("gaussian", 170, 1.4279440447497342756e-68),
    ("tophat", 170, 1.5561939368589548313e+86),
    ("epanechnikov", 170, 1.3383267856987011549e+88),
    ("exponential", 170, 2.1442811316696393911e-221),
    ("linear", 170, 2.6610916320288127615e+88),
    ("cosine", 170, 1.6942440262750417907e+88),
];
const FAR: &[(usize, f64, f64, f64)] = &[
    (20000, 3.493342372029834e-27, 3.8267648364986885e-26, 8.7081386834872166398e-11),
    (2097152, 3.493342372029834e-27, 3.8267648364986885e-26, 9.1311452281762916753e-9),
];
const RADIUS: &[(usize, f64, f64)] = &[
    (65, 1.0, 0.12280521052650915189),
    (100, 0.875, 0.096813291111667194923),
    (101, 1.125, 0.099466727438321364159),
    (1000, 1.0, 0.031601238612465524121),
    (1000, 0.25, 0.012583309157589858895),
    (4001, 1.03125, 0.015809401774918203566),
    (1000, 3.0, 0.03162277660168379332),
];

/// The 40 points and the query of DENSITY: small eighths, so that every distance is exact.
fn eighths(d: usize) -> (Vec<f64>, Vec<f64>) {
    let x = (0..40).flat_map(|i| (0..d).map(move |j| ((i * 7 + j * 3 + i * j) % 11) as f64 / 8.0)).collect();
    (x, (0..d).map(|j| ((j * 5) % 7) as f64 / 8.0).collect())
}

#[test]
fn densities_and_constants() {
    for &(k, d, c) in CONSTANT {
        let got = norm_const(Kernel::from_name(k).unwrap(), d);
        assert!((got / c - 1.0).abs() <= (4 * d + 40) as f64 * fmath::U, "{k} {d} {got:e}");
    }
    for &(k, d, h, ln_f) in DENSITY {
        let (x, q) = eighths(d);
        let r = Kde::new(&x, d, None, Kernel::from_name(k).unwrap(), h, &never).unwrap().eval(&q, 0.0, 0.0, &never).unwrap();
        assert!(r.log_lo <= ln_f && ln_f <= r.log_hi, "{k} {d} {r:?}");
        assert!((r.log_density - ln_f).abs() <= 1e-13 * ln_f.abs() && r.log_hi - r.log_lo < 1e-8, "{k} {d} {r:?}");
        if ln_f > -700.0 {
            assert!(r.lo <= ln_f.exp() * (1.0 + 1e-13) && ln_f.exp() * (1.0 - 1e-13) <= r.hi && r.hi < 1.0001 * r.lo);
        }
    }
}

/// A density near 1 whose exponent is far beyond 2^20: h^-d makes up for it.
#[test]
fn large_exponents() {
    for &(d, h, c, ln_f) in FAR {
        let r = Kde::new(&vec![0.0; d], d, None, Kernel::Gaussian, h, &never).unwrap().eval(&vec![c; d], 0.0, 0.0, &never).unwrap();
        assert!(r.log_lo <= ln_f && ln_f <= r.log_hi, "{d} {r:?}");
        assert!(0.8 < r.lo && r.lo <= ln_f.exp() && ln_f.exp() <= r.hi && r.hi < 1.2, "{d} {r:?}");
    }
}

/// A tophat sample is h P(d/2, |z|^2/2)^(1/d) / |z| times the normals z, here all equal.
#[test]
fn tophat_samples() {
    for &(d, z, want) in RADIUS {
        let k = Kde::new(&vec![0.0; d], d, None, Kernel::Tophat, 1.0, &never).unwrap();
        for x in k.sample(&[0.5], &vec![z; d], &never).unwrap() {
            assert!((x / want - 1.0).abs() < 1e-14, "{d} {z}: {x} is not {want}");
        }
    }
}

#[test]
fn mean_shift_in_784_dimensions() {
    let d = 784;
    let x: Vec<f64> = (0..30).flat_map(|i| (0..d).map(move |j| (i % 3 * 4) as f64 + if j == i { 0.5 } else { 0.0 })).collect();
    let r = mean_shift(&x, d, 10.0, &FlatOptions::default(), &never).unwrap();
    assert_eq!((r.counts.clone(), r.modes.len()), (vec![10; 3], 3 * d));
    assert_eq!(r.labels, (0..30).map(|i| 2 - i % 3).collect::<Vec<i64>>());
    // the mean of ten points of which one has 1/2 more
    assert_eq!((r.modes[2], r.modes[0]), (8.05, 8.0));
    let g = mean_shift_gauss(&x, d, 10.0, &GaussOptions::default(), &never).unwrap();
    assert_eq!(g.labels.iter().max(), Some(&2));
    assert!(g.log_density.iter().all(|l| l.is_finite()));
}

/// 200000 rows are sorted in pieces: the bins come in the order of their first points, with the right counts.
#[test]
fn sorting_in_pieces() {
    let n = 200000u64;
    let x: Vec<f64> = (0..n).map(|i| (i * 48271 % 65537) as f64).collect();
    let mut first: Vec<f64> = x[..65537].to_vec();
    assert_eq!(bin_seeds(&x, 1, 1.0, 1, &never).unwrap(), first);
    // the first n - 3 * 65537 of them come a fourth time
    first.truncate(n as usize - 3 * 65537);
    assert_eq!(bin_seeds(&x, 1, 1.0, 4, &never).unwrap(), first);
    // as seeds of mean shift each is thinned out as before
    let r = mean_shift(&x, 1, 0.25, &FlatOptions::default(), &never).unwrap();
    assert_eq!((r.counts.len(), r.counts[0], r.counts[65536]), (65537, 4, 3));
    assert!(r.modes[..3389].windows(2).all(|w| w[0] > w[1]));
}
