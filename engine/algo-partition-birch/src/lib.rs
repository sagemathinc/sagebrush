//! BIRCH clustering-feature tree (Zhang, Ramakrishnan, Livny 1996) with the numerically
//! stable BETULA features (Lang, Schubert 2020). See SPEC.md.

mod cf;
mod error;
mod input;
mod nearest;
mod parts;
mod tree;
mod ward;

pub use cf::{Cf, FeatureForm};
pub use error::BirchError;
pub use input::{Points, MAX_ABS, MAX_WEIGHT, MIN_WEIGHT};
pub use nearest::nearest_means;
pub use parts::Parts;
pub use tree::{Entry, Global, LeafEntry, LimitedReport, Node, Params, Tree, MAX_ROUNDS};
pub use ward::{ward_labels, ward_labels_low, MAX_SIZE};

/// A cancel callback that never cancels.
pub fn never() -> bool {
    false
}
