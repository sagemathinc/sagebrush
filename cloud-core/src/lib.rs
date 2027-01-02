//! Browser volume format and operations. The only I/O is an asynchronous
//! fetch supplied by the caller: of a whole object, `<key>`, or of the bytes
//! from a to b of one, both included, `<key>#<a>-<b>`. No filesystem or
//! transport.
mod commands;
mod crypto;
mod keys;
mod pack;
mod tree;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use commands::{Handle, Step};
pub use crypto::{Kdf, Key};
pub use pack::{Object, Staged};
use sha2::{Digest, Sha256};
pub use tree::{Added, Change, Piece, Pieces, Repo};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub enum Error {
    BadKey,
    // A list of pieces that isn't the file it is said to be, or a pack of them still open.
    BadPieces,
    OtherIndex,
    CorruptBlob,
    MissingBlob,
    // Sealed with another key of the volume than it should be, or with one that isn't known here.
    OtherKey,
    TooLarge,
    Unsupported,
    WeakKey,
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::CorruptBlob
    }
}
pub type Result<T> = std::result::Result<T, Error>;

pub trait Fetch: AsyncFnMut(String) -> Result<Vec<u8>> {}
impl<T: AsyncFnMut(String) -> Result<Vec<u8>>> Fetch for T {}

pub fn hash(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}
fn valid_id(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
