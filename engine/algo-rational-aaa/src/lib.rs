//! AAA rational approximation (Nakatsukasa, Sete, Trefethen 2018) in barycentric form, with poles, residues and zeros.
//! See SPEC.md for definitions, conventions and what is guaranteed.
//!
//! ```
//! use aaa::{aaa, never, Options};
//! let z: Vec<f64> = (0..100).map(|i| -1.0 + i as f64 / 50.0).collect();
//! let f: Vec<f64> = z.iter().map(|x| 1.0 / (x - 1.5)).collect();
//! let fit = aaa(&z, &f, Options::default(), &never)?;
//! assert!(fit.converged);
//! let poles = fit.r.poles(&never)?;
//! assert!((poles.list[0].value.re - 1.5).abs() < 1e-12);
//! # Ok::<(), aaa::AaaError>(())
//! ```

mod double;
mod fit;
mod front;
mod qz;
mod rational;
mod roots;
mod scalar;
mod smallest;
mod types;

pub use fit::{aaa, clean_up, CleanUp, Fit};
pub use front::{scipy_options, scipy_samples};
pub use rational::{Rational, Value};
pub use roots::{Pole, Poles, Zero, Zeros};
pub use scalar::{Scalar, C64};
pub use types::{never, AaaError, Cancel, Options};
