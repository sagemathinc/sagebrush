//! Arbitrary labels to 0..K-1, in rising order of the label.
use crate::{alloc, Error, Poll};

pub(crate) struct Ids {
    pub id: Vec<u32>,
    pub size: Vec<u64>,
}

pub(crate) fn ids(labels: &[i64], poll: &mut Poll) -> Result<Ids, Error> {
    let n = labels.len();
    let mut id = alloc(0u32, n)?;
    let (Some(&lo), Some(&hi)) = (labels.iter().min(), labels.iter().max()) else {
        return Ok(Ids { id, size: Vec::new() });
    };
    poll.now()?;
    let span = hi.abs_diff(lo);
    let mut size = Vec::new();
    if span <= 4 * n as u64 + 1024 {
        let mut count = alloc(0u64, span as usize + 1)?;
        for part in labels.chunks(1 << 16) {
            for &l in part {
                count[l.abs_diff(lo) as usize] += 1;
            }
            poll.now()?;
        }
        // From here on `count` holds the new names.
        for c in count.iter_mut().filter(|c| **c > 0) {
            size.try_reserve(1).map_err(|_| Error::Memory)?;
            size.push(*c);
            *c = size.len() as u64 - 1;
        }
        for (part, out) in labels.chunks(1 << 16).zip(id.chunks_mut(1 << 16)) {
            for (&l, o) in part.iter().zip(out) {
                *o = count[l.abs_diff(lo) as usize] as u32;
            }
            poll.now()?;
        }
    } else {
        let mut list = alloc((0i64, 0u32), n)?;
        for (i, (l, &v)) in list.iter_mut().zip(labels).enumerate() {
            *l = (v, i as u32);
        }
        poll.now()?;
        list.sort_unstable();
        poll.now()?;
        let mut last = None;
        for (l, i) in list {
            if last != Some(l) {
                size.try_reserve(1).map_err(|_| Error::Memory)?;
                size.push(0);
                last = Some(l);
            }
            let k = size.len() - 1;
            size[k] += 1;
            id[i as usize] = k as u32;
            poll.tick(1)?;
        }
    }
    Ok(Ids { id, size })
}
