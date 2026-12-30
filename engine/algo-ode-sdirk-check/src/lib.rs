//! Independent checks for ode-sdirk; shares no code with it.
//! [`tableau`]: the coefficients in exact arithmetic. [`path`]: every step of a run against Radau IIA of order 5.

pub mod path;
pub mod tableau;
