//! Fixed numbers for every public function and every field of the output. Where nothing else is said they were
//! computed by check/fixed.py: a separate Remez iteration in 40-digit arithmetic (mpmath). "By hand" means that
//! the exact value is derived in the comment.
use remez::dd::{ilogb, ldexp, pow2};
use remez::*;

type F<'a> = &'a dyn Fn(f64) -> f64;

fn solve(f: F, w: Option<F>, (a, b): (f64, f64), (m, k): (usize, usize), cuts: &[f64], opt: &Options) -> Best {
    let g = |x: f64| Dd::from(f(x));
    best(&Problem { f: &g, w, a, b, m, k, breakpoints: cuts }, opt).unwrap()
}

fn close(got: f64, want: f64, tol: f64, what: &str) {
    assert!((got - want).abs() <= tol, "{what}: {got:e}, not {want:e}");
}

/// p(x)/q(x) by the formulas of SPEC.md, from the fields.
fn by_definition(r: &Approx, x: f64) -> f64 {
    let h = 2f64.powi(r.scale_exp as i32);
    let form = |c: &[Dd], s: &[f64]| -> f64 {
        let sum: f64 = c.iter().zip(s).map(|(c, s)| (c.hi + c.lo) * h / (x - s)).sum();
        sum * s.iter().map(|s| (x - s) / h).product::<f64>()
    };
    form(&r.alpha, &r.num_support) / form(&r.beta, &r.den_support)
}

struct Known<'a> {
    f: F<'a>,
    w: Option<F<'a>>,
    ab: (f64, f64),
    mk: (usize, usize),
    cuts: &'a [f64],
    e: f64,
    /// sign of the first error
    sign: f64,
    reference: &'a [f64],
    /// (x, r(x))
    values: [(f64, f64); 3],
    cheb: &'a [f64],
}

