//! Fixed numbers, tests/values.txt: every family, every public function and every output, each at least once with the options that change it.
//! The numbers are not the pack's: tools/make_test_values.py computes them from exact explicit sums, or at 800 digits.  The doubles must be equal.
use spf_orthopoly::{eval, eval_complex, Error, Evaluator, Family, Poly, DEGREE_MAX};
use Family::*;

fn family(s: &str, p: f64, q: f64) -> Family {
    match s {
        "legendre" => Legendre,
        "sh_legendre" => ShLegendre,
        "chebyt" => ChebyshevT,
        "chebyu" => ChebyshevU,
        "chebyc" => ChebyshevC,
        "chebys" => ChebyshevS,
        "sh_chebyt" => ShChebyshevT,
        "sh_chebyu" => ShChebyshevU,
        "jacobi" => Jacobi { a: p, b: q },
        "sh_jacobi" => ShJacobi { p, q },
        "gegenbauer" => Gegenbauer { l: p },
        "laguerre" => Laguerre,
        "genlaguerre" => GenLaguerre { a: p },
        "hermite" => Hermite,
        "hermitenorm" => HermiteNorm,
        _ => panic!("{s}"),
    }
}

/// The lines of one kind: family, the numbers before the equals sign, the numbers after it.
fn lines(kind: &str) -> Vec<(Family, Vec<f64>, Vec<f64>)> {
    let num = |s: &str| s.split_whitespace().map(|t| t.parse().unwrap()).collect::<Vec<f64>>();
    let all = include_str!("values.txt").lines().filter_map(|l| l.strip_prefix(kind));
    all.map(|l| {
        let (key, value) = l.split_once(" = ").unwrap();
        let (name, key) = key.trim_start().split_once(' ').unwrap();
        let key = num(key);
        (family(name, key[0], key[1]), key[2..].to_vec(), num(value))
    })
    .collect()
}

#[test]
fn values() {
    let all = lines("v ");
    assert!(all.len() > 1500);
    for (f, k, v) in all {
        assert_eq!(eval(&f, k[0], k[1]), Ok(v[0]), "{f:?} {k:?}");
        // (at most of the other degrees both do the same)
        if k[0] == k[0].floor() || k[0] < 5.0 {
            assert_eq!(Evaluator::of_degree(&f, k[0]).unwrap().eval(k[1]), Ok(v[0]), "{f:?} {k:?}");
        }
    }
}

#[test]
fn derivatives() {
    let all = lines("d ");
    assert!(all.len() > 200);
    for (f, k, v) in all {
        let (n, order) = (k[0] as u64, k[1] as u64);
        assert_eq!(Evaluator::new(&f, n, order).unwrap().eval(k[2]), Ok(v[0]), "{f:?} {k:?}");
        if let Ok(p) = Poly::new(f, n, false) {
            assert_eq!(p.derivative(order).unwrap().eval(k[2]), Ok(v[0]), "{f:?} {k:?}");
        }
    }
    // L_5^(1/2)'' monic: 20 x^3 - 330 x^2 + 1485 x - 3465/2
    let p = Poly::new(GenLaguerre { a: 0.5 }, 5, true).unwrap();
    assert_eq!(p.derivative(2).unwrap().eval(2.0), Ok(20.0 * 8.0 - 330.0 * 4.0 + 1485.0 * 2.0 - 1732.5));
}

#[test]
fn complex() {
    let all = lines("c ");
    assert!(all.len() > 300);
    for (f, k, v) in all {
        let (x, v) = ((k[1], k[2]), Ok((v[0], v[1])));
        assert_eq!(eval_complex(&f, k[0], x), v, "{f:?} {k:?}");
        assert_eq!(Evaluator::of_degree(&f, k[0]).unwrap().eval_complex(x), v, "{f:?} {k:?}");
        if let Ok(p) = Poly::new(f, k[0] as u64, false) {
            assert_eq!(p.eval_complex(x), v, "{f:?} {k:?}");
        }
    }
    // monic P_2 at i: -1 - 1/3
    assert_eq!(Poly::new(Legendre, 2, true).unwrap().eval_complex((0.0, 1.0)), Ok((-4.0 / 3.0, 0.0)));
}

