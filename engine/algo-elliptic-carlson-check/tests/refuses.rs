//! The check accepts right values and refuses broken ones. The values: mpmath at 50 digits, and again by quadrature of the
//! defining integrals (principal values and RG by DLMF 19.2.20, 19.20.14 and 19.21.10).
use carlson_check::{verify, verify_legendre, Claim, Fun, Leg, Refusal};
use Fun::*;

type Z = (f64, f64);
const O: Z = (0.0, 0.0);
fn r(x: f64) -> Z {
    (x, 0.0)
}

/// (function, arguments, value with 14 digits)
fn table() -> Vec<(Fun, Vec<Z>, Z)> {
    vec![
        (Rf, vec![O, r(3.0), r(5.0)], r(0.79493082919543)),
        (Rf, vec![r(1.5), r(2.5), r(6.0)], r(0.57605689878501)),
        (Rf, vec![O, (0.0, 3.0), (0.0, -3.0)], r(1.0704505140376)),
        (Rf, vec![(1.0, 2.0), (1.0, -2.0), r(0.75)], r(0.85308761480456)),
        (Rf, vec![(-0.5, 1.5), (0.0, -0.5), O], (1.9238341212543, -0.44215570918381)),
        (Rf, vec![(1.0, -3.0), (2.0, 0.5), (-1.0, 1.0)], (0.85613134479227, -0.090180118261572)),
        (Rc, vec![O, r(0.375)], r(2.5650996603237)),
        (Rc, vec![r(5.0), r(1.25)], r(0.68007413365949)),
        (Rc, vec![(0.0, 0.5), (0.0, -1.5)], (1.0600512355645, 0.51074509123042)),
        (Rc, vec![O, (0.0, 3.0)], (0.64127491508093, -0.64127491508093)),
        (Rc, vec![r(2.5), r(-0.75)], r(0.75598658738088)),
        (Rc, vec![(1.0, 2.0), r(-0.5)], (0.97469289890585, -0.12859136697035)),
        (Rj, vec![O, r(1.5), r(2.5), r(0.75)], r(1.7259988905339)),
        (Rj, vec![r(1.5), r(2.5), r(6.0), r(3.0)], r(0.19497553551503)),
        (Rj, vec![r(1.5), r(2.5), r(6.0), (-0.5, 2.0)], (0.14754545568886, -0.24818422299919)),
        (Rj, vec![(1.0, 2.0), (1.0, -2.0), r(0.75), r(1.5)], r(0.56418443811633)),
        (Rj, vec![(0.0, 2.0), (0.0, -2.0), O, (0.5, -1.5)], (0.78037874755317, 0.95608739519053)),
        (Rj, vec![(1.0, 2.0), (1.0, -2.0), r(0.75), (-2.0, 1.5)], (-0.033211938259613, -0.58350241464819)),
        (Rj, vec![r(1.5), r(2.5), r(6.0), r(-0.75)], r(0.10938161452361)),
        (Rj, vec![r(1.5), r(2.5), r(6.0), r(-4.0)], r(-0.12620707969245)),
        (Rd, vec![O, r(3.0), r(0.5)], r(3.1814617579586)),
        (Rd, vec![r(1.5), r(2.5), r(6.0)], r(0.12489181867380)),
        (Rd, vec![(1.0, 2.0), (1.0, -2.0), r(0.75)], r(0.82747534683546)),
        (Rd, vec![O, (0.0, 2.0), (0.0, -1.5)], (0.68158701801324, 1.3046214116020)),
        (Rd, vec![(-0.5, 1.5), O, (1.0, -0.5)], (1.9299833269098, -0.48116757210781)),
        (Rd, vec![(-1.0, -2.0), (0.0, -0.5), (-0.5, 1.5)], (0.96029595850717, -0.88575999569983)),
        (Rg, vec![O, r(3.0), r(5.0)], r(1.5645679748767)),
        (Rg, vec![r(1.5), r(2.5), r(6.0)], r(1.7956143798574)),
        (Rg, vec![O, (0.0, 2.0), (0.0, -2.0)], r(0.59907011736780)),
        (Rg, vec![(-0.5, 1.5), (0.0, -0.5), O], (0.35282734867624, 0.30462605240695)),
        (Rg, vec![(0.0, -2.0), (-0.5, 1.5), (0.0, 0.5)], (0.50275876135306, 0.088344538882212)),
    ]
}

const DIGITS: f64 = 6e-14;

#[test]
fn accepts_right_values() {
    for (f, x, v) in table() {
        let c = Claim::complex(v, (DIGITS, DIGITS)).unwrap();
        assert_eq!(verify(f, &x, &c), Ok(()), "{f:?} {x:?}");
    }
}

#[test]
fn refuses_broken_values() {
    for (f, x, v) in table() {
        for (d, e) in [(3e-13, 0.), (-3e-13, 0.), (0., 3e-13), (0., -3e-13)] {
            let c = Claim::complex((v.0 + d, v.1 + e), (DIGITS, DIGITS)).unwrap();
            assert_eq!(verify(f, &x, &c), Err(Refusal::Wrong), "{f:?} {x:?}");
        }
        // the conjugate
        if v.1 != 0.0 {
            let c = Claim::complex((v.0, -v.1), (DIGITS, DIGITS)).unwrap();
            assert_eq!(verify(f, &x, &c), Err(Refusal::Wrong), "{f:?} {x:?}");
        }
        // a bound that is too small: 14 digits are not good to 1e-17
        let c = Claim::complex(v, (1e-17, 1e-17)).unwrap();
        if f != Rc && f != Rg {
            assert_eq!(verify(f, &x, &c), Err(Refusal::Wrong), "{f:?} {x:?}");
        }
    }
    // a limit from one side instead of the principal value: RC(5/2, -3/4 + 0i) has the imaginary part -pi/(2 sqrt(3.25))
    let c = Claim::complex((0.75598658738088, -std::f64::consts::FRAC_PI_2 / 3.25f64.sqrt()), (DIGITS, DIGITS)).unwrap();
    assert_eq!(verify(Rc, &[r(2.5), r(-0.75)], &c), Err(Refusal::Wrong));
}

#[test]
fn legendre() {
    // E(m = 5/8) by mpmath, 14 digits; F and E at m = 0 are phi; F(phi|1) = asinh(tan phi)
    let h = std::f64::consts::FRAC_PI_2;
    let e = 1.2847190098661;
    assert_eq!(verify_legendre(Leg::E, h, 0.625, e, 1e-13), Ok(()));
    assert_eq!(verify_legendre(Leg::E, 5.0 * h, 0.625, 5.0 * e, 1e-12), Ok(()));
    assert_eq!(verify_legendre(Leg::F, 4.0, 0.0, 4.0, 0.0), Ok(()));
    assert_eq!(verify_legendre(Leg::F, 1.0, 1.0, 1f64.tan().asinh(), 1e-15), Ok(()));
    assert_eq!(verify_legendre(Leg::Pi(0.75), -100.0 * std::f64::consts::PI, 0.0, -200.0 * h * 2.0, 1e-10), Ok(()));
    // one period off; the wrong sign of n; m taken for k; a bound too small
    assert_eq!(verify_legendre(Leg::E, 5.0 * h, 0.625, 3.0 * e, 1e-12), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::Pi(-0.75), -100.0 * std::f64::consts::PI, 0.0, -200.0 * h * 2.0, 1e-10), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::E, h, 0.7905694150420949, e, 1e-13), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::E, h, 0.625, e, 1e-15), Err(Refusal::Wrong));
}
