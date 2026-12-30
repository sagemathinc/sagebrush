//! Worked values, special values, conventions and errors.
use spf_orthopoly::{eval, eval_complex, Error, Evaluator, Family, Poly};
use Family::*;

fn v(f: Family, n: f64, x: f64) -> f64 {
    eval(&f, n, x).unwrap()
}
fn near(a: f64, want: f64, relative: f64) {
    assert!((a - want).abs() <= relative * want.abs(), "{a:e} {want:e}");
}

/// Examples of our own: exact fractions, and values of the definitions by mpmath at 40 to 80 digits.
#[test]
fn worked_values() {
    // (35 x^4 - 30 x^2 + 3)/8 and (231 x^6 - 315 x^4 + 105 x^2 - 5)/16
    near(v(Legendre, 4.0, 2.5), 147.8359375, 1e-14);
    near(v(Legendre, 6.0, -0.4), 0.292636, 1e-14);
    assert_eq!(v(Legendre, 2.0, -3.5), 17.875);
    // T_n(cos t) = cos(n t) and U_(n-1)(cos t) = sin(n t)/sin(t): (3 + 4i)^n and (-5 + 12i)^n in whole numbers
    near(v(ChebyshevT, 7.0, 0.6), 76443.0 / 78125.0, 1e-14);
    near(v(ChebyshevU, 6.0, 0.6), 4031.0 / 15625.0, 1e-14);
    near(v(ChebyshevT, 9.0, -5.0 / 13.0), 0.4000096945453419, 1e-14);
    near(v(ChebyshevU, 8.0, -5.0 / 13.0), -0.9928868168739718, 1e-14);
    near(v(ChebyshevT, 400.0, 0.6), 0.9779987842289132, 1e-12);
    near(v(ChebyshevU, 399.0, 0.6), 0.26076323686070957, 1e-12);
    // mpmath
    near(v(Gegenbauer { l: 0.25 }, 4.0, -0.625), -0.16060829162597656, 1e-14);
    near(v(Gegenbauer { l: 0.25 }, 7.0, 0.875), -0.12468923418782651, 1e-14);
    near(v(Gegenbauer { l: 3.0 }, 240.0, 0.375), 6153.885892475552, 1e-14);
    near(v(Jacobi { a: 0.25, b: 0.75 }, 4.0, -0.375), -0.387115478515625, 1e-14);
    // (to the last bit)
    assert_eq!(v(Jacobi { a: -0.5, b: 0.5 }, 200.0, 0.375), 0.030341992593548812606740606067);
    near(v(GenLaguerre { a: 1.5 }, -1.25, 0.75), -0.2064878735377722, 1e-14);
    // a parameter below -1: ((x + 1)/2)^k sums of whole numbers, exactly 273/2
    near(v(Jacobi { a: 1.5, b: -2.5 }, 3.0, 4.0), 136.5, 1e-14);
    // 64 x^6 - 480 x^4 + 720 x^2 - 120 and (x^4 - 16 x^3 + 72 x^2 - 96 x + 24)/24
    near(v(Hermite, 6.0, 0.75), 144.515625, 1e-14);
    near(v(Laguerre, 4.0, 1.75), 0.00537109375, 1e-13);
}

#[test]
fn special_values() {
    for n in 0..60u32 {
        let (m, s) = (n as f64, if n % 2 == 0 { 1.0 } else { -1.0 });
        assert_eq!(v(Legendre, m, 1.0), 1.0);
        assert_eq!(v(Legendre, m, -1.0), s);
        assert_eq!(v(ChebyshevU, m, -1.0), s * (m + 1.0));
        assert_eq!(v(ChebyshevT, m, 0.5), [1.0, 0.5, -0.5, -1.0, -0.5, 0.5][n as usize % 6]);
        assert_eq!(v(ChebyshevC, m, 2.0), 2.0);
        assert_eq!(v(ShLegendre, m, 0.0), s);
        assert_eq!(v(Laguerre, m, 0.0), 1.0);
        assert_eq!(v(GenLaguerre { a: 1.0 }, m, 0.0), m + 1.0);
        // the zero of T_n(x) for odd n, exactly
        assert_eq!(v(ChebyshevT, 2.0 * m + 1.0, 0.0), 0.0);
        assert_eq!(v(HermiteNorm, 2.0, 1.0), 0.0);
    }
    // real degrees: T_(1/2)(x) = sqrt((1+x)/2)
    assert_eq!(v(ChebyshevT, 0.5, 0.125), 0.75);
    assert_eq!(v(ChebyshevT, 0.75, -0.5), 0.0);
    assert_eq!(v(ChebyshevU, 0.5, 1.0), 1.5);
    assert_eq!(v(ChebyshevT, 0.5, -1.0), 0.0);
}