#[test]
fn seven_problems() {
    let weight_1 = |x: f64| x;
    let weight_2 = |x: f64| 1.0 + x;
    let weight_3 = |x: f64| 1.0 / (x + 3.0);
    let list = [
        Known {
            f: &|x| x.exp(),
            w: None,
            ab: (-1.0, 1.0),
            mk: (3, 0),
            cuts: &[],
            e: 0.0055283701086875885334,
            sign: 1.0,
            reference: &[-1.0, -0.68223285994202189086, 0.049543722265370590601, 0.73170678193815337484, 1.0],
            values: [(-1.0, 0.36235107106275473306), (-0.25, 0.77679313741014873935), (0.5, 1.6505982138859998596)],
            cheb: &[1.2660658705156254351, 1.1303178227397608392, 0.27148639419093075489, 0.04488337090404061765],
        },
        Known {
            f: &|x| x.ln(),
            w: Some(&weight_1),
            ab: (1.0, 3.0),
            mk: (2, 0),
            cuts: &[],
            e: 0.022307069872458891072,
            sign: -1.0,
            reference: &[1.0, 1.5410182813642733695, 2.5266835952572261681, 3.0],
            values: [(1.0, 0.022307069872458891072), (1.75, 0.54964991957168016908), (2.5, 0.92517263760900993997)],
            cheb: &[0.62421744836349292367, 0.53443476441908225165, -0.067475614071951780947],
        },
        Known {
            f: &|x| (x - 0.25).abs(),
            w: None,
            ab: (-1.0, 1.0),
            mk: (4, 0),
            cuts: &[0.25],
            e: 0.082645182628194332097,
            sign: 1.0,
            reference: &[-1.0, -0.71966972475232887704, -0.10287286198007222374, 0.25, 0.58752239420982582673, 1.0],
            values: [(-1.0, 1.1673548173718056679), (-0.25, 0.43867976460118792212), (0.5, 0.17772677534436661354)],
            cheb: &[0.65285994843996136823, -0.31261197645825407114, 0.41003777935398454347, 0.14525715908644840324, -0.062897727793945911696],
        },
        Known {
            f: &|x| x.exp(),
            w: None,
            ab: (-1.0, 1.0),
            mk: (1, 1),
            cuts: &[],
            e: 0.02096961927502873378,
            sign: 1.0,
            reference: &[-1.0, -0.22263278864644043421, 0.69967439777668748098, 1.0],
            values: [(-1.0, 0.34690982189641358782), (-0.25, 0.79971090531832029728), (0.5, 1.635411114049469995)],
            cheb: &[],
        },
        Known {
            f: &|x| x.exp(),
            w: Some(&weight_2),
            ab: (0.0, 2.0),
            mk: (2, 1),
            cuts: &[],
            e: 0.0092540491902834384217,
            sign: -1.0,
            reference: &[0.0, 0.51533930397201736696, 1.2870758485356912168, 1.8185789669250025701, 2.0],
            values: [(0.0, 1.0092540491902834384), (0.75, 2.1137958152824425461), (1.5, 4.4835422384046958058)],
            cheb: &[],
        },
        Known {
            f: &|x| (x + 2.0).ln(),
            w: Some(&weight_3),
            ab: (-1.0, 3.0),
            mk: (1, 2),
            cuts: &[],
            e: 0.00056532782510056649892,
            sign: -1.0,
            reference: &[-1.0, -0.76387500254060958586, 0.10100668363635700248, 1.798834069972509171, 3.0],
            values: [(-1.0, 0.0011306556502011329978), (0.5, 0.917551938052490228), (2.0, 1.3836247511114094461)],
            cheb: &[],
        },
        // 12 periods and only 4 reference points: a peak lies in the long gap at the left (review round 2)
        Known {
            f: &|x| x.exp() * (38.44366 * x + 3.1802).cos(),
            w: None,
            ab: (-1.0, 1.0),
            mk: (2, 0),
            cuts: &[],
            e: 2.4535642222938768497,
            sign: 1.0,
            reference: &[-0.90733341954781532299, 0.8162288539857660184, 0.89926336875870808116, 0.97959800406993441031],
            values: [(-1.0, -2.523663694862856984), (-0.25, 0.1941174330561203626), (0.5, 0.66586335407678648268)],
            cheb: &[-0.39731232890309467287, 1.1281134962271795438, -0.99823786973258276733],
        },
    ];
    for (i, p) in list.iter().enumerate() {
        let what = format!("problem {i}");
        let r = solve(p.f, p.w, p.ab, p.mk, p.cuts, &Options { tol: 1e-12, f_rel_err: 0.0, ..Options::default() });
        assert_eq!((r.status, r.defect, r.pole_free), (Status::Converged, 0, Some(true)), "{what}");
        for v in [r.error, r.lower, r.upper] {
            close(v, p.e, 3e-12 * p.e, &what);
        }
        assert!(r.lower <= r.error && r.error <= r.upper);
        assert_eq!(r.reference.len(), p.reference.len(), "{what}");
        for (j, x) in p.reference.iter().enumerate() {
            let z = r.reference[j];
            // an error of 1e-15 of a level maximum moves its place by about 1e-7
            close(z, *x, 1e-6, &what);
            close(r.errors[j], p.sign * if j % 2 == 0 { p.e } else { -p.e }, 1e-11 * p.e, &what);
            assert_eq!(r.f_values[j], Dd::from((p.f)(z)), "{what}");
            assert_eq!(r.w_values[j], p.w.map_or(1.0, |w| w(z)), "{what}");
        }
        for (x, y) in p.values {
            close(r.r.eval(x), y, 1e-11, &what);
            close(r.r.eval_dd(x).hi, y, 1e-11, &what);
            close(r.r.eval_barycentric(x).hi, y, 1e-11, &what);
            let x = x + 0.001; // not a support point
            close(by_definition(&r.r, x), r.r.eval(x), 1e-11, &what);
        }
        assert_eq!((r.r.a, r.r.b, r.r.m, r.r.k), (p.ab.0, p.ab.1, p.mk.0, p.mk.1));
        // 2 <= (b-a)/2^scale_exp < 4
        assert_eq!(r.r.scale_exp, if p.ab.1 - p.ab.0 == 4.0 { 1 } else { 0 });
        assert_eq!((r.r.num_support.len(), r.r.alpha.len()), (p.mk.0 + 1, p.mk.0 + 1));
        assert_eq!((r.r.den_support.len(), r.r.beta.len()), (p.mk.1 + 1, p.mk.1 + 1));
        assert_eq!(r.r.cheb.as_ref().map_or(0, |c| c.len()), p.cheb.len(), "{what}");
        for (c, want) in r.r.cheb.iter().flatten().zip(p.cheb) {
            close(c.hi, *want, 1e-11, &what);
        }
    }
}