#[test]
fn objects() {
    let all = lines("o ");
    assert!(all.len() > 80);
    for (f, k, v) in all {
        let n = k[0] as usize;
        let what = format!("{f:?} {n}");
        let (p, m) = (Poly::new(f, n as u64, false).unwrap(), Poly::new(f, n as u64, true).unwrap());
        assert_eq!((p.degree(), m.degree()), (n as u64, n as u64));
        assert_eq!((p.leading(), p.norm(), p.normcoef(), m.normcoef()), (Ok(v[0]), Ok(v[1]), Ok(v[2]), Ok(v[3])), "{what}");
        assert_eq!(m.coeffs().unwrap(), v[4..n + 5], "monic {what}");
        assert_eq!(p.coeffs().unwrap(), v[n + 5..], "{what}");
        // (and the values are those of the coefficients)
        for (p, c) in [(&p, &v[n + 5..]), (&m, &v[4..n + 5])] {
            let (x, s) = (0.375, c.iter().map(|c| c.abs()).sum::<f64>());
            assert!((p.eval(x).unwrap() - c.iter().fold(0.0, |r, c| r * x + c)).abs() <= 1e-15 * s, "{what}");
        }
        if !matches!(f, Gegenbauer { l: 0.0 }) {
            assert_eq!((m.leading(), m.norm()), (p.leading(), p.norm()), "{what}");
        }
    }
}

#[test]
fn weights_and_limits() {
    let inf = f64::INFINITY;
    for (f, k, v) in lines("w ") {
        assert_eq!(Poly::new(f, 3, false).unwrap().weight(k[0]), Ok(v[0]), "{f:?} {k:?}");
    }
    let j = Jacobi { a: 0.5, b: -0.5 };
    let s = ShJacobi { p: 1.0, q: 0.5 };
    // family, interval, the weight at its ends (DLMF Table 18.3.1)
    for (f, l, r, wl, wr) in [
        (Legendre, -1.0, 1.0, 1.0, 1.0),
        (ShLegendre, 0.0, 1.0, 1.0, 1.0),
        (ChebyshevT, -1.0, 1.0, inf, inf),
        (ChebyshevU, -1.0, 1.0, 0.0, 0.0),
        (ChebyshevC, -2.0, 2.0, inf, inf),
        (ChebyshevS, -2.0, 2.0, 0.0, 0.0),
        (ShChebyshevT, 0.0, 1.0, inf, inf),
        (ShChebyshevU, 0.0, 1.0, 0.0, 0.0),
        (j, -1.0, 1.0, inf, 0.0),
        (s, 0.0, 1.0, inf, 0.0),
        (Gegenbauer { l: 0.25 }, -1.0, 1.0, inf, inf),
        (Laguerre, 0.0, inf, 1.0, 0.0),
        (GenLaguerre { a: -0.5 }, 0.0, inf, inf, 0.0),
        (Hermite, -inf, inf, 0.0, 0.0),
        (HermiteNorm, -inf, inf, 0.0, 0.0),
    ] {
        let p = Poly::new(f, 2, false).unwrap();
        assert_eq!((f.limits(), p.limits()), ((l, r), (l, r)));
        assert_eq!((p.weight(l), p.weight(r)), (Ok(wl), Ok(wr)), "{f:?}");
        assert!(p.weight(f64::NAN).unwrap().is_nan());
        if l.is_finite() {
            assert!(p.weight(l - 0.5).unwrap().is_nan());
        }
        if r.is_finite() {
            assert!(p.weight(r + 0.5).unwrap().is_nan());
        }
    }
    let far = Poly::new(GenLaguerre { a: 1e7 }, 2, false).unwrap();
    // x^a e^-x where e^-x is out of the ball crate's range: refused only if x^a could make up for it
    assert_eq!(far.weight(6e11), Ok(0.0));
    assert!(matches!(Poly::new(GenLaguerre { a: 1e9 }, 2, false).unwrap().weight(6e11), Err(Error::NotCovered(_))));
}

