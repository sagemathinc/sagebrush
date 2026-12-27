//! The check accepts Carlson's table (Numer. Algorithms 10 (1995), Section 3) and refuses broken values.
use carlson_check::{verify, verify_legendre, Claim, Fun, Leg, Refusal};
use Fun::*;

type Z = (f64, f64);
const I: Z = (0.0, 1.0);
const MI: Z = (0.0, -1.0);
const O: Z = (0.0, 0.0);
fn r(x: f64) -> Z {
    (x, 0.0)
}

/// (function, arguments, value with 14 digits)
fn table() -> Vec<(Fun, Vec<Z>, Z)> {
    vec![
        (Rf, vec![r(1.), r(2.), O], r(1.3110287771461)),
        (Rf, vec![I, MI, O], r(1.8540746773014)),
        (Rf, vec![r(0.5), r(1.), O], r(1.8540746773014)),
        (Rf, vec![(-1., 1.), I, O], (0.79612586584234, -1.2138566698365)),
        (Rf, vec![r(2.), r(3.), r(4.)], r(0.58408284167715)),
        (Rf, vec![I, MI, r(2.)], r(1.0441445654064)),
        (Rf, vec![(-1., 1.), I, (1., -1.)], (0.93912050218619, -0.53296252018635)),
        (Rc, vec![O, r(0.25)], r(std::f64::consts::PI)),
        (Rc, vec![r(2.25), r(2.)], r(std::f64::consts::LN_2)),
        (Rc, vec![O, I], (1.1107207345396, -1.1107207345396)),
        (Rc, vec![MI, I], (1.2260849569072, -0.34471136988768)),
        (Rc, vec![r(0.25), r(-2.)], r(0.23104906018665)),
        (Rc, vec![I, r(-1.)], (0.77778596920447, 0.19832484993429)),
        (Rj, vec![O, r(1.), r(2.), r(3.)], r(0.77688623778582)),
        (Rj, vec![r(2.), r(3.), r(4.), r(5.)], r(0.14297579667157)),
        (Rj, vec![r(2.), r(3.), r(4.), (-1., 1.)], (0.13613945827771, -0.38207561624427)),
        (Rj, vec![I, MI, O, r(2.)], r(1.6490011662711)),
        (Rj, vec![(-1., 1.), (-1., -1.), r(1.), r(2.)], r(0.94148358841220)),
        (Rj, vec![I, MI, O, (1., -1.)], (1.8260115229009, 1.2290661908643)),
        (Rj, vec![(-1., 1.), (-1., -1.), r(1.), (-3., 1.)], (-0.61127970812028, -1.0684038390007)),
        (Rj, vec![(-1., 1.), (-2., -1.), MI, (-1., 1.)], (1.8249027393704, -1.2218475784827)),
        (Rj, vec![r(2.), r(3.), r(4.), r(-0.5)], r(0.24723819703052)),
        (Rj, vec![r(2.), r(3.), r(4.), r(-5.)], r(-0.12711230042964)),
        (Rd, vec![O, r(2.), r(1.)], r(1.7972103521034)),
        (Rd, vec![r(2.), r(3.), r(4.)], r(0.16510527294261)),
        (Rd, vec![I, MI, r(2.)], r(0.65933854154220)),
        (Rd, vec![O, I, MI], (1.2708196271910, 2.7811120159521)),
        (Rd, vec![O, (-1., 1.), I], (-1.8577235439239, -0.96193450888839)),
        (Rd, vec![(-2., -1.), MI, (-1., 1.)], (1.8249027393704, -1.2218475784827)),
        (Rg, vec![O, r(16.), r(16.)], r(std::f64::consts::PI)),
        (Rg, vec![r(2.), r(3.), r(4.)], r(1.7255030280692)),
        (Rg, vec![O, I, MI], r(0.42360654239699)),
        (Rg, vec![(-1., 1.), I, O], (0.44660591677018, 0.70768352357515)),
        (Rg, vec![MI, (-1., 1.), I], (0.36023392184473, 0.40348623401722)),
        (Rg, vec![O, r(0.0796), r(4.)], r(1.0284758090288)),
    ]
}

const DIGITS: f64 = 6e-14;

#[test]
fn accepts_the_papers_table() {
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
    // a limit from one side instead of the principal value: RC(1/4, -2 + 0i) has the imaginary part -pi/(2 sqrt(2.25))
    let c = Claim::complex((0.23104906018665, -std::f64::consts::PI / 3.0), (DIGITS, DIGITS)).unwrap();
    assert_eq!(verify(Rc, &[r(0.25), r(-2.)], &c), Err(Refusal::Wrong));
}

#[test]
fn legendre() {
    // E(0.99) of the paper's table; F and E at m = 0 are phi; F(phi|1) = asinh(tan phi)
    let h = std::f64::consts::FRAC_PI_2;
    let e = 1.0284758090288;
    assert_eq!(verify_legendre(Leg::E, h, 0.9801, e, 1e-13), Ok(()));
    assert_eq!(verify_legendre(Leg::E, 5.0 * h, 0.9801, 5.0 * e, 1e-12), Ok(()));
    assert_eq!(verify_legendre(Leg::F, 4.0, 0.0, 4.0, 0.0), Ok(()));
    assert_eq!(verify_legendre(Leg::F, 1.0, 1.0, 1f64.tan().asinh(), 1e-15), Ok(()));
    assert_eq!(verify_legendre(Leg::Pi(0.75), -100.0 * std::f64::consts::PI, 0.0, -200.0 * h * 2.0, 1e-10), Ok(()));
    // one period off; the wrong sign of n; m taken for k; a bound too small
    assert_eq!(verify_legendre(Leg::E, 5.0 * h, 0.9801, 3.0 * e, 1e-12), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::Pi(-0.75), -100.0 * std::f64::consts::PI, 0.0, -200.0 * h * 2.0, 1e-10), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::E, h, 0.99, e, 1e-13), Err(Refusal::Wrong));
    assert_eq!(verify_legendre(Leg::E, h, 0.9801, e, 1e-15), Err(Refusal::Wrong));
}