#[test]
fn negative_degrees() {
    for m in 1..30 {
        let n = -(m as f64);
        for x in [-0.7, 0.3, 1.3, -2.1] {
            assert_eq!(v(Legendre, n, x), v(Legendre, m as f64 - 1.0, x));
            assert_eq!(v(Jacobi { a: 0.0, b: 0.0 }, n, x), v(Legendre, m as f64 - 1.0, x));
            assert_eq!(v(Gegenbauer { l: 0.5 }, n, x), v(Legendre, m as f64 - 1.0, x));
            assert_eq!(v(ChebyshevT, n, x), v(ChebyshevT, m as f64, x));
            assert_eq!(v(Gegenbauer { l: 1.0 }, n, x), v(ChebyshevU, n, x));
            assert_eq!(v(Gegenbauer { l: 0.7 }, n, x), 0.0);
            assert_eq!(v(Jacobi { a: 0.7, b: 0.2 }, n, x), 0.0);
        }
        // the limit in the degree
        for (f, x) in [(GenLaguerre { a: 2.0 }, 1.25), (GenLaguerre { a: 2.0 }, -3.0), (Jacobi { a: 1.0, b: 0.5 }, 0.3), (Jacobi { a: 0.0, b: -1.5 }, 0.3), (Jacobi { a: -2.0, b: 0.5 }, 0.3), (Gegenbauer { l: 2.0 }, 0.3)] {
            let (a, b) = (v(f, n, x), v(f, n + 1e-9 * m as f64, x));
            assert!((a - b).abs() <= 1e-5 * (1.0 + a.abs()), "{f:?} {n} {x}: {a} {b}");
        }
    }
}

#[test]
fn limits_and_errors() {
    let inf = f64::INFINITY;
    assert_eq!(v(Legendre, 3.0, -inf), -inf);
    assert_eq!(v(Legendre, 0.0, -inf), 1.0);
    assert_eq!(v(Laguerre, 3.0, inf), -inf);
    assert_eq!(v(Laguerre, 2.0, 1e200), inf);
    assert_eq!(v(Gegenbauer { l: -0.25 }, 3.0, inf), -inf);
    // a degree that drops: P_1^(-1,-1) = 0, P_1^(-3,1) = -2, C_n^0 = 0, C_0^0 = 1
    assert_eq!(v(Jacobi { a: -1.0, b: -1.0 }, 1.0, inf), 0.0);
    assert_eq!(v(Jacobi { a: -3.0, b: 1.0 }, 1.0, inf), -2.0);
    assert_eq!((v(Gegenbauer { l: 0.0 }, 3.0, 0.4), v(Gegenbauer { l: 0.0 }, 0.0, 0.4)), (0.0, 1.0));
    for f in [Legendre, ChebyshevT, Hermite, Jacobi { a: f64::NAN, b: 0.0 }, Jacobi { a: inf, b: 0.0 }] {
        assert!(v(f, 2.0, if matches!(f, Jacobi { .. }) { 0.5 } else { f64::NAN }).is_nan());
    }
    assert!(v(Legendre, inf, 0.5).is_nan());
    assert_eq!(eval(&Hermite, -1.0, 0.5), Err(Error::Degree));
    assert_eq!(eval(&HermiteNorm, 1.5, 0.5), Err(Error::Degree));
    assert_eq!(eval(&Legendre, 1.5, -1.5), Err(Error::ComplexValue));
    assert_eq!(eval(&ChebyshevU, 1.5, -1.5), Err(Error::ComplexValue));
    assert_eq!(eval(&GenLaguerre { a: 0.5 }, -2.5, 0.3), Err(Error::Undefined));
    assert_eq!(eval(&ShJacobi { p: -3.0, q: 1.0 }, 2.0, 0.3), Err(Error::Undefined));
    assert_eq!(eval_complex(&Legendre, 1.5, (0.0, 1.0)), Err(Error::Degree));
    assert!(matches!(Poly::new(Jacobi { a: -1.0, b: 0.0 }, 2, false), Err(Error::Parameter)));
    // P_(5/2) goes to minus infinity at -1 (SciPy: plus): P_v(x) ~ sin(v pi)/pi log((1+x)/2)
    assert_eq!(v(Legendre, 2.5, -1.0), -inf);
    assert!(v(Legendre, 2.5, -1.0 + 1e-15) < -5.0);
    assert_eq!(v(Legendre, 1.5, -1.0), inf);
}

