//! Fixed values: Table 20.1 of Abramowitz and Stegun, and tests/ref.txt (tools/gen_ref.py: 75-digit integration of the equation)
use spf_mathieu::*;
use Parity::{Even, Odd};

fn close(got: f64, want: f64, unit: f64, what: &str) {
    assert!((got - want).abs() <= 1.01 * unit, "{what}: {got} for {want}");
}
/// (r, q, a_r, ce_r(0), ce_r or ce_r' at pi/2, (4q)^(r/2) g_e, (4q)^r f_e), page 748
const EVEN: &[(u32, f64, f64, f64, f64, f64, f64)] = &[
    (0, 5.0, -5.80004602, 4.48001817e-2, 1.3348487, 1.9700900, 1.8613297e-3),
    (0, 25.0, -40.25677955, 2.15863018e-4, 1.6575103, 3.0774391, 4.5309868e-8),
    (2, 5.0, 7.44910974, 7.35294308e-1, -7.2448815e-1, 2.6350989e1, 1.6866579e2),
    (2, 20.0, 1.15428288, 2.86489431e-2, -1.0752932, 1.9820114e2, 4.2995332),
    (10, 5.0, 100.12636922, 1.02599503, -9.7534749e-1, 1.4833254e12, 2.3190977e23),
    (10, 25.0, 103.23020480, 1.15623992, -8.8269192e-1, 1.4011852e12, 2.7185415e23),
    (1, 5.0, 1.85818754, 2.56542879e-1, -3.4690421, 7.2603984, 1.0226346),
    (1, 25.0, -21.31489969, 1.91105151e-3, -7.1067415, 2.8985694e1, 3.3374755e-4),
    (5, 5.0, 25.54997175, 1.12480725, -5.3924861, 4.4307522e4, 5.1127071e8),
    (5, 25.0, 40.05019099, 6.10694310e-1, -7.0598845, 1.7158255e5, 2.0967912e9),
    (15, 5.0, 225.05581248, 1.01129373, 1.5163657e1, 5.5434984e20, 2.0957500e40),
    (15, 25.0, 226.40072004, 1.05980044, 1.5744472e1, 5.3940768e20, 2.1924918e40),
];
/// (r, q, b_r, se_r'(0), se_r' or se_r at pi/2, (4q)^(r/2) g_o, (4q)^r f_o), page 749
const ODD: &[(u32, f64, f64, f64, f64, f64, f64)] = &[
    (2, 5.0, 2.09946045, 7.3316622e-1, -3.6405179, 1.2447488e1, 2.2494808e1),
    (2, 25.0, -21.31486062, 1.6056217e-2, -7.1067719, 3.4499783e1, 3.3375027e-2),
    (10, 10.0, 100.50676946, 9.4404054, -1.0453948e1, 1.6245303e11, 2.3641852e23),
    (1, 5.0, -5.79008060, 1.7467540e-1, 1.3374339, 2.2704176, 3.7406282e-2),
    (1, 25.0, -40.25677898, 2.0443594e-3, 1.6575104, 3.2494550, 4.5309874e-6),
    (5, 5.0, 25.51081605, 4.3395700, 9.0607793e-1, 1.1479321e4, 5.0525720e8),
    (5, 25.0, 28.06276590, 9.6407162e-1, 8.9926833e-1, 4.7647662e4, 2.9414789e8),
    (15, 10.0, 225.22335698, 1.4649860e1, -9.7814235e-1, 3.8360443e19, 2.1075445e40),
];
/// three units in the 8th significant digit, the table's last. (Its last digit is off by up to 2.7 in five of these entries, such as
/// ce_1'(pi/2, 25) = -7.1067415 for -7.10674123529; the integration in check/ confirms ours.)
fn u8(x: f64) -> f64 {
    3.0 * 10f64.powf(x.abs().log10().floor() - 7.0)
}
#[test]
fn abramowitz_stegun_even() {
    for &(r, q, a, c0, c1, g, fe) in EVEN {
        let what = format!("r = {r}, q = {q}");
        close(characteristic_a(r, q).unwrap(), a, 1e-8, &what);
        let w = Mathieu::new(Even, r, q).unwrap();
        assert_eq!(w.eigenvalue(), characteristic_a(r, q).unwrap());
        close(w.angular_degrees(0.0).unwrap().value, c0, u8(c0) / 10.0, &what); // (nine digits)
        let p = w.angular_degrees(90.0).unwrap();
        let (v, zero) = if r % 2 == 0 { (p.value, p.derivative) } else { (p.derivative, p.value) };
        close(v, c1, u8(c1), &what);
        assert_eq!(zero, 0.0);
        // 20.8.12 (DLMF 28.22.1, 28.22.9, 28.22.11): Mc1(0) = c/g, Mc2'(0) = c g, f = -g Mc2(0)/c with c = sqrt(2/pi)
        let c = (2.0 / std::f64::consts::PI).sqrt();
        let v = w.radial().unwrap().at(0.0).unwrap();
        let s = (4.0 * q).powf(r as f64 / 2.0);
        close(c / v.first.value * s, g, u8(g), &what);
        close(v.second.derivative / c * s, g, u8(g), &what);
        close(-v.second.value / v.first.value * s * s, fe, u8(fe), &what);
        assert_eq!(v.first.derivative, 0.0);
    }
}
#[test]
fn abramowitz_stegun_odd() {
    for &(r, q, b, c0, c1, g, fo) in ODD {
        let what = format!("r = {r}, q = {q}");
        close(characteristic_b(r, q).unwrap(), b, 1e-8, &what);
        let w = Mathieu::new(Odd, r, q).unwrap();
        close(w.angular_degrees(0.0).unwrap().derivative, c0, u8(c0), &what);
        let p = w.angular_degrees(90.0).unwrap();
        close(if r % 2 == 0 { p.derivative } else { p.value }, c1, u8(c1), &what);
        let c = (2.0 / std::f64::consts::PI).sqrt();
        let v = w.radial().unwrap().at(0.0).unwrap();
        let s = (4.0 * q).powf(r as f64 / 2.0);
        // Ms1'(0) = c/g, Ms2(0) = -c g, |f| = g Ms2'(0)/c. (The table's f_o are positive; DLMF 28.22.10 gives them the other sign)
        close(c / v.first.derivative * s, g, u8(g), &what);
        close(-v.second.value / c * s, g, u8(g), &what);
        close(v.second.derivative / v.first.derivative * s * s, fo, u8(fo), &what);
        assert_eq!(v.first.value, 0.0);
    }
}
/// The lower tables of the same pages: a_r + 2q - (4r + 2) sqrt q at 1/sqrt q = 0.04, 0.16
#[test]
fn abramowitz_stegun_large_q() {
    for (x, r, even, want) in [
        (0.04, 0, true, -0.25126918),
        (0.04, 1, true, -1.26154161),
        (0.04, 10, true, -58.63500546),
        (0.16, 2, true, -3.45639483),
        (0.04, 1, false, -0.25126918),
        (0.04, 15, false, -114.76358461),
        (0.16, 10, false, -51.32546875),
    ] {
        let s: f64 = 1.0 / x;
        let (v, k) = if even { (characteristic_a(r, s * s), 4.0 * r as f64 + 2.0) } else { (characteristic_b(r, s * s), 4.0 * r as f64 - 2.0) };
        close(v.unwrap() + 2.0 * s * s - k * s, want, 1e-8, &format!("{x} {r} {even}"));
    }
}
fn bits(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
/// Each output is the double nearest to the reference or its neighbour
fn near(got: f64, want: f64, line: &str) {
    let d = (got.to_bits() as i64).wrapping_sub(want.to_bits() as i64).unsigned_abs();
    assert!(d <= 1 || got == want, "{got:e} for {want:e}: {line}");
}
/// Every public function and every output field against tests/ref.txt, the names of SciPy included
#[test]
fn stored_references() {
    let mut seen = [0; 6];
    for l in include_str!("ref.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let p = if t[1] == "e" { Even } else { Odd };
        let (n, q) = (t[2].parse::<u32>().unwrap(), bits(t[3]));
        let m = n as f64;
        let v: Vec<f64> = t[4..].iter().map(|x| bits(x)).collect();
        let go = || false;
        let pair = |w: Pair, i: usize| {
            near(w.value, v[i], l);
            near(w.derivative, v[i + 1], l);
        };
        match t[0] {
            "eig" => {
                near(if p == Even { characteristic_a(n, q) } else { characteristic_b(n, q) }.unwrap(), v[0], l);
                near(if p == Even { scipy::mathieu_a(m, q) } else { scipy::mathieu_b(m, q) }, v[0], l);
                near(Mathieu::with_cancel(p, n, q, &go).unwrap().eigenvalue(), v[0], l);
                if q.abs() < 1e6 {
                    near(RadialMathieu::with_cancel(p, n, q, &go).unwrap().eigenvalue(), v[0], l);
                }
                seen[0] += 1;
            }
            "coef" | "long" => {
                let w = Mathieu::new(p, n, q).unwrap();
                let c = w.coefficients(Some(v.len())).unwrap();
                assert_eq!(c.len(), v.len());
                let mut lists = vec![c, w.coefficients(None).unwrap()];
                if q >= 0.0 {
                    lists.push(if p == Even { scipy::mathieu_even_coef(m, q) } else { scipy::mathieu_odd_coef(m, q) }.unwrap());
                }
                for c in lists {
                    assert!(c.len() >= 6);
                    c.iter().zip(&v).for_each(|(x, y)| near(*x, *y, l));
                    // a shorter list ends where the rest is below 2^-125 of the largest
                    let top = v.iter().fold(0.0, |a: f64, x| a.max(x.abs()));
                    assert!(v.iter().skip(c.len()).all(|x| x.abs() < 2.4e-38 * top), "{l}");
                }
                seen[if t[0] == "coef" { 1 } else { 2 }] += 1;
            }
            "ang" => {
                pair(Mathieu::new(p, n, q).unwrap().angular(v[0]).unwrap(), 1);
                seen[3] += 1;
            }
            "deg" => {
                pair(Mathieu::new(p, n, q).unwrap().angular_degrees(v[0]).unwrap(), 1);
                pair(if p == Even { scipy::mathieu_cem(m, q, v[0]) } else { scipy::mathieu_sem(m, q, v[0]) }, 1);
                seen[4] += 1;
            }
            _ => {
                let r = RadialMathieu::new(p, n, q).unwrap();
                for w in [r.at(v[0]).unwrap(), r.at_with_cancel(v[0], &go).unwrap()] {
                    pair(w.first, 1);
                    pair(w.second, 3);
                }
                if q > 0.0 {
                    let (a, b) = if p == Even {
                        (scipy::mathieu_modcem1(m, q, v[0]), scipy::mathieu_modcem2(m, q, v[0]))
                    } else {
                        (scipy::mathieu_modsem1(m, q, v[0]), scipy::mathieu_modsem2(m, q, v[0]))
                    };
                    pair(a, 1);
                    pair(b, 3);
                }
                seen[5] += 1;
            }
        }
    }
    assert!(seen == [32, 21, 7, 206, 189, 208], "{seen:?}");
}
/// The bound of SPEC.md, |error| <= 0.51 eps |w| + 2^-60 S, where the relative error is larger. Values of check/mathref.py
/// (300 bits); both reviews of round 1 found the same ones with references of their own
#[test]
fn absolute_bound() {
    let ok = |got: f64, want: f64, size: f64| {
        let bound = 0.51 * f64::EPSILON * want.abs() + size * 0.5f64.powi(60);
        assert!((got - want).abs() <= bound, "{got:e} for {want:e}");
    };
    // doubles next to zeros: value and derivative; the amplitude is about 1, and so is S
    for (p, n, q, z, w, d) in [
        (Odd, 57, -1372.5029981167525, 0.07920706122505643, -1.428674561678891e-17, 63.36702489853162),
        (Odd, 58, 24.09942185407012, 0.054556269923069514, 3.2251093438751485e-17, -57.79194086138277),
        (Even, 39, 146.70146485767972, 0.044700531063941895, 1.5207201778465834e-17, -36.938724075501774),
    ] {
        let v = Mathieu::new(p, n, q).unwrap().angular(z).unwrap();
        near(v.derivative, d, "slope");
        ok(v.value, w, 1.0);
    }
    // Mc2(0) and Mc2'(0) for (n, h): the first is exponentially small beside the second, S = |Mc2'(0)|/k with k < 2h
    for (n, h, w, d) in [(1, 20.0, -3.252330722705267e-32, 4.949468726657985), (1, 40.0, -1.1766169584668555e-66, 7.0688414430752395), (3, 40.0, -7.7576729736236295e-62, 6.9767088556931025)] {
        let v = RadialMathieu::new(Even, n, h * h).unwrap().at(0.0).unwrap().second;
        near(v.derivative, d, "derivative");
        ok(v.value, w, 0.5 * d / h);
    }
}
/// Characteristic values and coefficients next to their own zeros as functions of q, where 0.51 eps doesn't hold: the bounds of
/// SPEC.md, 0.51 eps |a| + 2^-100 (n^2 + 2|q|), and 0.51 eps |c| + 2^-100. Values of tools/accuracy.py (`eigen_reference`, 1000 bits)
/// and of check/mathref.py (420 bits)
#[test]
fn next_to_zeros_in_q() {
    let ok = |got: f64, want: f64, size: f64| {
        let bound = 0.51 * f64::EPSILON * want.abs() + size * 0.5f64.powi(100);
        assert!((got - want).abs() <= bound, "{got:e} for {want:e}");
    };
    for (p, n, q, want) in [
        (Even, 12, 536.9414579841002, -2.9532542828384568e-15),
        (Even, 91, 28780.204861298815, -2.3045295116038036e-14),
        (Even, 58, -11764.11995997154, 1.0243791483090683e-14),
        (Odd, 21, -1588.844930587662, 1.867015958343379e-14),
        (Odd, 945, 3066608.5592980552, -3.3695657344265086e-11),
    ] {
        let v = if p == Even { characteristic_a(n, q) } else { characteristic_b(n, q) };
        ok(v.unwrap(), want, (n * n) as f64 + 2.0 * q.abs());
    }
    for (p, n, q, k, want) in [
        (Odd, 25, -330.5691071541063, 8, 7.099581347971274e-18),
        (Odd, 16, -466.7804290066472, 6, -5.361716493943119e-18),
        (Even, 22, 399.5921762249928, 7, -1.3597633793956043e-17),
    ] {
        ok(Mathieu::new(p, n, q).unwrap().coefficients(Some(k + 1)).unwrap()[k], want, 1.0);
    }
}
/// The weak spot of SPEC.md at moderate q: Mc2_4(0) and Ms2'_15(0), exponentially small beside Mc2'_4(0) and Ms2_15(0).
/// Values of check/mathref.py (300 bits)
#[test]
fn weak_spot() {
    let v = RadialMathieu::new(Even, 4, 313.7805494026626).unwrap().at(0.0).unwrap();
    near(v.first.value, 0.1438605260787227, "Mc1");
    near(v.second.derivative, 4.425256807549926, "Mc2'");
    assert!((v.second.value + 2.1915490764293238e-22).abs() <= 0.5f64.powi(60) * 4.4 / 36.0);
    let v = RadialMathieu::new(Odd, 15, 2174.4795555030946).unwrap().at(0.0).unwrap();
    near(v.first.derivative, 7.052047791319424, "Ms1'");
    near(v.second.value, -0.09027445519459123, "Ms2");
    assert!((v.second.derivative - 3.641081481622313e-50).abs() <= 0.5f64.powi(60) * 0.09 * 93.0);
}
/// Subnormal arguments, where se_n(z) = z se_n'(0): the reduced angle is right to two units of 2^-1074, so a value is off by
/// that times the slope, which can be hundreds of eps of a normal double (SPEC.md). From 1e-305 radians on it is right again
#[test]
fn subnormal_arguments() {
    let unit = f64::from_bits(1);
    for (n, q, z, slope, want) in [(2, -20.0, unit, 6.490752224037, 3.2e-323), (1500, 1e4, 1e-310, 1496.6518336111355, 1.496651833611131e-307)] {
        let v = Mathieu::new(Odd, n, q).unwrap().angular(z).unwrap();
        assert!((v.derivative / slope - 1.0).abs() < 1e-12);
        assert!((v.value - want).abs() <= 2.0 * slope * unit, "{:e}", v.value);
    }
    let v = Mathieu::new(Odd, 1500, 1e4).unwrap().angular(1e-305).unwrap();
    near(v.value, 1.4966518336111355e-302, "1e-305");
}
#[test]
fn limits() {
    assert_eq!((MAX_ORDER, MAX_Q, MIN_RADIAL_Q, MAX_COEFFICIENTS), (1 << 26, 2f64.powi(49), 1e-250, 1 << 25));
    let text = [Error::Nan, Error::Order, Error::Parameter, Error::Argument, Error::Count, Error::Cancelled, Error::NoConvergence];
    let want = ["NaN", "order", "q is", "z is", "coefficients", "cancelled", "internal"];
    assert!(text.iter().zip(want).all(|(e, w)| e.to_string().contains(w)));
}
/// Orders and |q| beyond 10,000 and 1e8, the limits of an earlier version. The values: Newton's method on the pivots of the cut
/// matrix and the Fourier sum, both with 200 bits; the order by LAPACK's count of the eigenvalues
#[test]
fn large_orders_and_parameters() {
    for (p, n, q, z, a, w, d) in [
        (Odd, 1_000_001, 1e9, 0.7, 1000002500000.1562, 0.8043102820559889, 594251.6546769944),
        (Even, 3, 1e10, 1.5705, -19998600006.250027, -4.476576051831746, 14483.654276268173),
        (Odd, 8, -2e10, 0.002, -39995757387.56307, -9.576155811146636, -14342.735515672144),
        (Even, 99_999, 2e9, 0.9, 10202399051.278406, 0.021679324434068427, 101569.67880615793),
        (Even, 300_000, -4e9, 1.2, 90088943856.36693, -0.8477241891688085, 162660.53702314958),
        (Odd, 12_345, 3e8, 0.8, 170068031.62885875, 1.1748267231255256, 10684.946164991545),
    ] {
        let m = Mathieu::new(p, n, q).unwrap();
        near(m.eigenvalue(), a, "eigenvalue");
        let v = m.angular(z).unwrap();
        near(v.value, w, "w");
        near(v.derivative, d, "w'");
    }
    // refused in an earlier version of the bound on the search for the divisor row
    assert!(RadialMathieu::new(Odd, 31565, 1.6301444400023228e8).unwrap().at(0.870066691207253).is_ok());
}
