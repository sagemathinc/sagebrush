//! QR with column pivoting, the complete orthogonal decomposition and minimum-norm least squares, real and complex. See SPEC.md.
//!
//! ```
//! use cod_lstsq::{lstsq_min_norm, Mat, RankRule};
//! let a = Mat::from_row_major(2, 2, &[1.0, 1.0, 1.0, 1.0]).unwrap();
//! let b = Mat::new(2, 1, vec![1.0, 3.0]).unwrap();
//! let (s, rank) = lstsq_min_norm(&a, &b, RankRule::default_for(2, 2), &|| false).unwrap();
//! assert_eq!(rank.rank, 1);
//! assert!(s.x.data().iter().all(|x| (x - 1.0).abs() < 1e-15));
//! ```

mod cod;
pub mod front;
mod house;
mod limited;
mod qrcp;
mod rank;
mod scalar;
mod svdjoin;
mod types;
mod tz;

pub use cod::{cod, lstsq_min_norm, qr_pivoted, Cod, PivotedQr, Rank, RankRule, Solution};
pub use scalar::Scalar;
pub use svdjoin::{lstsq_from_svd, SvdInput, SvdRule, SvdSolution};
pub use types::{LsError, Mat, C64};