#[test]
fn chebyshev_of_large_degree() {
    // T_m(T_n(x)) = T_mn(x) at x where the inner value is exact: cos(pi/3) and its relatives
    assert_eq!(v(ChebyshevT, 9007199254740991.0, 0.5), [1.0, 0.5, -0.5, -1.0, -0.5, 0.5][(9007199254740991u64 % 6) as usize]);
    assert_eq!(v(ChebyshevU, 9007199254740991.0, 1.0), 9007199254740992.0);
    assert_eq!(v(ChebyshevT, 9007199254740991.0, 1.5), f64::INFINITY);
    assert_eq!(v(ChebyshevT, 9007199254740991.0, -1.0000000000000002), f64::NEG_INFINITY);
}

#[test]
fn objects() {
    let p = Poly::new(Legendre, 3, false).unwrap();
    assert_eq!(p.coeffs().unwrap(), [2.5, 0.0, -1.5, 0.0]);
    assert_eq!((p.leading().unwrap(), p.norm().unwrap(), p.normcoef().unwrap()), (2.5, 2.0 / 7.0, 0.5345224838248488));
    let m = Poly::new(Legendre, 3, true).unwrap();
    assert_eq!(m.coeffs().unwrap(), [1.0, 0.0, -0.6, 0.0]);
    assert_eq!(m.normcoef().unwrap(), 0.21380899352993952);
    assert_eq!(m.eval(0.3).unwrap(), -0.153);
    assert_eq!(m.derivative(2).unwrap().eval(0.5).unwrap(), 3.0);
    assert_eq!(m.derivative(4).unwrap().eval(0.5).unwrap(), 0.0);
    // monic C_n^0 is the limit T_n / 2^(n-1), as SciPy's
    assert_eq!(Poly::new(Gegenbauer { l: 0.0 }, 3, true).unwrap().coeffs().unwrap(), [1.0, 0.0, -0.75, 0.0]);
    assert_eq!(Poly::new(ChebyshevC, 0, true).unwrap().eval(0.7).unwrap(), 1.0);
    // no overflow where SciPy's gamma functions do
    assert!(Poly::new(Legendre, 300, false).unwrap().norm().unwrap() == 2.0 / 601.0);
    assert!(Poly::new(Hermite, 200, true).unwrap().normcoef().unwrap().is_finite());
    assert_eq!(Poly::new(ChebyshevT, 3, false).unwrap().weight(1.0).unwrap(), f64::INFINITY);
    assert_eq!(Poly::new(ShJacobi { p: 2.0, q: 1.5 }, 3, false).unwrap().limits(), (0.0, 1.0));
}

#[test]
fn one_evaluator_many_points() {
    // the kept coefficients and the ones computed on the way agree; so do the complex and the real paths
    for (i, f) in [Legendre, ShLegendre, Jacobi { a: 0.3, b: 1.7 }, ShJacobi { p: 2.0, q: 0.7 }, GenLaguerre { a: 2.2 }, ChebyshevS, Gegenbauer { l: -0.3 }].iter().enumerate() {
        for n in [0.0, 1.0, 7.0, 40.0, 7.25, 60.75, -3.0] {
            let e = Evaluator::of_degree(f, n).unwrap();
            for k in 0..40 {
                let x = 0.025 * k as f64 + 0.001 * i as f64;
                assert_eq!(e.eval(x), eval(f, n, x));
                if n >= 0.0 && n == n.floor() {
                    assert_eq!(e.eval_complex((x, 0.0)).unwrap(), (e.eval(x).unwrap(), 0.0));
                    let (a, b) = (e.eval_complex((x, 0.5)).unwrap(), e.eval_complex((x, -0.5)).unwrap());
                    assert_eq!((a.0, a.1), (b.0, -b.1));
                }
            }
        }
    }
}

