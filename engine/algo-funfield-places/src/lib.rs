//! engine/funfield (function fields over finite fields: places, curves over them) as a pack.  The crate itself has threads
//! as a feature, which a kernel's module doesn't have.  Its long loops ask for Stop by engine/interrupt, as algohost has it.

pub use sagebrush_funfield::*;