/// x^4 as a double-double
fn x4(x: f64) -> Dd {
    let s = Dd::from(x) * Dd::from(x);
    s * s
}

#[test]
fn bounds_with_each_option() {
    // x^4 - T_4/8 = x^2 - 1/8 = 3/8 + T_2/2: E = 1/8, reference -1, -sqrt(1/2), 0, sqrt(1/2), 1; |f| <= 1 there.
    // By hand: U = E (1 + min(2^-40, tol/4)) + eta w, L = E w - eta w, for the weight w.
    let eta = 2f64.powi(-10);
    for (w, tol, f_rel_err) in [(1.0, 1e-10, 0.0), (1.0, 1e-14, 0.0), (1.0, 1e-10, eta), (3.0, 1e-10, eta), (1.0, 0.5, eta)] {
        let weight = |_: f64| w;
        let p = Problem { f: &x4, w: Some(&weight), a: -1.0, b: 1.0, m: 3, k: 0, breakpoints: &[] };
        let r = best(&p, &Options { tol, f_rel_err, ..Options::default() }).unwrap();
        let what = format!("w={w} tol={tol:e} eta={f_rel_err:e}");
        close(r.error, 0.125 * w, 1e-16, &what);
        close(r.lower, (0.125 - f_rel_err) * w, 2e-15 * w, &what);
        let pad = 2f64.powi(-40).min(tol / 4.0);
        close(r.upper, (0.125 * (1.0 + pad) + f_rel_err) * w, 1e-16, &what);
        assert!(r.upper >= r.error * (1.0 + 0.5 * pad));
        let status = if f_rel_err > 0.0 && tol < 0.1 { Status::NoiseLimit } else { Status::Converged };
        assert_eq!((r.status, r.iterations), (status, 1), "{what}"); // the Chebyshev points are the reference
        let c = r.r.cheb.unwrap();
        for (c, want) in c.iter().zip([0.375, 0.0, 0.5, 0.0]) {
            assert!((*c - Dd::from(want)).abs().hi < 1e-29, "{what} {c:?}");
        }
    }
}

#[test]
fn coefficients_in_thirty_digits() {
    // by hand: x^2/3 = 1/6 + T_2/6, best of degree 1: 1/6, E = 1/6
    let third = Dd::ONE / Dd::from(3.0);
    let f = |x: f64| Dd::from(x) * Dd::from(x) * third;
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 1, k: 0, breakpoints: &[] };
    let r = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
    // 1/6 = half of 1/3 (fixed.py)
    let sixth = Dd { hi: 0.16666666666666666, lo: 9.25185853854297e-18 };
    for v in [r.r.cheb.as_ref().unwrap()[0], r.r.eval_dd(0.3), r.r.eval_barycentric(0.3)] {
        assert!((v - sixth).abs().hi < 1e-31, "{v:?}");
    }
    assert_eq!(r.r.eval(0.3), 0.16666666666666666);
}