#[test]
fn nothing_panics() {
    let odd = [0.0, -0.0, 5e-324, 1e-310, 1e-200, 1e-16, 0.5, 1.0, 1.0 + 2e-16, 2.0, 3.7, 1e3, 1e17, 1e100, 1e308, f64::INFINITY, f64::NAN];
    let all: Vec<f64> = odd.iter().flat_map(|x| [*x, -*x]).collect();
    let mut k = 0usize;
    let mut next = || {
        k = (k * 1103515245 + 12345) % 2147483648;
        all[(k / 65536) % all.len()]
    };
    for _ in 0..80 {
        let (a, b, n, x, y) = (next(), next(), next(), next(), next());
        for f in [Legendre, ShLegendre, ChebyshevT, ChebyshevS, ShChebyshevU, Jacobi { a, b }, ShJacobi { p: a, q: b }, Gegenbauer { l: a }, GenLaguerre { a }, Hermite] {
            let _ = eval(&f, n, x);
            let _ = eval_complex(&f, n.abs().min(50.0), (x, y));
        }
        if let Ok(p) = Poly::new(Jacobi { a, b }, 5, true) {
            let _ = (p.coeffs(), p.norm(), p.normcoef(), p.weight(x), p.leading());
        }
        if let Ok(p) = Poly::new(GenLaguerre { a }, 4, true) {
            let _ = (p.coeffs(), p.norm(), p.normcoef(), p.weight(x), p.leading());
        }
    }
}

#[test]
fn tiny_complex_arguments() {
    // the value is c x or c0 + c x: both parts by themselves
    for t in [1e-122, 3.5e-189, 1e-300, 5e-324] {
        assert_eq!(eval_complex(&ChebyshevT, 1.0, (0.0, t)).unwrap(), (0.0, t));
        assert_eq!(eval_complex(&Legendre, 1.0, (t, -t)).unwrap(), (t, -t));
        assert_eq!(eval_complex(&HermiteNorm, 3.0, (t, -t)).unwrap(), (-3.0 * t, 3.0 * t));
        assert_eq!(eval_complex(&Laguerre, 1.0, (0.25, t)).unwrap(), (0.75, -t));
        assert_eq!(eval_complex(&ShLegendre, 1.0, (0.5, t)).unwrap(), (0.0, 2.0 * t));
        assert_eq!(eval_complex(&Jacobi { a: 0.5, b: 0.25 }, 1.0, (t, t)).unwrap(), (0.125, 1.375 * t));
    }
}

#[test]
fn tiny_parameters_and_arguments() {
    // P_1^(a,b)(x) = (a-b)/2 + (a+b+2)/2 x, where a-b and x are both next to nothing
    let j = |a, b| Jacobi { a, b };
    assert_eq!(v(j(1e-300, 0.0), 1.0, 1e-200), 1e-200);
    assert_eq!(v(j(5e-324, 0.0), 1.0, -1e-200), -1e-200);
    assert_eq!(v(j(0.0, 1e-122), 1.0, 1e-121), 9.5e-122);
    assert_eq!(v(j(0.0, 1e-140), 1.0, 1e-125), 9.999999999999995e-126);
    assert_eq!(eval_complex(&j(1e-300, 0.0), 1.0, (1e-200, 1e-250)).unwrap(), (1e-200, 1e-250));
    let d = Evaluator::new(&j(-3.0124e-182, 0.0), 5, 4).unwrap().eval(-6.56e-142).unwrap();
    assert!((d / -6.1992e-139 - 1.0).abs() < 1e-15);
    // the coefficients of odd distance from the top are b times a constant (the last one rounds to 0)
    let c = Poly::new(j(0.0, 5e-324), 25, false).unwrap().coeffs().unwrap();
    assert!(c[..25].iter().all(|c| *c != 0.0));
    assert_eq!(c[1], -9.30654e-318);
}

