// SPDX-License-Identifier: MIT OR Apache-2.0
//! Flammer's tables as printed in Abramowitz and Stegun, chapter 21 (tables 21.1 to 21.4), read from the page images.
use spf_spheroidal::*;

fn near(got: f64, printed: f64, unit: f64, what: &str) {
    assert!((got - printed).abs() <= unit, "{what}: {got} printed {printed}");
}

/// Table 21.1, oblate, lambda_0n(-ic), page 761: c^2, n = 0 .. 4.
#[test]
fn eigenvalues_oblate() {
    for (c2, row) in [
        (1.0, [-0.348602, 1.393206, 5.486800, 11.492120, 19.495276]),
        (4.0, [-1.594493, -0.505243, 4.091509, 10.003863, 18.002228]),
        (9.0, [-4.343292, -3.899400, 2.251269, 7.611465, 15.585448]),
        (16.0, [-9.150793, -9.025710, 0.221407, 4.339082, 12.372144]),
    ] {
        let c = f64::sqrt(c2);
        let seq = obl_cv_seq(0, 4, c).unwrap();
        assert_eq!(seq.len(), 5);
        for (n, want) in row.iter().enumerate() {
            near(seq[n], *want, 1.1e-6, "21.1");
            assert_eq!(obl_cv(0, n as i64, c), Ok(seq[n]));
        }
    }
    // the second half of the table: lambda/c^2 at c = 10 and 100
    for (c, row) in [(10.0, [-0.810279, -0.810279, -0.454896, -0.454839]), (100.0, [-0.980100, -0.980100, -0.940503, -0.940503])] {
        for (v, want) in obl_cv_seq(0, 3, c).unwrap().iter().zip(row) {
            near(v / (c * c), want, 1.1e-6, "21.1");
        }
    }
}

/// Table 21.1, prolate, lambda_0n(c), page 760: c^2 = 1, 4, 9, n = 0, 1.
#[test]
fn eigenvalues_prolate() {
    for (c, a, b) in [(1.0, 0.319000, 2.593084), (2.0, 1.127734, 4.287128), (3.0, 2.136732, 6.820888)] {
        let seq = pro_cv_seq(0, 1, c).unwrap();
        near(seq[0], a, 1.1e-6, "21.1");
        near(seq[1], b, 1.1e-6, "21.1");
        assert_eq!(pro_cv_seq(1, 1, c).unwrap(), [pro_cv(1, 1, c).unwrap()]);
    }
}

/// Table 21.2, oblate, page 767: (m, n, c, x, S).
#[test]
fn angular_oblate() {
    for (m, n, c, x, s) in [
        (0, 0, 1.0, 0.5, 1.044), (0, 0, 5.0, 1.0, 34.48), (0, 1, 3.0, 0.8, 1.425), (0, 2, 2.0, 0.3, -0.4052), (0, 2, 5.0, 1.0, 1.132),
        (0, 3, 4.0, 0.5, -0.6270), (1, 1, 5.0, 0.9, 4.651), (1, 2, 1.0, 0.6, 1.478), (1, 3, 3.0, 0.4, -0.6502), (2, 2, 4.0, 0.7, 2.966),
        (2, 3, 5.0, 0.8, 11.21), (2, 3, 2.0, 1.0, 0.0),
    ] {
        let v = obl_ang1(m, n, c, x).unwrap().value;
        let unit = if v.abs() < 1.0 { 1.5e-4 } else if v.abs() < 10.0 { 1.5e-3 } else { 1.5e-2 };
        near(v, s, unit, &format!("21.2 {m} {n} {c} {x}"));
    }
}

/// Table 21.3, prolate radial functions, page 768: (m, n, c, x, R1, R2), entries that are right to one unit of the last
/// printed digit. Many of the table's R2 are not: `check/flammer.py` compares all entries with src/ and with
/// check/reference.py, which agree with each other everywhere. Two of the wrong ones are below with their true values.
#[test]
fn radial_prolate() {
    for (m, n, c, x, r1, r2) in [
        (0, 0, 1.0, 1.005, 0.9468, -2.838), (0, 0, 2.0, 1.020, 0.8077, -0.8020), (0, 1, 1.0, 1.020, 0.3190, -4.801), (0, 1, 4.0, 1.044, 0.5162, -0.1534),
        (0, 2, 1.0, 1.005, 0.04470, -35.93), (0, 3, 4.0, 1.005, 0.2107, -2.043), (1, 1, 1.0, 1.044, 0.09716, -4.734), (1, 2, 3.0, 1.020, 0.09296, -1.751),
        (1, 3, 1.0, 1.020, 1.577e-3, -249.1), (2, 2, 1.0, 1.005, 6.612e-4, -375.0), (2, 2, 4.0, 1.020, 0.03616, -1.843), (2, 3, 2.0, 1.005, 7.128e-4, -172.8),
        (2, 3, 5.0, 1.044, 0.06657, -0.8409), (2, 3, 1.0, 1.077, 1.596e-3, -127.9),
    ] {
        near(pro_rad1(m, n, c, x).unwrap().value / r1, 1.0, 5e-4, "21.3 R1");
        near(pro_rad2(m, n, c, x).unwrap().value / r2, 1.0, 5e-4, "21.3 R2");
    }
    near(pro_rad2(0, 1, 5.0, 1.077).unwrap().value, 0.15717657262939375, 1e-16, "21.3");
    near(pro_rad2(1, 2, 5.0, 1.005).unwrap().value, -1.177591594525367, 1e-15, "21.3");
}

/// Table 21.4, oblate radial functions, page 769: (m, n, c, x, R1, R2), entries chosen as above.
#[test]
fn radial_oblate() {
    for (m, n, c, x, r1, r2) in [
        (0, 0, 0.8, 0.0, 0.93168, -1.7002), (0, 0, 1.0, 0.75, 0.81032, -0.44277), (0, 0, 2.0, 0.75, 0.39526, 0.22634), (0, 1, 0.5, 0.0, 0.0, -12.120),
        (0, 1, 2.0, 0.75, 0.33765, -0.34641), (0, 2, 1.0, 0.0, 0.022868, -18.068), (0, 2, 2.5, 0.75, 0.25730, -0.39702), (1, 1, 1.5, 0.0, 0.41708, -1.4980),
        (1, 1, 2.0, 0.75, 0.46553, -0.23210), (1, 2, 0.8, 0.75, 0.037974, -5.6543), (1, 3, 1.0, 0.0, 1.9166e-3, -157.21), (1, 3, 2.5, 0.75, 0.10193, -0.69734),
        (2, 2, 0.2, 0.0, 2.6602e-3, -1109.3), (2, 2, 1.5, 0.75, 0.18562, -1.0939),
    ] {
        let v = obl_rad1(m, n, c, x).unwrap().value;
        near(v, r1, 1.1e-4 * r1.abs(), "21.4 R1");
        near(obl_rad2(m, n, c, x).unwrap().value / r2, 1.0, 1.1e-4, "21.4 R2");
    }
}
