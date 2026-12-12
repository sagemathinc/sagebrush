//! sb cloud in the browser (prototype): the two synchronous steps a lazy file system needs to read a restic
//! repository: open a blob (restic's AES-256-CTR with a Poly1305-AES MAC) and decompress it (zstd). All I/O stays in
//! JavaScript (fetch / sync XHR with Range); this module only turns fetched bytes into plaintext.
//!
//! ABI (no bindgen): `sb_alloc(n) -> ptr`, `sb_free(ptr, n)`; `open(key_ptr, data_ptr, len) -> i32` and
//! `unzstd(data_ptr, len) -> i32` return the output length (or a negative error) and leave the output for
//! `out_ptr()` / `out_free()`.

use aes::cipher::{BlockEncrypt, KeyInit, KeyIvInit, StreamCipher};

type Aes256Ctr = ctr::Ctr128BE<aes::Aes256>;

/// A restic key: 32 bytes of AES-256 key, then the MAC's k (16) and r (16).
pub struct Key<'a> {
    pub enc: &'a [u8],
    pub mac_k: &'a [u8],
    pub mac_r: &'a [u8],
}

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    TooShort,
    Mac,
    Zstd,
}

/// Verify and decrypt `data` = IV (16) || ciphertext || MAC (16).
pub fn open(key: &Key, data: &[u8]) -> Result<Vec<u8>, Error> {
    if data.len() < 32 {
        return Err(Error::TooShort);
    }
    let (iv, rest) = data.split_at(16);
    let (ct, tag) = rest.split_at(rest.len() - 16);
    // (Poly1305-AES: r clamped, s = AES_k(nonce); restic's MAC is over the ciphertext with the IV as nonce)
    let mut r = [0u8; 16];
    r.copy_from_slice(key.mac_r);
    for (i, m) in [(3, 15), (7, 15), (11, 15), (15, 15), (4, 252), (8, 252), (12, 252)] {
        r[i] &= m;
    }
    let mut s = aes::Block::clone_from_slice(iv);
    aes::Aes128::new_from_slice(key.mac_k).map_err(|_| Error::Mac)?.encrypt_block(&mut s);
    let mut pk = [0u8; 32];
    pk[..16].copy_from_slice(&r);
    pk[16..].copy_from_slice(&s);
    // (over exactly the ciphertext's bytes: Poly1305 unpadded)
    let want = poly1305::Poly1305::new(&pk.into()).compute_unpadded(ct);
    if want.as_slice() != tag {
        return Err(Error::Mac);
    }
    let mut out = ct.to_vec();
    Aes256Ctr::new(key.enc.into(), iv.into()).apply_keystream(&mut out);
    Ok(out)
}

/// Encrypt `plain` as restic does: IV (16, given: the caller's random bytes) || AES-256-CTR ciphertext || Poly1305-AES
/// MAC over the ciphertext.
pub fn seal(key: &Key, iv: &[u8], plain: &[u8]) -> Result<Vec<u8>, Error> {
    if iv.len() != 16 {
        return Err(Error::TooShort);
    }
    let mut ct = plain.to_vec();
    Aes256Ctr::new(key.enc.into(), iv.into()).apply_keystream(&mut ct);
    let mut r = [0u8; 16];
    r.copy_from_slice(key.mac_r);
    for (i, m) in [(3, 15), (7, 15), (11, 15), (15, 15), (4, 252), (8, 252), (12, 252)] {
        r[i] &= m;
    }
    let mut s = aes::Block::clone_from_slice(iv);
    aes::Aes128::new_from_slice(key.mac_k).map_err(|_| Error::Mac)?.encrypt_block(&mut s);
    let mut pk = [0u8; 32];
    pk[..16].copy_from_slice(&r);
    pk[16..].copy_from_slice(&s);
    let tag = poly1305::Poly1305::new(&pk.into()).compute_unpadded(&ct);
    let mut out = Vec::with_capacity(32 + ct.len());
    out.extend_from_slice(iv);
    out.extend_from_slice(&ct);
    out.extend_from_slice(&tag);
    Ok(out)
}

/// Decompress one zstd frame (a compressed blob, or a repository file after its version byte).
pub fn unzstd(data: &[u8]) -> Result<Vec<u8>, Error> {
    use std::io::Read;
    let mut dec = ruzstd::decoding::StreamingDecoder::new(data).map_err(|_| Error::Zstd)?;
    let mut out = Vec::new();
    dec.read_to_end(&mut out).map_err(|_| Error::Zstd)?;
    Ok(out)
}

// ---- the wasm ABI

static mut OUT: Vec<u8> = Vec::new();

#[no_mangle]
pub extern "C" fn sb_alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `p` must come from `sb_alloc(n)`.
#[no_mangle]
pub unsafe extern "C" fn sb_free(p: *mut u8, n: usize) {
    drop(Vec::from_raw_parts(p, 0, n.max(1)));
}

#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    #[allow(static_mut_refs)]
    unsafe {
        OUT.as_ptr()
    }
}

#[no_mangle]
pub extern "C" fn out_free() {
    #[allow(static_mut_refs)]
    unsafe {
        OUT = Vec::new();
    }
}

fn put(r: Result<Vec<u8>, Error>) -> i32 {
    match r {
        Ok(v) => {
            let n = i32::try_from(v.len()).unwrap_or(-9);
            #[allow(static_mut_refs)]
            unsafe {
                OUT = v;
            }
            n
        }
        Err(Error::TooShort) => -1,
        Err(Error::Mac) => -2,
        Err(Error::Zstd) => -3,
    }
}

/// # Safety
/// `key` points to 64 bytes (enc 32, mac k 16, mac r 16); `data` to `len` bytes.
#[no_mangle]
pub unsafe extern "C" fn open_blob(key: *const u8, data: *const u8, len: usize) -> i32 {
    let k = std::slice::from_raw_parts(key, 64);
    let d = std::slice::from_raw_parts(data, len);
    put(open(&Key { enc: &k[..32], mac_k: &k[32..48], mac_r: &k[48..64] }, d))
}

/// # Safety
/// `key` points to 64 bytes, `iv` to 16, `data` to `len`.
#[no_mangle]
pub unsafe extern "C" fn seal_blob(key: *const u8, iv: *const u8, data: *const u8, len: usize) -> i32 {
    let k = std::slice::from_raw_parts(key, 64);
    put(seal(&Key { enc: &k[..32], mac_k: &k[32..48], mac_r: &k[48..64] }, std::slice::from_raw_parts(iv, 16), std::slice::from_raw_parts(data, len)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seal_then_open_round_trips_and_a_flipped_bit_fails_the_mac() {
        let k: Vec<u8> = (0..64u8).collect();
        let key = Key { enc: &k[..32], mac_k: &k[32..48], mac_r: &k[48..64] };
        let iv = [7u8; 16];
        for n in [0usize, 1, 15, 16, 17, 1000] {
            let plain: Vec<u8> = (0..n).map(|i| (i * 31) as u8).collect();
            let sealed = seal(&key, &iv, &plain).unwrap();
            assert_eq!(open(&key, &sealed).unwrap(), plain);
            let mut bad = sealed.clone();
            let last = bad.len() - 1;
            bad[last / 2] ^= 1;
            assert_eq!(open(&key, &bad), Err(Error::Mac));
        }
    }
}

/// # Safety
/// `data` points to `len` bytes.
#[no_mangle]
pub unsafe extern "C" fn unzstd_blob(data: *const u8, len: usize) -> i32 {
    put(unzstd(std::slice::from_raw_parts(data, len)))
}