#[test]
fn infinities() {
    let inf = f64::INFINITY;
    for m in 1..12 {
        for a in 0..m {
            // (-1)^a e^x L_(m-1-a)^a(-x)
            assert_eq!(v(GenLaguerre { a: a as f64 }, -m as f64, inf), if a % 2 == 0 { inf } else { -inf });
            assert_eq!(v(GenLaguerre { a: a as f64 }, -m as f64, -inf), 0.0);
        }
    }
    assert_eq!(v(Laguerre, -1.0, inf), inf);
    // U_n(-1+) has the sign of sin((n+1) pi): next to integers, on both sides
    let two = 2.0 - f64::EPSILON;
    for (n, s) in [(-1e-20, 1.0), (-1e-10, 1.0), (1e-20, -1.0), (1.0 - f64::EPSILON / 2.0, -1.0), (1.0 + f64::EPSILON, 1.0), (two, 1.0), (2.0 + 2.0 * f64::EPSILON, -1.0), (-1.0 - f64::EPSILON, -1.0), (-1.0 + f64::EPSILON / 2.0, 1.0)] {
        assert_eq!((v(ChebyshevU, n, -1.0), v(ChebyshevS, n, -2.0), v(ShChebyshevU, n, 0.0)), (s * inf, s * inf, s * inf), "{n}");
    }
    // the ends of P_-n^(a,b): a whole b that cancels, and one that doesn't
    assert_eq!((v(Jacobi { a: 0.0, b: 1.0 }, -3.0, -1.0), v(Jacobi { a: 0.0, b: 2.0 }, -5.0, -1.0)), (-2.0, 6.0));
    assert_eq!((v(Jacobi { a: 1.0, b: 2.5 }, -7.0, -1.0), v(Jacobi { a: 1.0, b: 7.0 }, -5.0, -1.0)), (inf, -inf));
}

#[test]
fn complex_of_large_degree() {
    assert_eq!(eval_complex(&Legendre, 30000.0, (0.3, 1e-150)).unwrap().1, 1.3236948132620674e-148);
    assert_eq!(eval_complex(&HermiteNorm, 25000.0, (1.0, 1e-130)).unwrap().1, -f64::INFINITY);
    // a real part too small for the recurrence's doubles
    assert_eq!(eval_complex(&Legendre, 30001.0, (1e-300, 0.3)), Ok((f64::INFINITY, f64::INFINITY)));
    // the imaginary part is y p'(x)
    for (f, x) in [(Legendre, 0.3), (ChebyshevT, -0.7), (GenLaguerre { a: 1.5 }, 40.0), (Jacobi { a: 0.5, b: 1.5 }, 0.1)] {
        let d = Evaluator::new(&f, 20500, 1).unwrap().eval(x).unwrap();
        let y = eval_complex(&f, 20500.0, (x, 2f64.powi(-600))).unwrap().1 * 2f64.powi(600);
        assert!((y / d - 1.0).abs() < 1e-14, "{f:?}: {y} {d}");
    }
    assert!(eval_complex(&Legendre, f64::INFINITY, (0.5, 0.5)).unwrap().0.is_nan());
}

#[test]
fn finite_limits() {
    let g = |l| Gegenbauer { l };
    let near = |a: f64, b: f64| assert!((a / b - 1.0).abs() < 1e-9, "{a} {b}");
    near(v(g(-0.5), 2.5, 0.3), 0.2911498861067);
    near(v(g(-0.5), -2.5, 0.3), 0.0140888637276);
    near(v(g(-0.5), -5.0, 0.3), -0.0051130625);
    near(v(g(-1.5), -5.0, 0.3), -0.006845411015625);
    near(v(ShJacobi { p: 1.0, q: 0.7 }, -1.0, 0.3), -20.0 / 3.0);
    near(v(ShJacobi { p: 2.0, q: 3.0 }, -1.0, 0.3), -140.0 / 9.0);
    // left of -1: -z (1-z)^-3, z = 2, a rational function
    assert_eq!(v(Jacobi { a: -1.0, b: 3.0 }, -2.0, -3.0), 2.0);
    for (f, n, x) in [(g(-2.5), 7.3, -0.4), (g(-2.5), -7.3, 1.9), (g(-3.5), -4.0, 0.8)] {
        let Gegenbauer { l } = f else { continue };
        let (a, b) = (v(g(l + 1e-7), n, x), v(g(l - 1e-7), n, x));
        if n != -4.0 {
            assert!(((a + b) / 2.0 / v(f, n, x) - 1.0).abs() < 1e-7);
        }
    }
}