#[test]
fn noise_factor_steps_and_limits() {
    // by hand: with eta > 0 the gap U-L of a fixed iterate grows by 2 eta e, and max|w f| = e: after one step the
    // status is `NoiseLimit` if gap + 2 eta e <= 40 eta e, that is eta >= gap/(38 e)
    let f = |x: f64| x.exp();
    let e = 1f64.exp();
    let one = |f_rel_err| solve(&f, None, (-1.0, 1.0), (3, 0), &[], &Options { f_rel_err, max_iter: 1, ..Options::default() });
    let first = one(0.0);
    assert_eq!((first.status, first.iterations), (Status::NotConverged, 1));
    let gap = first.upper - first.lower;
    assert!(gap > 1e-6, "{gap:e}");
    assert_eq!(one(gap / (37.0 * e)).status, Status::NoiseLimit);
    assert_eq!(one(gap / (39.0 * e)).status, Status::NotConverged);
    // the exchange goes on until its own gap is at most 2 eta e; with the 2 eta e of the bounds, U-L <= 4 eta e. For this
    // eta the first step has a gap of 10 eta e, so it must not be the last
    let eta = gap / (10.0 * e);
    let r = solve(&f, None, (-1.0, 1.0), (3, 0), &[], &Options { f_rel_err: eta, ..Options::default() });
    assert!(r.iterations > 1 && r.upper - r.lower <= 4.0 * eta * e * (1.0 + 1e-6), "{} {:e}", r.iterations, r.upper - r.lower);
    let o = Options::default();
    assert_eq!((o.tol, o.f_rel_err, o.max_iter, (o.cancel)()), (1e-10, 2f64.powi(-52), 60, false));
    assert_eq!(MAX_DEGREE, (1 << 29) - 1);
    let zero = solve(&f, None, (-1.0, 1.0), (3, 0), &[], &Options { max_iter: 0, ..Options::default() });
    assert_eq!(zero.iterations, 1); // clamped
    // a high degree, and f of the type itself
    solve(&|_| 1.0, None, (0.0, 1.0), (500, 0), &[], &Options::default());
    solve(&|x| x, None, (0.0, 1.0), (1, 0), &vec![0.5; 10_000], &Options::default());
}

#[test]
fn one_step_by_hand() {
    // x^2 on [0,1], degree 0, one step: the Chebyshev points 0, 1 give r = 1/2, h = 1/2: L = E = 1/2.
    // x^2 on [-1,1], degree 0: the points -1, 1 have equal values: h = 0, r = 1, error 1 at 0, L = 0.
    let one = Options { max_iter: 1, f_rel_err: 0.0, ..Options::default() };
    let r = solve(&|x| x * x, None, (0.0, 1.0), (0, 0), &[], &one);
    close(r.lower, 0.5, 1e-15, "x^2 on [0,1]");
    assert_eq!((r.status, r.error, r.r.eval(0.3)), (Status::Converged, 0.5, 0.5));
    let r = solve(&|x| x * x, None, (-1.0, 1.0), (0, 0), &[], &one);
    assert_eq!((r.status, r.lower, r.error, r.r.eval(0.3)), (Status::NotConverged, 0.0, 1.0, 1.0));
}

#[test]
fn defect_and_failure() {
    // E_{2,2} of |x| on [-1,1] is E_{1,1} of sqrt on [0,1] (fixed.py); |x| is even, so type (3,3) has defect 1
    let r = solve(&|x| x.abs(), None, (-1.0, 1.0), (3, 3), &[0.0], &Options { f_rel_err: 0.0, ..Options::default() });
    assert_eq!((r.status, r.defect, r.reference.len()), (Status::Converged, 1, 7));
    assert_eq!((r.r.m, r.r.k, r.r.alpha.len(), r.r.beta.len()), (2, 2, 3, 3));
    close(r.error, 0.04368901269207636, 1e-11, "|x|");
    // atan(3x) on [-1,2], type (0,1): no iterate without poles; an honest `Failed`, with a lower type
    let r = solve(&|x| (3.0 * x).atan(), None, (-1.0, 2.0), (0, 1), &[], &Options::default());
    assert_eq!((r.status, r.lower, r.defect), (Status::Failed, 0.0, 0));
    assert_eq!((r.r.m, r.r.k, r.reference.len()), (0, 0, 2));
    // by hand: the best constant for a monotone f has error (f(2)-f(-1))/2
    close(r.error, 0.5 * (6f64.atan() + 3f64.atan()), 1e-12, "atan");
}

#[test]
fn proved_upper_bound_by_hand() {
    // f = x, degree 0: r = 0, e = x, slope 1. One cell: (1 + 1)/2 + w 2/2 = 2w; two cells: (1 + 0)/2 + 1/2 = 1w;
    // f_rel_err = 1/4 adds w/4 (one cell) and (1/4 + 0)/2 w (two cells).
    let f = |x: f64| Dd::from(x);
    for w in [1.0, 2.0] {
        let weight = |_: f64| w;
        let p = Problem { f: &f, w: Some(&weight), a: -1.0, b: 1.0, m: 0, k: 0, breakpoints: &[] };
        let r = best(&p, &Options::default()).unwrap();
        let u = |eta: f64, target: f64, cells: usize| prove_upper(&p, &r, eta, &|_, _| w, target, cells, &|| false).unwrap();
        for (eta, target, cells, want) in [(0.0, 0.0, 1, 2.0), (0.0, 0.0, 2, 1.0), (0.25, 0.0, 1, 2.25), (0.25, 0.0, 2, 1.125), (0.0, 2.5 * w, 9, 2.0)] {
            let v = u(eta, target, cells);
            assert!(v >= want * w && v <= want * w * (1.0 + 1e-14), "{eta} {target} {cells}: {v}");
        }
    }
}

