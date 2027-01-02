//! The larger questions about permutation groups (engine/group/src/ask.rs) for a module of their own: the numbers of a call
//! read as permutations.
pub use sagebrush_group::ask::{ask, With, QUESTIONS};
pub use sagebrush_group::{Group, Perm};
#[cfg(target_arch = "wasm32")]
pub use sagebrush_group::memory::{on_reserve, NO_ROOM};

/// Permutations of 0..n one after the other: `count` of them.
pub fn perms(n: usize, count: usize, images: &[u32]) -> Result<Vec<Perm>, String> {
    if n.checked_mul(count) != Some(images.len()) {
        return Err("permutations are lists of images".into());
    }
    (0..count).map(|i| Perm::from_images(images[i * n..(i + 1) * n].to_vec())).collect()
}

/// The answer as JSON, or an error's words.
pub fn answer(what: &str, n: usize, gens: Vec<Perm>, with: With) -> Result<String, String> {
    ask(&Group::new(n, gens)?, what, with)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers() {
        let s4 = || perms(4, 2, &[1, 2, 3, 0, 1, 0, 2, 3]).unwrap();
        assert_eq!(answer("class_index", 4, s4(), With { g: perms(4, 1, &[0, 1, 2, 3]).unwrap().pop(), ..With::default() }).unwrap(), "0");
        assert!(answer("sylow", 4, s4(), With { p: Some(2), ..With::default() }).unwrap().ends_with("\"order\":\"8\"}]"));
        assert_eq!(answer("sylow", 4, s4(), With { p: Some(4), ..With::default() }).unwrap_err(), "p must be a prime");
        assert_eq!(answer("class_members", 4, s4(), With::default()).unwrap_err(), "missing g");
        assert_eq!(answer("chief_series", 0, vec![], With::default()).unwrap(), "[{\"gens\":[],\"order\":\"1\"}]");
        assert!(perms(3, 1, &[0, 1]).is_err() && perms(3, 1, &[0, 1, 1]).is_err());
    }
}