#[test]
fn legendre_of_negative_degree() {
    for x in [-0.92, 0.3, 4.0, -1.0 + 1e-12] {
        for n in [-884.5, -884.25, -0.75, -7.125, -300.0625] {
            assert_eq!(v(Legendre, n, x), v(Legendre, -1.0 - n, x));
            assert_eq!(v(Jacobi { a: 0.0, b: 0.0 }, n, x), v(Legendre, n, x));
        }
    }
}

#[test]
fn negative_degrees_of_large_size() {
    assert_eq!(v(Jacobi { a: 0.0, b: 0.5 }, -20001.0, -0.3), 0.003045853275580001);
    assert_eq!(v(Jacobi { a: 0.0, b: 2.5 }, -6001.0, -0.3), -0.030009908258614924);
}

#[test]
fn next_to_minus_one() {
    // 1+x of a few units of 2^-53 and less, where the last Taylor steps start at z0 = 1 - 2^-54 and beyond (mpmath, 60 and 120 digits)
    let s = |p, q, n, x| v(ShJacobi { p, q }, n, x);
    assert_eq!(s(5.5, 4.0, 4.681122836800661, 2.8200661238475974e-17), -2.8226681249333607e+43);
    assert_eq!(s(5.5, 4.0, 1.9145242773717013, 2.076236359352779e-17), 4.400972673429129e+45);
    assert_eq!(s(10.014259179355737, 9.514259179355737, 1.5860803202060951, 2.094362044832703e-17), 1.8078156907136862e+137);
    assert_eq!(s(24.192628101051703, 17.565967836032726, -7.089392536599311, 2.0419812682611658e-17), 9.872438799811424e+280);
    assert_eq!(v(Jacobi { a: 6.19722103931957, b: 15.369739176055011 }, 2.5722828950118526, -0.9999999999999997), -5.297852087944784e+234);
}

#[test]
fn infinite_arguments() {
    let inf = f64::INFINITY;
    let j = |a, b| Jacobi { a, b };
    // negative integer degrees: polynomials and rational functions
    assert_eq!((v(Gegenbauer { l: -0.5 }, -5.0, -inf), v(Gegenbauer { l: -0.5 }, -5.0, inf)), (-inf, -inf));
    assert_eq!((v(j(-1.0, 0.0), -3.0, -inf), v(j(-1.0, 0.0), -3.0, inf)), (inf, -inf));
    assert_eq!((v(j(-1.0, 3.0), -2.0, -inf), v(j(-1.0, 3.0), -2.0, inf)), (0.0, 0.0));
    // P_-4^(1,2) = -((1+x)/2)^-2 P_2^(1,-2), whose limit is -C(3,1)
    assert_eq!((v(j(1.0, 2.0), -4.0, inf), v(j(1.0, 2.0), -4.0, -inf)), (-3.0, -3.0));
    assert!((v(j(1.0, 2.0), -4.0, 1e9) + 3.0).abs() < 1e-6);
    assert_eq!(eval(&j(0.0, 0.5), -3.0, -inf), Err(Error::ComplexValue));
    // non-integer degrees
    assert_eq!((v(Legendre, 0.5, inf), v(Legendre, -0.5, inf), v(Legendre, -0.25, inf), v(Legendre, -1.5, inf)), (inf, 0.0, 0.0, inf));
    assert_eq!((v(ChebyshevT, -0.5, inf), v(ChebyshevU, -0.5, inf), v(ChebyshevU, -2.5, inf)), (inf, 0.0, -inf));
    assert_eq!(eval(&Legendre, 0.5, -inf), Err(Error::ComplexValue));
    // L_(1/2)(x) ~ e^x/(Gamma(-1/2) x^(3/2)), and (-x)^(1/2)/Gamma(3/2)
    assert_eq!((v(Laguerre, 0.5, inf), v(Laguerre, 0.5, -inf), v(Laguerre, -0.5, -inf), v(GenLaguerre { a: -2.0 }, -3.0, -inf)), (-inf, inf, 0.0, 0.0));
}