#[test]
fn double_double_operations() {
    let near = |got: Dd, hi: f64, lo: f64| {
        assert!(got.hi == hi && (got.lo - lo).abs() <= 1e-31 * hi.abs(), "{got:?}, not {hi:e} {lo:e}");
    };
    let third = Dd { hi: 0.3333333333333333, lo: 1.850371707708594e-17 };
    let seventh = Dd { hi: 0.14285714285714285, lo: 7.93016446160826e-18 };
    near(Dd::ONE / Dd::from(3.0), third.hi, third.lo);
    near(third + seventh, 0.47619047619047616, 2.6433881538694202e-17);
    near(third - seventh, 0.19047619047619047, 1.057355261547768e-17);
    near(third * seventh, 0.047619047619047616, 2.64338815386942e-18);
    near(third / seventh, 2.3333333333333335, -1.4802973661668753e-16);
    near(third.sqrt(), 0.5773502691896257, 3.3450280739356345e-17);
    near(Dd::from(2.0).sqrt(), 1.4142135623730951, -9.667293313452913e-17);
    near(third.scale(0.1), 0.03333333333333333, 2.3129646346357427e-18);
    // by hand
    assert_eq!(-third, Dd { hi: -third.hi, lo: -third.lo });
    assert_eq!((-third).abs(), third);
    assert_eq!(third.abs(), third);
    assert_eq!(third.mul_pow2(4.0), Dd { hi: 4.0 * third.hi, lo: 4.0 * third.lo });
    assert_eq!(third.ldexp(-3), Dd { hi: third.hi / 8.0, lo: third.lo / 8.0 });
    assert_eq!(Dd::sum(1.0, 1e-20), Dd { hi: 1.0, lo: 1e-20 });
    assert_eq!(Dd::diff(1.0, 1e-20), Dd { hi: 1.0, lo: -1e-20 });
    assert_eq!((Dd::ZERO.hi, Dd::ZERO.lo, Dd::ONE.hi, Dd::ONE.lo), (0.0, 0.0, 1.0, 0.0));
    assert_eq!(Dd::from(-1.0).sqrt(), Dd::ZERO);
    assert!(third.is_finite() && !Dd::from(f64::NAN).is_finite() && !Dd { hi: 1.0, lo: f64::INFINITY }.is_finite());
    assert_eq!((pow2(-1), pow2(10), pow2(-1074), pow2(-1075), pow2(1024)), (0.5, 1024.0, 5e-324, 0.0, f64::INFINITY));
    assert_eq!((ldexp(3.0, 4), ldexp(3.0, -1), ldexp(1.5, 1023), ldexp(-1.0, 5000)), (48.0, 1.5, 1.5 * 2f64.powi(1023), f64::NEG_INFINITY));
    assert_eq!((ilogb(1.0), ilogb(-7.9), ilogb(0.3), ilogb(5e-324), ilogb(0.0), ilogb(f64::NAN)), (0, 2, -2, -1074, 0, 0));
}

