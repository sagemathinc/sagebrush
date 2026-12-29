//! Strong rank-revealing QR (Gu and Eisenstat), interpolative and CUR decompositions, real and complex. See SPEC.md.
//!
//! ```
//! use strong_rrqr::{interp, Mat, Options, Pick};
//! // the third column is the sum of the first two
//! let a = Mat::from_row_major(3, 3, &[1.0, 0.0, 1.0, 0.0, 2.0, 2.0, 3.0, 1.0, 4.0]).unwrap();
//! let d = interp(&a, Pick::Tol(1e-12), Options::default(), &|| false).unwrap();
//! assert_eq!(d.k, 2);
//! assert!(d.error.rel < 1e-15 && d.t.data().iter().all(|x| x.abs() <= 2.0));
//! ```

mod core;
mod cur;
pub mod front;
mod house;
mod id;
mod qrcp;
mod residual;
mod rng;
mod scalar;
mod tri;
mod types;

pub use crate::core::{strong_rrqr, Options, Pick, Quality, StrongRrqr};
pub use cur::{cur, Cur};
pub use id::{interp, interp_random, interp_rows, skeleton, Error, Interp, RowInterp, Skeleton};
pub use scalar::Scalar;
pub use types::{Mat, RqError, C64, MAX_ELEMS};
