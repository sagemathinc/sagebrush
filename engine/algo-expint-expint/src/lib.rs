//! spf.expint: E1, Ei, E_n, E_p, Si, Ci, Shi, Chi, li for real and complex arguments. See SPEC.md.
mod complex;
mod dd;
mod real;
#[rustfmt::skip]
mod tables;
mod users;
pub use complex::{chi_c, ci_c, e1_c, ei_c, en, en_scaled, ep, ep_c, ep_scaled, li_c, shi_c, shichi_c, si_c, sici_c, ssi_c, C64, P_MIN};
pub use real::{chi, ci, e1, e1_scaled, ei, ei_scaled, li, shi, shichi, si, sici, ssi};
pub use users::{matlab, r, scipy};