#[test]
fn messages() {
    for (e, text) in [
        (Error::Interval, "the interval must satisfy a < b, with finite ends of moderate size"),
        (Error::TooNarrow, "the interval holds too few doubles for this degree"),
        (Error::Degree, "degree above the limit (536870911)"),
        (Error::Tolerance, "tolerance outside its range"),
        (Error::Breakpoint, "break points must lie in the interval"),
        (Error::FunctionNotFinite(0.5), "f is not finite at 5e-1"),
        (Error::WeightNotPositive(0.5), "the weight is not positive and finite at 5e-1"),
        (Error::Range, "the numbers left the range of doubles"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

#[test]
fn negative_values_and_unnormalized_pairs() {
    // By hand, from `bounds_with_each_option`: -x^4 - 3 has E = 1/8 as x^4 has, and max|f| = 4 at the ends, which are
    // reference points: U = E (1 + 2^-40) + 4 eta, L = E - 4 eta. The value is handed over as the pair (-3, -x^4).
    let eta = 2f64.powi(-10);
    let f = |x: f64| Dd { hi: -3.0, lo: -x4(x).hi };
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 3, k: 0, breakpoints: &[] };
    let r = best(&p, &Options { f_rel_err: eta, ..Options::default() }).unwrap();
    close(r.error, 0.125, 1e-15, "error");
    close(r.lower, 0.125 - 4.0 * eta, 1e-14, "lower");
    close(r.upper, 0.125 * (1.0 + 2f64.powi(-40)) + 4.0 * eta, 1e-15, "upper");
    assert_eq!((r.f_values[0], r.f_values[2].hi), (Dd::from(-4.0), -3.0));
    for (x, e) in [(-1.0, -4.0 + 0.125), (0.0, -3.0 + 0.125), (0.5, -3.25 + 0.125)] {
        close(r.r.eval(x), e, 1e-14, "r"); // -3 - x^2 + 1/8
    }
}

#[test]
fn supports_are_the_points_stated() {
    // SPEC.md: for k = 0 the m+1 Chebyshev points; by hand for [0,4], m = 2: 2 - sqrt 3, 2, 2 + sqrt 3
    let r = solve(&|x| x.exp(), None, (0.0, 4.0), (2, 0), &[], &Options::default());
    for (x, want) in r.r.num_support.iter().zip([2.0 - 3f64.sqrt(), 2.0, 2.0 + 3f64.sqrt()]) {
        close(*x, want, 1e-15, "Chebyshev point");
    }
    // for m = k every second point of the reference, the same ones for p and q
    let r = solve(&|x| x.exp(), None, (-1.0, 1.0), (1, 1), &[], &Options::default());
    assert_eq!(r.r.num_support, [r.reference[1], r.reference[3]]);
    assert_eq!(r.r.den_support, r.r.num_support);
}

#[test]
fn samples_shrink_by_eight() {
    // SPEC.md: next to a, b and break points the samples come closer by a factor 8, down to neighbouring doubles. So
    // seen from such a point no two neighbouring samples may differ in distance by more than that, up to rounding.
    let seen = std::cell::RefCell::new(Vec::new());
    let f = |x: f64| {
        seen.borrow_mut().push(x);
        x.exp()
    };
    solve(&f, None, (-1.0, 1.0), (3, 0), &[0.25], &Options::default());
    let x = seen.into_inner();
    for (c, side) in [(-1.0, 1.0), (0.25, 1.0), (0.25, -1.0), (1.0, -1.0)] {
        let mut d: Vec<f64> = x.iter().map(|x| side * (x - c)).filter(|d| *d > 0.0).collect();
        d.sort_by(f64::total_cmp);
        assert!(d[0] <= 2f64.powi(-50), "{c} {side}: {:e}", d[0]);
        for p in d.windows(2).filter(|p| p[0] > 1e-13) {
            assert!(p[1] <= 8.01 * p[0], "{c} {side}: {:e} {:e}", p[0], p[1]);
        }
    }
}

#[test]
fn proved_upper_bound_on_small_cells() {
    // f = x, degree 0, slope 1, as in `proved_upper_bound_by_hand`. A slope that is NaN on every smaller cell must
    // leave the bound 2 of the whole interval.
    let f = |x: f64| Dd::from(x);
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 0, k: 0, breakpoints: &[] };
    let r = best(&p, &Options::default()).unwrap();
    let u = prove_upper(&p, &r, 0.0, &|l, r| if r - l == 2.0 { 1.0 } else { f64::NAN }, 0.0, 50, &|| false).unwrap();
    close(u, 2.0, 1e-14, "NaN on small cells");
    // On five neighbouring doubles 1, 1+e, ..., 1+4e no cell can be halved in the end. r = 1+2e, the errors are
    // -2e, -e, 0, e, 2e, and the bound of the first cell, (2e + e)/2 + e/2 = 2e, is the largest.
    let e = f64::EPSILON;
    let p = Problem { f: &f, w: None, a: 1.0, b: 1.0 + 4.0 * e, m: 0, k: 0, breakpoints: &[] };
    let r = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
    assert_eq!((r.error, r.r.eval(1.0)), (2.0 * e, 1.0 + 2.0 * e));
    let u = prove_upper(&p, &r, 0.0, &|_, _| 1.0, 0.0, 1000, &|| false).unwrap();
    close(u, 2.0 * e, 1e-13 * e, "neighbouring doubles");
    // with the slope 3 at the left end that cell has (2e + e)/2 + 3e/2 = 3e, and all others still 2e at most
    let u = prove_upper(&p, &r, 0.0, &|l, _| if l == 1.0 { 3.0 } else { 1.0 }, 0.0, 1000, &|| false).unwrap();
    close(u, 3.0 * e, 1e-13 * e, "a steep cell that cannot be halved");
}

#[test]
fn next_to_a_support_point_and_the_shortest_interval() {
    // by hand: x^2 + 1/2 is of degree 2 itself, so r(0) = 1/2, and so it is at 1e-310 from 0; the middle support
    // point is the Chebyshev point 0
    let f = |x: f64| Dd::from(x * x + 0.5);
    let p = |a: f64, b: f64| Problem { f: &f, w: None, a, b, m: 2, k: 0, breakpoints: &[] };
    let r = best(&p(-1.0, 1.0), &Options::default()).unwrap().r;
    assert!(r.num_support[1].abs() < 1e-15);
    for d in [1e-310, 5e-324, -1e-310, 1e-250] {
        close(r.eval_barycentric(r.num_support[1] + d).hi, 0.5, 1e-15, "next to a support point");
    }
    // the shortest interval allowed is 2^-900 long, the largest end 2^1000
    let (s, l) = (2f64.powi(-900), 2f64.powi(1000));
    let g = |x: f64| Dd::from(x.min(1.0));
    let q = |a: f64, b: f64| Problem { f: &g, w: None, a, b, m: 0, k: 0, breakpoints: &[] };
    let o = Options::default();
    close(best(&q(0.0, s), &o).unwrap().error / s, 0.5, 1e-15, "x on [0, 2^-900], degree 0"); // by hand
    assert_eq!(best(&q(0.0, 0.5 * s), &o).unwrap_err(), Error::Interval);
    assert!(best(&q(0.0, l), &o).is_ok());
    assert_eq!(best(&q(0.0, 2.0 * l), &o).unwrap_err(), Error::Interval);
}

#[test]
fn support_points_a_few_units_apart() {
    // By hand, u = 2^-1074: support 0 and 4u, alpha = (1, 1), beta = (1, 0), at x = u. Then p = (x-4u) + x = -2u and
    // q = x-4u = -3u up to the common factor 1/H, so r = 2/3, and to 30 digits only if the tiny distances are scaled up.
    let mut r = solve(&|x| x.exp(), None, (-1.0, 1.0), (1, 1), &[], &Options::default()).r;
    let u = f64::from_bits(1);
    r.num_support = vec![0.0, 4.0 * u];
    r.den_support = r.num_support.clone();
    r.alpha = vec![Dd::ONE, Dd::ONE];
    r.beta = vec![Dd::ONE, Dd::ZERO];
    let want = Dd::from(2.0) / Dd::from(3.0);
    for v in [r.eval_dd(u), r.eval_barycentric(u)] {
        assert!((v - want).abs().hi < 1e-30, "{v:?}");
    }
}

#[test]
fn a_subnormal_upper_bound_is_rounded_up() {
    // By hand, u = 2^-1074: f = 8u x, rounded to a multiple of u, on [-1,1], degree 0: r = 0, E = 8u. U is E (1 + 2^-40),
    // rounded up to 9u, and one unit more (SPEC.md, Output).
    let u = f64::from_bits(1);
    let r = solve(&|x| 8.0 * u * x, None, (-1.0, 1.0), (0, 0), &[], &Options { f_rel_err: 0.0, ..Options::default() });
    assert_eq!((r.r.eval(0.5), r.error / u, r.upper / u), (0.0, 8.0, 10.0));
}
