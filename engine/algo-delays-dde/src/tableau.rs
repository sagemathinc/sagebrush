//! The (2,3) pair of Bogacki and Shampine, derived by scripts/tableau.py: nodes 0, 1/2, 3/4, 1 and
//! a = (1/2), (0, 3/4), (2/9, 1/3, 4/9); the last stage is the first of the next step.

pub(crate) const B: [f64; 3] = [2.0 / 9.0, 1.0 / 3.0, 4.0 / 9.0];
/// b - bhat: the weights of the error estimate.
pub(crate) const E: [f64; 4] = [-5.0 / 72.0, 1.0 / 12.0, 1.0 / 9.0, -1.0 / 8.0];
/// The weights of the second estimate (SPEC.md, Method 5): the only combination of the first three stages that is 0 for slopes linear in t, scaled so
/// that for y' = A y it is (hA)^3 y / 48 up to sign, the first term of the other one, (hA)^3 (1 + hA) y / 48.
pub(crate) const E2: [f64; 3] = [-1.0 / 36.0, 1.0 / 12.0, -1.0 / 18.0];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn order_conditions() {
        let c = [0.0f64, 0.5, 0.75, 1.0];
        let b = [B[0], B[1], B[2], 0.0];
        let s = |w: &[f64; 4], p: i32| w.iter().zip(c).map(|(w, c)| w * c.powi(p)).sum::<f64>();
        for (p, want) in [(0, 1.0), (1, 0.5), (2, 1.0 / 3.0)] {
            assert!((s(&b, p) - want).abs() < 1e-15);
        }
        assert!((B[2] * 0.75 * 0.5 - 1.0 / 6.0).abs() < 1e-15);
        // the second estimate: 0 for constant and linear slopes; and both for y' = z y, h = 1, y = 1
        let e2 = [E2[0], E2[1], E2[2], 0.0];
        assert!(s(&e2, 0).abs() < 1e-15 && s(&e2, 1).abs() < 1e-15 && s(&e2, 2).abs() > 1e-3);
        for i in -30..=10 {
            let z = 0.1 * i as f64;
            let k1 = z;
            let k2 = z * (1.0 + 0.5 * k1);
            let k3 = z * (1.0 + 0.75 * k2);
            let k4 = z * (1.0 + B[0] * k1 + B[1] * k2 + B[2] * k3);
            let of = |w: &[f64; 4]| w[0] * k1 + w[1] * k2 + w[2] * k3 + w[3] * k4;
            assert!((of(&e2).abs() - z.abs().powi(3) / 48.0).abs() < 1e-15);
            assert!((of(&E).abs() - (z.powi(3) * (1.0 + z)).abs() / 48.0).abs() < 1e-15);
        }
        // the second-order formula: its order conditions, and not those of order 3
        assert!(s(&E, 0).abs() < 1e-15 && s(&E, 1).abs() < 1e-15 && s(&E, 2).abs() > 1e-2);
    }
}
