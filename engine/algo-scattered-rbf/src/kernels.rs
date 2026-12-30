//! The nine kernels, as functions of s^2 = e^2 |x - y|^2 (no square root where none is needed).

use crate::eft::{dd_mul, dd_sqrt};

/// A radial kernel phi(s), s = e r. The signs make each one (conditionally) positive definite.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kernel {
    /// -s
    Linear,
    /// s^2 log s, 0 at 0
    ThinPlate,
    /// s^3
    Cubic,
    /// -s^5
    Quintic,
    /// -sqrt(1 + s^2)
    Multiquadric,
    /// 1/sqrt(1 + s^2)
    InverseMultiquadric,
    /// 1/(1 + s^2)
    InverseQuadratic,
    /// exp(-s^2)
    Gaussian,
    /// (1 - s)^4 (4 s + 1) for s < 1, else 0; positive definite for d <= 3
    WendlandC2,
}

impl Kernel {
    pub const ALL: [Kernel; 9] = [
        Kernel::Linear,
        Kernel::ThinPlate,
        Kernel::Cubic,
        Kernel::Quintic,
        Kernel::Multiquadric,
        Kernel::InverseMultiquadric,
        Kernel::InverseQuadratic,
        Kernel::Gaussian,
        Kernel::WendlandC2,
    ];

    /// The smallest polynomial degree with which every admissible problem is uniquely solvable (SPEC.md, Theorem 1).
    pub fn min_degree(self) -> i32 {
        match self {
            Kernel::Linear | Kernel::Multiquadric => 0,
            Kernel::ThinPlate | Kernel::Cubic => 1,
            Kernel::Quintic => 2,
            _ => -1,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Kernel::Linear => "linear",
            Kernel::ThinPlate => "thin_plate_spline",
            Kernel::Cubic => "cubic",
            Kernel::Quintic => "quintic",
            Kernel::Multiquadric => "multiquadric",
            Kernel::InverseMultiquadric => "inverse_multiquadric",
            Kernel::InverseQuadratic => "inverse_quadratic",
            Kernel::Gaussian => "gaussian",
            Kernel::WendlandC2 => "wendland_c2",
        }
    }

    pub fn from_name(name: &str) -> Option<Kernel> {
        Kernel::ALL.into_iter().find(|k| k.name() == name)
    }

    /// Whether phi is s^p (or s^2 log s): then a tiny e |x - y| makes all of K tiny.
    pub(crate) fn homogeneous(self) -> bool {
        matches!(self, Kernel::Linear | Kernel::ThinPlate | Kernel::Cubic | Kernel::Quintic)
    }

    /// phi(s) computed by `scaled_dist2` and `apply` in d dimensions is within rounding(d) u W of the exact one, W the
    /// largest |phi| of the matrix (thin plate: plus the largest s^2). Derivation in SPEC.md, "The bound in the
    /// report"; the numbers there are rounded up, and 1 is added for the terms in u^2.
    pub(crate) fn rounding(self, d: usize) -> f64 {
        let d = d as f64;
        1.0 + match self {
            Kernel::Linear => 0.5 * d + 3.0,
            Kernel::ThinPlate => d + 7.0,
            Kernel::Cubic => 1.5 * d + 8.0,
            Kernel::Quintic => 2.5 * d + 13.0,
            Kernel::Multiquadric => 0.5 * d + 3.5,
            Kernel::InverseMultiquadric => 0.2 * d + 3.3,
            Kernel::InverseQuadratic => 0.25 * d + 3.0,
            Kernel::Gaussian => 0.37 * d + 3.5,
            Kernel::WendlandC2 => 0.35 * d + 11.1,
        }
    }

    /// Whether phi is -s, s^3 or -s^5: then [`Kernel::power`] gives it in twice the working precision.
    pub(crate) fn is_power(self) -> bool {
        matches!(self, Kernel::Linear | Kernel::Cubic | Kernel::Quintic)
    }

