use crate::error::{finite, Error};
use crate::special::{check_order, leading_coefficient};
use std::f64::consts::PI;

/// Constants of a Fourier transform in `d` dimensions (SPEC.md section 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Norm {
    /// `int f e^(-ik.x) dx`, inverse with `(2 pi)^(-d)`.
    Angular,
    /// `(2 pi)^(-d/2)` in both directions.
    Unitary,
    /// `int f e^(-2 pi i s.x) dx` in both directions.
    Ordinary,
}

/// Which transform; the table is in SPEC.md section 1.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Transform {
    /// `int f(r) J_order(kr) r dr`
    Hankel { order: f64 },
    /// `int f(r) J_order(kr) sqrt(kr) dr`
    HankelSqrt { order: f64 },
    /// `int f(r) j_l(kr) r^2 dr`
    Spherical { l: u32 },
    /// Fourier transform of a radial function in 1, 2 or 3 dimensions.
    Radial { dim: u32, norm: Norm, inverse: bool },
}

/// `F(x) = c k^a int f(r) r^p J_nu(kr) dr` with `k = kscale x`.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Form {
    pub nu: f64,
    pub p: f64,
    pub a: f64,
    pub c: f64,
    pub kscale: f64,
}

impl Transform {
    pub(crate) fn form(self) -> Result<Form, Error> {
        let f = match self {
            Transform::Hankel { order } => Form { nu: order, p: 1.0, a: 0.0, c: 1.0, kscale: 1.0 },
            Transform::HankelSqrt { order } => Form { nu: order, p: 0.5, a: 0.5, c: 1.0, kscale: 1.0 },
            Transform::Spherical { l } => Form { nu: f64::from(l) + 0.5, p: 1.5, a: -0.5, c: (0.5 * PI).sqrt(), kscale: 1.0 },
            Transform::Radial { dim, norm, inverse } => {
                if !(1..=3).contains(&dim) {
                    return Err(Error::Domain("dimension must be 1, 2 or 3"));
                }
                let h = 0.5 * f64::from(dim);
                let two_pi = 2.0 * PI;
                let (c, kscale) = match (norm, inverse) {
                    (Norm::Angular, false) => (two_pi.powf(h), 1.0),
                    (Norm::Angular, true) => (two_pi.powf(-h), 1.0),
                    (Norm::Unitary, _) => (1.0, 1.0),
                    (Norm::Ordinary, _) => (two_pi.powf(h), two_pi),
                };
                Form { nu: h - 1.0, p: h, a: 1.0 - h, c, kscale }
            }
        };
        check_order(f.nu)?;
        Ok(f)
    }
}

impl Form {
    /// At k = 0: `Some((c', p'))` with the value `c' int f r^p' dr`, `None` if the kernel vanishes.
    pub fn at_zero(&self) -> Result<Option<(f64, f64)>, Error> {
        let e = self.a + self.nu;
        if e > 0.0 {
            Ok(None)
        } else if e == 0.0 {
            Ok(Some((finite(self.c * leading_coefficient(self.nu))?, self.p + self.nu)))
        } else {
            Err(Error::Domain("the transform is infinite at k = 0 for this order"))
        }
    }
}
