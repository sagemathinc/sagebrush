// Wire layout, scrypt resource checks and AEAD as in rustic_core's keyfile
// and crypto/aespoly1305 (MIT OR Apache-2.0). No passphrase in repository state.
use crate::{Error::*, Result, valid_id};
use aes256ctr_poly1305aes::{
    Aes256CtrPoly1305Aes as Cipher,
    aead::{Aead, AeadInPlace},
};
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub struct Key(Zeroizing<[u8; 64]>);

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut out = [0; N];
    #[cfg(target_arch = "wasm32")]
    {
        #[link(wasm_import_module = "env")]
        unsafe extern "C" {
            fn random_fill(ptr: *mut u8, len: usize) -> i32;
        }
        // The synchronous import fills only this live, exclusive array.
        if unsafe { random_fill(out.as_mut_ptr(), N) } != 1 {
            return Err(Unsupported);
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    getrandom::fill(&mut out).map_err(|_| Unsupported)?;
    Ok(out)
}

#[derive(Deserialize, Serialize)]
pub struct Kdf {
    #[serde(rename = "N")]
    pub n: u32,
    pub r: u32,
    pub p: u32,
}

impl Kdf {
    fn derive(&self, password: &[u8], salt: &[u8]) -> Result<Key> {
        let (n, r, p) = (u128::from(self.n), u128::from(self.r), u128::from(self.p));
        // Same memory and work budgets as the fork. Check before scrypt allocates.
        if 128 * r * (n + p) > 1 << 30 || 128 * r * n * p > 1 << 32 {
            return Err(TooLarge);
        }
        if !n.is_power_of_two() || n < 2 || r == 0 || p == 0 {
            return Err(BadKey);
        }
        let params = scrypt::Params::new(n.ilog2() as u8, self.r, self.p).map_err(|_| BadKey)?;
        let mut out = Zeroizing::new([0; 64]);
        scrypt::scrypt(password, salt, &params, &mut *out).map_err(|_| BadKey)?;
        Ok(Key(out))
    }
}

#[derive(Deserialize, Serialize)]
struct KeyFile {
    kdf: String,
    #[serde(flatten)]
    params: Kdf,
    salt: String,
    data: String,
}

#[derive(Deserialize, Serialize)]
struct Master {
    encrypt: String,
    mac: Mac,
}
#[derive(Deserialize, Serialize)]
struct Mac {
    k: String,
    r: String,
}
#[derive(Deserialize, Serialize)]
struct Config {
    version: u32,
    id: String,
    chunker_polynomial: String,
}

impl Key {
    pub fn create() -> Result<(Self, Vec<u8>)> {
        let key = Key(Zeroizing::new(random()?));
        // Candidate construction from rustic_core chunker/rabin (MIT OR Apache-2.0).
        let poly = loop {
            let p = (u64::from_le_bytes(random()?) & ((1 << 53) - 1)) | (1 << 53) | 1;
            if irreducible(p) {
                break p;
            }
        };
        let config = Config {
            version: 2,
            id: hex::encode(random::<32>()?),
            chunker_polynomial: format!("{poly:x}"),
        };
        let bytes = key.seal(&serde_json::to_vec(&config)?)?;
        Ok((key, bytes))
    }

    pub fn wrap(&self, password: &[u8], params: Kdf) -> Result<Vec<u8>> {
        // (an invalid N is refused like a weak one, as in the interface's stand-in)
        if params.n < 1 << 17 || !params.n.is_power_of_two() || params.r < 8 || params.p < 1 {
            return Err(WeakKey);
        }
        let salt = random::<64>()?;
        let user = params.derive(password, &salt)?;
        let master = Master {
            encrypt: BASE64.encode(&self.0[..32]),
            mac: Mac {
                k: BASE64.encode(&self.0[32..48]),
                r: BASE64.encode(&self.0[48..]),
            },
        };
        let data = user.seal(&Zeroizing::new(serde_json::to_vec(&master)?))?;
        Ok(serde_json::to_vec(&KeyFile {
            kdf: "scrypt".into(),
            params,
            salt: BASE64.encode(salt),
            data: BASE64.encode(data),
        })?)
    }

    pub fn open(config: &[u8], bytes: &[u8], password: &[u8]) -> Result<Self> {
        let file: KeyFile = serde_json::from_slice(bytes).map_err(|_| BadKey)?;
        if file.kdf != "scrypt" {
            return Err(BadKey);
        }
        let decode = |s| BASE64.decode(s).map_err(|_| BadKey);
        let salt = decode(file.salt)?;
        if salt.len() != 64 {
            return Err(BadKey);
        }
        let user = file.params.derive(password, &salt)?;
        let clear = Zeroizing::new(user.unseal(&decode(file.data)?).map_err(|_| BadKey)?);
        let master: Master = serde_json::from_slice(&clear).map_err(|_| BadKey)?;
        let mut key = Key(Zeroizing::new([0; 64]));
        for (range, s) in [
            (0..32, master.encrypt),
            (32..48, master.mac.k),
            (48..64, master.mac.r),
        ] {
            let bytes = Zeroizing::new(decode(s)?);
            if bytes.len() != range.len() {
                return Err(BadKey);
            }
            key.0[range].copy_from_slice(&bytes);
        }
        key.check(config)?;
        Ok(key)
    }

    /// A volume opened by its master key itself (encrypt ‖ mac.k ‖ mac.r),
    /// which the caller keeps wrapped some other way than in a key file.
    pub fn from_master(config: &[u8], master: &[u8]) -> Result<Self> {
        let key = Key(Zeroizing::new(master.try_into().map_err(|_| BadKey)?));
        key.check(config)?;
        Ok(key)
    }

    /// The same for a key the volume wasn't made with, which its config says nothing of.
    pub fn alone(master: &[u8]) -> Result<Self> {
        Ok(Key(Zeroizing::new(master.try_into().map_err(|_| BadKey)?)))
    }

    /// The master key itself, for that caller.
    pub fn master(&self) -> Zeroizing<Vec<u8>> {
        Zeroizing::new(self.0.to_vec())
    }

    // The volume's config opens under this key and is one this core can use.
    fn check(&self, config: &[u8]) -> Result<()> {
        let cfg: Config =
            serde_json::from_slice(&self.unseal(config).map_err(|_| BadKey)?).map_err(|_| BadKey)?;
        if cfg.version != 2 {
            return Err(Unsupported);
        }
        let poly = u64::from_str_radix(&cfg.chunker_polynomial, 16).map_err(|_| BadKey)?;
        if !valid_id(&cfg.id) || !irreducible(poly) {
            return Err(BadKey);
        }
        Ok(())
    }

    pub(crate) fn seal(&self, plain: &[u8]) -> Result<Vec<u8>> {
        let iv = random::<16>()?;
        let mut out = Vec::with_capacity(plain.len() + 32);
        out.extend(iv);
        out.extend_from_slice(plain);
        let tag = Cipher::new((&*self.0).into())
            .encrypt_in_place_detached((&iv).into(), &[], &mut out[16..])
            .map_err(|_| CorruptBlob)?;
        out.extend(tag);
        Ok(out)
    }

    pub(crate) fn unseal(&self, data: &[u8]) -> Result<Vec<u8>> {
        if data.len() < 32 {
            return Err(CorruptBlob);
        }
        Cipher::new((&*self.0).into())
            .decrypt(data[..16].into(), &data[16..])
            .map_err(|_| CorruptBlob)
    }
}

// Rabin's test over GF(2). Since 53 is prime, excluding the two linear
// factors and checking x^(2^53) == x mod p leaves only degree-53 factors.
fn irreducible(p: u64) -> bool {
    if p >> 53 != 1 || p & 1 == 0 || p.count_ones().is_multiple_of(2) {
        return false;
    }
    let mut x = 2;
    for _ in 0..53 {
        let mut square = 0;
        for i in (0..53).rev() {
            square <<= 1;
            if square & (1 << 53) != 0 {
                square ^= p;
            }
            if x & (1 << i) != 0 {
                square ^= x;
            }
        }
        x = square;
    }
    x == 2
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kdf_costs() {
        let (key, _) = Key::create().unwrap();
        for (n, r, p) in [(65536, 8, 1), (131072, 7, 1), (131072, 8, 0)] {
            assert!(matches!(key.wrap(b"", Kdf { n, r, p }), Err(WeakKey)));
        }
        assert!(matches!(
            key.wrap(
                b"",
                Kdf {
                    n: 131073,
                    r: 8,
                    p: 1
                }
            ),
            Err(WeakKey)
        ));
        assert!(matches!(
            key.wrap(
                b"",
                Kdf {
                    n: 1 << 30,
                    r: u32::MAX,
                    p: u32::MAX
                }
            ),
            Err(TooLarge)
        ));
    }

    #[test]
    fn master_key() {
        let (key, config) = Key::create().unwrap();
        let master = key.master();
        assert_eq!(master.len(), 64);
        let again = Key::from_master(&config, &master).unwrap();
        assert_eq!(again.unseal(&key.seal(b"x").unwrap()).unwrap(), b"x");
        // Another volume's, one a byte off anywhere, and one of another length.
        let (_, other) = Key::create().unwrap();
        assert!(matches!(Key::from_master(&other, &master), Err(BadKey)));
        for i in 0..64 {
            let mut bad = master.to_vec();
            // (a bit that Poly1305 doesn't clamp away)
            bad[i] ^= 1 << if i >= 48 && i % 4 == 0 { 2 } else { 0 };
            assert!(matches!(Key::from_master(&config, &bad), Err(BadKey)), "byte {i}");
        }
        for n in [0, 32, 63] {
            assert!(matches!(Key::from_master(&config, &master[..n]), Err(BadKey)));
        }
        // The key a key file holds is the one the volume was made with.
        let kdf = Kdf { n: 1 << 17, r: 8, p: 1 };
        let file = key.wrap(b"p", kdf).unwrap();
        assert_eq!(*Key::open(&config, &file, b"p").unwrap().master(), *master);
    }

    #[test]
    fn random_config_polynomial() {
        assert!(irreducible(0x3da3358b4dc173));
        assert!(!irreducible((1 << 53) | 1));
        let mut seen = std::collections::HashSet::new();
        for _ in 0..8 {
            let (key, config) = Key::create().unwrap();
            let cfg: Config = serde_json::from_slice(&key.unseal(&config).unwrap()).unwrap();
            assert!(seen.insert(cfg.chunker_polynomial.clone()));
            let p = u64::from_str_radix(&cfg.chunker_polynomial, 16).unwrap();
            assert_eq!(p >> 53, 1);
            // Independent trial by gcd(x^(2^i)-x,p) for i <= degree/2.
            fn rem(mut a: u128, b: u128) -> u128 {
                while a >= 1 && a.ilog2() >= b.ilog2() {
                    a ^= b << (a.ilog2() - b.ilog2());
                }
                a
            }
            let mut x = 2u128;
            for _ in 1..=26 {
                let sq = (0..53).fold(0, |v, i| v | (((x >> i) & 1) << (i * 2)));
                x = rem(sq, p as u128);
                let (mut a, mut b) = (p as u128, x ^ 2);
                while b != 0 {
                    (a, b) = (b, rem(a, b));
                }
                assert_eq!(a, 1);
            }
        }
    }
}