    /// phi(s) from the pair s^2, for the three powers.
    #[inline(always)]
    pub(crate) fn power(self, t: (f64, f64)) -> (f64, f64) {
        let s = dd_sqrt(t);
        match self {
            Kernel::Cubic => dd_mul(t, s),
            Kernel::Quintic => {
                let (h, l) = dd_mul(dd_mul(t, t), s);
                (-h, -l)
            }
            _ => (-s.0, -s.1),
        }
    }

    /// Replaces each s^2 by phi(s).
    pub(crate) fn apply(self, v: &mut [f64]) {
        fn map(v: &mut [f64], f: impl Fn(f64) -> f64) {
            v.iter_mut().for_each(|x| *x = f(*x));
        }
        match self {
            Kernel::Linear => map(v, |t| -t.sqrt()),
            Kernel::ThinPlate => map(v, |t| if t == 0.0 { 0.0 } else { 0.5 * t * t.ln() }),
            Kernel::Cubic => map(v, |t| t * t.sqrt()),
            Kernel::Quintic => map(v, |t| -(t * t * t.sqrt())),
            Kernel::Multiquadric => map(v, |t| -(1.0 + t).sqrt()),
            Kernel::InverseMultiquadric => map(v, |t| 1.0 / (1.0 + t).sqrt()),
            Kernel::InverseQuadratic => map(v, |t| 1.0 / (1.0 + t)),
            Kernel::Gaussian => map(v, |t| (-t).exp()),
            Kernel::WendlandC2 => map(v, |t| {
                if t < 1.0 {
                    let s = t.sqrt();
                    let w = (1.0 - s) * (1.0 - s);
                    w * w * (4.0 * s + 1.0)
                } else {
                    0.0
                }
            }),
        }
    }

    /// Replaces each s^2 by psi(s) = phi'(s)/s. At s = 0 the thin plate's psi is infinite but psi(s) s -> 0: 0 is
    /// put there. The linear kernel has no derivative at 0: -infinity is put there and the caller refuses it.
    pub(crate) fn apply_psi(self, v: &mut [f64]) {
        fn map(v: &mut [f64], f: impl Fn(f64) -> f64) {
            v.iter_mut().for_each(|x| *x = f(*x));
        }
        match self {
            Kernel::Linear => map(v, |t| if t == 0.0 { f64::NEG_INFINITY } else { -1.0 / t.sqrt() }),
            Kernel::ThinPlate => map(v, |t| if t == 0.0 { 0.0 } else { t.ln() + 1.0 }),
            Kernel::Cubic => map(v, |t| 3.0 * t.sqrt()),
            Kernel::Quintic => map(v, |t| -5.0 * (t * t.sqrt())),
            Kernel::Multiquadric => map(v, |t| -1.0 / (1.0 + t).sqrt()),
            Kernel::InverseMultiquadric => map(v, |t| -1.0 / ((1.0 + t) * (1.0 + t).sqrt())),
            Kernel::InverseQuadratic => map(v, |t| -2.0 / ((1.0 + t) * (1.0 + t))),
            Kernel::Gaussian => map(v, |t| -2.0 * (-t).exp()),
            Kernel::WendlandC2 => map(v, |t| {
                if t < 1.0 {
                    let w = 1.0 - t.sqrt();
                    -20.0 * (w * w * w)
                } else {
                    0.0
                }
            }),
        }
    }
}

/// out[i] = sum_t (e (x_t - c_ti))^2, summed in the order t = 0..d. `cols` holds the centres coordinate by coordinate
/// (`stride` apart), of which the first out.len() are used. Symmetric in x and the centre, bit for bit.
pub(crate) fn scaled_dist2(x: &[f64], cols: &[f64], stride: usize, e: f64, out: &mut [f64]) {
    out.fill(0.0);
    for (&xt, col) in x.iter().zip(cols.chunks_exact(stride.max(1))) {
        for (o, &c) in out.iter_mut().zip(col) {
            let s = e * (xt - c);
            *o += s * s;
        }
    }
}
