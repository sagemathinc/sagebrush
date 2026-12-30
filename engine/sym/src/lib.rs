//! sagebrush-sym: a symbolic expression engine for the Sagebrush Sage
//! layer (clean-room, MIT OR Apache-2.0): canonical expressions with
//! automatic simplification, Sage-compatible printing and LaTeX, and the
//! calculus on them.

pub mod api;
mod certified;
pub mod definite;
pub mod diff;
pub mod err;
pub mod eval;
pub mod expand;
pub mod expr;
pub mod func;
pub mod gruntz;
mod infarith;
pub mod integrate;
pub mod interval;
pub mod domain;
pub mod limit;
pub mod num;
pub mod ode;
pub mod ops;
pub mod order;
pub mod parse;
pub mod poly;
pub mod mpoly;
pub mod mpc;
pub mod mpnum;
pub mod print;
pub mod qpoly;
pub mod rewrite;
pub mod ratint;
pub mod series;
pub mod simplify;
pub mod solve;
pub mod special;
pub mod zero;

pub use err::{catch, SymError};
pub use expr::Expr;
pub use parse::parse;
pub use print::{to_latex, to_string};
