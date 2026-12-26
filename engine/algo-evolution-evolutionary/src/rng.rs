//! The draws: xoshiro256++ seeded by SplitMix64, or two supplied lists.
use crate::{math, Error};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum DrawSource<'a> {
    Seed(u64),
    /// Used from the front; the run ends with `DrawsExhausted` when one is empty.
    Supplied { uniforms: &'a [f64], normals: &'a [f64] },
}

enum Kind<'a> {
    Xoshiro { s: [u64; 4], spare: Option<f64> },
    Lists { uniforms: std::slice::Iter<'a, f64>, normals: std::slice::Iter<'a, f64> },
}

pub struct Draws<'a>(Kind<'a>);

impl<'a> Draws<'a> {
    pub fn new(source: DrawSource<'a>) -> Result<Self, Error> {
        match source {
            DrawSource::Seed(seed) => {
                let mut state = seed;
                let mut s = [0u64; 4];
                for v in &mut s {
                    state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
                    let mut z = state;
                    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
                    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
                    *v = z ^ (z >> 31);
                }
                Ok(Draws(Kind::Xoshiro { s, spare: None }))
            }
            DrawSource::Supplied { uniforms, normals } => {
                if uniforms.iter().any(|u| !(0.0..1.0).contains(u)) {
                    return Err(Error::BadOption("supplied uniforms must be in [0, 1)"));
                }
                if normals.iter().any(|z| !z.is_finite()) {
                    return Err(Error::NonFinite("supplied normals"));
                }
                Ok(Draws(Kind::Lists { uniforms: uniforms.iter(), normals: normals.iter() }))
            }
        }
    }

    /// A uniform in [0, 1); `None` when a supplied list is empty.
    pub fn uniform(&mut self) -> Option<f64> {
        match &mut self.0 {
            Kind::Xoshiro { s, .. } => Some(unit(s)),
            Kind::Lists { uniforms, .. } => uniforms.next().copied(),
        }
    }

    /// A standard normal.
    pub fn normal(&mut self) -> Option<f64> {
        match &mut self.0 {
            Kind::Xoshiro { s, spare } => {
                if let Some(z) = spare.take() {
                    return Some(z);
                }
                loop {
                    let x = 2.0 * unit(s) - 1.0;
                    let y = 2.0 * unit(s) - 1.0;
                    let d = x * x + y * y;
                    if d > 0.0 && d < 1.0 {
                        let r = (-2.0 * math::ln(d) / d).sqrt();
                        *spare = Some(y * r);
                        return Some(x * r);
                    }
                }
            }
            Kind::Lists { normals, .. } => normals.next().copied(),
        }
    }

    /// An index below `k` (0 if k = 0).
    pub fn index(&mut self, k: usize) -> Option<usize> {
        let u = self.uniform()?;
        Some(((u * k as f64) as usize).min(k.saturating_sub(1)))
    }

    pub(crate) fn shuffle<T>(&mut self, v: &mut [T]) -> Option<()> {
        for i in (1..v.len()).rev() {
            let j = self.index(i + 1)?;
            v.swap(i, j);
        }
        Some(())
    }
}

fn unit(s: &mut [u64; 4]) -> f64 {
    let out = s[0].wrapping_add(s[3]).rotate_left(23).wrapping_add(s[0]);
    let t = s[1] << 17;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = s[3].rotate_left(45);
    (out >> 11) as f64 * (1.0 / (1u64 << 53) as f64)
}