#[test]
fn inside_the_limits_table() {
    // (the table of an earlier version; outside it a value took too long, by its judgement)
    assert_eq!(v(Jacobi { a: 10.150321273315106, b: 13.150060991580474 }, 1740.2878655639722, -0.5), -764.3705517321629);
    for (a, b, n, x) in [(20.0, 20.0, 1999.5, 0.0), (100.0, 100.0, 1999.5, 0.0), (-0.999, 3.999, 1999.5, 0.0), (4.0, 4.0, 1999.5, 0.0), (100.0, 49.525, 49.99999999999999, -1.0 + 1e-8), (100.0, 100.0, 49.5, 3e3), (20.0, 20.0, 999.5, -0.6)] {
        assert!(eval(&Jacobi { a, b }, n, x).is_ok(), "{a} {b} {n} {x}");
    }
}

// The constant factor of more than 1000 terms with a large parameter: the logarithms of the gamma functions nearly cancel.
// At x = 1 (monic, and the leading term outweighs the others by the parameter's size) the value is 1 and the k-th derivative n!/(n-k)!.

#[test]
fn large_constant_factor_value() {
    for p in [1e46, 1e50, 1e59, 1e100, 1e300] {
        for n in [1000.0, 1001.0, 5000.0] {
            assert_eq!(eval(&ShJacobi { p, q: 1.0 }, n, 1.0), Ok(1.0), "{p} {n}");
        }
    }
    assert_eq!(eval(&ShJacobi { p: 1e60, q: 1.0 }, 19999.0, 1.0), Ok(1.0));
    assert_eq!(eval_complex(&ShJacobi { p: 1e50, q: 1.0 }, 1001.0, (1.0, 0.0)), Ok((1.0, 0.0)));
    assert_eq!(Poly::new(Gegenbauer { l: 1e59 }, 1001, true).unwrap().eval(1.0), Ok(1.0));
    // poles stay poles: C(2n+p-1, n) = 0
    assert_eq!(eval(&ShJacobi { p: -2000.0, q: 0.5 }, 1001.0, 0.3), Err(Error::Undefined));
}

#[test]
fn large_constant_factor_derivative() {
    for p in [1e46, 1e50, 1e59, 1e100] {
        let d = |k| Evaluator::new(&ShJacobi { p, q: 1.0 }, 1001, k).unwrap().eval(1.0);
        assert_eq!((d(1), d(2)), (Ok(1001.0), Ok(1001000.0)), "{p}");
    }
}

// Degrees, parameters and arguments beyond the limits of an earlier version.  The values: mpmath, by hyp2f1 and hyp1f1 at 40 to 60
// digits, and by the recurrence at 60 to 330 digits for whole degrees.
#[test]
fn large_whole_degrees() {
    assert_eq!(v(Legendre, 2e6, 0.3), -0.00014973808498966055);
    assert_eq!(v(Jacobi { a: -1.5, b: 0.5 }, 20001.0, 0.3), -0.0025228183645059697);
    assert_eq!(v(GenLaguerre { a: 1.0 }, -3.0, 2e8), -f64::INFINITY);
}
#[test]
fn large_degrees_that_are_not_whole() {
    assert_eq!(v(Legendre, 2500.5, 0.3), 0.009023975236233025);
    assert_eq!(v(Jacobi { a: 0.25, b: 0.5 }, 3000.5, 0.1), -0.006666535409756711);
}
#[test]
fn large_parameters_and_arguments() {
    assert_eq!(v(Jacobi { a: 2001.0, b: 0.5 }, 2.5, 0.3), 18361044.343188826);
    // a gamma function at -29998.25, by reflection
    assert_eq!(v(Jacobi { a: -30000.5, b: 1.25 }, 1.25, 0.3), -287633.9959184108);
    assert_eq!(v(GenLaguerre { a: 3000.0 }, 2.5, 5000.0), -6.734618789127624e201);
    assert_eq!(v(Gegenbauer { l: 2500.25 }, 3.5, -0.2), 3.482925864189447e45);
    assert_eq!(v(Laguerre, 0.5, -2e5), 504.62713518755676);
    assert_eq!(v(ShLegendre, 7.3, 1e-300), 175.9438345268126);
    // P_(1/2)(x) ~ sqrt(2x)/(sqrt(pi) Gamma(3/2))
    assert_eq!(v(Legendre, 0.5, 1e300), 9.00316316157106e149);
}