#[test]
fn sizes_and_errors() {
    assert_eq!(DEGREE_MAX, 1 << 53);
    // refused before any memory is taken or any loop is run
    let refused = |r: Result<f64, Error>| assert!(matches!(r, Err(Error::NotCovered(_))), "{r:?}");
    refused(eval(&Legendre, 9007199254740994.0, 0.3));
    refused(eval(&ChebyshevT, 9007199254740994.0, 0.3));
    refused(eval(&Jacobi { a: 0.5, b: 0.5 }, -9007199254740994.0, 0.3));
    // a series of more than 2^53 terms; e^x and y^b beyond the ball crate's exp
    refused(eval(&Jacobi { a: 0.5, b: 1e300 }, 0.5, 0.3));
    refused(eval(&GenLaguerre { a: 2500.0 }, 0.5, 1e300));
    refused(eval(&GenLaguerre { a: 1.0 }, -3.0, 1e12));
    refused(eval(&Jacobi { a: 0.0, b: 1e9 }, -3.0, 0.3));
    assert!(matches!(Evaluator::new(&Legendre, u64::MAX, 0), Err(Error::NotCovered(_))));
    assert!(matches!(Poly::new(Legendre, (1 << 53) + 1, false), Err(Error::NotCovered(_))));
    assert_eq!(Poly::new(ChebyshevT, 500, false).unwrap().coeffs().unwrap()[0], 2f64.powi(499));
    // exact integers over powers of two and factorials: 2^-600 C(1200, 600), ..., and C(1000, 2)/2
    let c = Poly::new(Legendre, 600, false).unwrap().coeffs().unwrap();
    assert_eq!((c[0], c[100], c[598]), (9.555564731452e178, 2.713380478750997e220, -5870.555619696836));
    assert_eq!(Poly::new(Laguerre, 1000, false).unwrap().coeffs().unwrap()[998], 249750.0);
    // the parameters of an orthogonal family
    for f in [Jacobi { a: 0.0, b: -1.0 }, ShJacobi { p: 0.5, q: 0.0 }, ShJacobi { p: 0.5, q: 1.5 }, Gegenbauer { l: -0.5 }, GenLaguerre { a: -1.0 }, GenLaguerre { a: f64::NAN }, Jacobi { a: 0.0, b: f64::INFINITY }] {
        assert!(matches!(Poly::new(f, 2, false), Err(Error::Parameter)), "{f:?}");
    }
    let e = Evaluator::of_degree(&Legendre, 2.5).unwrap();
    assert_eq!(e.eval_complex((0.3, 0.4)), Err(Error::Degree));
    assert_eq!(e.eval(-1.5), Err(Error::ComplexValue));
    assert_eq!(Evaluator::of_degree(&Hermite, -1.0).unwrap().eval(0.5), Err(Error::Degree));
    assert!(e.eval(f64::NAN).unwrap().is_nan());
    assert!(Evaluator::new(&GenLaguerre { a: f64::NAN }, 2, 0).unwrap().eval(1.0).unwrap().is_nan());
    let text = [Error::Degree, Error::Undefined, Error::ComplexValue, Error::Parameter, Error::NotCovered("x")].map(|e| e.to_string());
    assert_eq!(text, ["the degree must be a nonnegative integer", "the function is infinite or undefined for these parameters", "the value is complex", "the parameters are not those of an orthogonal family", "not covered: x"]);
}

#[test]
fn norms_of_larger_degree() {
    // closed forms, DLMF Table 18.3.1: 2/(2n+1), 1/(2n+1), pi/8, (n+a)!/n!, and the monic Hermite constant sqrt(sqrt(pi) n!/2^n) at 60 digits (mpmath)
    let n = |f, n| Poly::new(f, n, false).unwrap().norm().unwrap();
    assert_eq!((n(Legendre, 100), n(ShLegendre, 100), n(ShChebyshevU, 100)), (2.0 / 201.0, 1.0 / 201.0, std::f64::consts::PI / 8.0));
    assert_eq!(n(GenLaguerre { a: 3.0 }, 100), 103.0 * 102.0 * 101.0);
    assert_eq!(n(ShChebyshevT, 0), std::f64::consts::PI);
    assert_eq!(Poly::new(Hermite, 200, true).unwrap().normcoef(), Ok(HERMITE_200));
}
const HERMITE_200: f64 = 2.949390124748976e+157;
