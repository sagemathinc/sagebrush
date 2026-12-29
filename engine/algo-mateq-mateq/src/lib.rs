//! Matrix equations (see SPEC.md): Sylvester AX + XB = C, Stein AXB - X + C = 0, the continuous and discrete
//! Lyapunov equations, and the stabilizing solutions of the algebraic Riccati equations CARE and DARE.
//! All matrices are column-major with leading dimension equal to the number of rows.

mod acc;
mod care;
mod dare;
mod dense;
mod linear;
mod reorder;
mod riccati;
mod trisyl;
mod types;

pub use care::{care, zcare};
pub use dare::{dare, zdare};
pub use eig_dense::{never, Cancel, C64};
pub use linear::{dlyap, lyap, stein, sylvester, zdlyap, zlyap, zstein, zsylvester, Linear};
pub use riccati::{Riccati, RiccatiInput};
pub use types::{Error, Which};
